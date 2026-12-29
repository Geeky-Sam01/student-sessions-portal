'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { activePasswordInvite, createPasswordInvite, revokePasswordInvites } from '@/lib/password-invites';
import { addDaysToIsoDate, todayInPortalTimezone } from '@/lib/student-access';
import { fail, fmtDate, succeed } from '@/lib/validate';
import { revalidatePath } from 'next/cache';
import { InterviewGradeError, gradeInterviewTranscript } from '@/lib/interview-grader';
import { checkpointStatuses } from '@/lib/interview-questions';
import { parseInterviewPlan, parseStoredGrade, type InterviewGrade } from '@/lib/interview';

export type InviteResult = { url?: string; error?: string };
export async function currentStudentInvite(_prev: InviteResult, f: FormData): Promise<InviteResult> {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) return { error: 'Invalid student.' };
  const invite = await activePasswordInvite(id);
  return invite ? { url: await inviteUrlFromToken(invite.token) } : { error: 'No active invite link. Create a replacement invite.' };
}

async function inviteUrlFromToken(token: string) {
  const h = await headers();
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (process.env.NODE_ENV === 'production' && !configured) throw new Error('APP_URL must be configured in production.');
  const base = configured || `${h.get('x-forwarded-proto') || 'http'}://${h.get('host') || 'localhost:3000'}`;
  return `${base.replace(/\/$/, '')}/invite?token=${encodeURIComponent(token)}`;
}

async function inviteUrl(userId: number) {
  const token = await createPasswordInvite(userId);
  return inviteUrlFromToken(token);
}

export async function replaceStudentInvite(_prev: InviteResult, f: FormData): Promise<InviteResult> {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) return { error: 'Invalid student.' };
  const student = (await sql`select id from users where id=${id} and role='student'`)[0];
  if (!student) return { error: 'That student no longer exists.' };
  const url = await inviteUrl(id);
  revalidatePath('/admin/students');
  return { url };
}

export async function revokeStudentInvite(f: FormData) {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  const student = (await sql`select id from users where id=${id} and role='student'`)[0];
  if (!student) fail('/admin/students', 'That student no longer exists.');
  await revokePasswordInvites(id);
  revalidatePath('/admin/students');
  succeed('/admin/students', 'Active invite links revoked.');
}

export async function extendStudentAccess(f: FormData) {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  const student = (await sql`select id,access_until from users where id=${id} and role='student'`)[0];
  if (!student) fail('/admin/students', 'That student no longer exists.');
  const today = todayInPortalTimezone();
  const expiry = String(student.access_until ?? '').slice(0, 10);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry > today ? expiry : today;
  const accessUntil = addDaysToIsoDate(start, 90);
  await sql`update users set access_until=${accessUntil} where id=${id} and role='student'`;
  revalidatePath('/admin/students');
  revalidatePath('/sessions');
  revalidatePath('/resources');
  succeed('/admin/students', `Access extended through ${fmtDate(accessUntil)}.`);
}

export async function toggleAiInterview(f: FormData) {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  const student = (await sql`select id,ai_interview_enabled from users where id=${id} and role='student'`)[0];
  if (!student) fail('/admin/students', 'That student no longer exists.');
  const next = Number(student.ai_interview_enabled ?? 0) === 1 ? 0 : 1;
  await sql`update users set ai_interview_enabled=${next} where id=${id} and role='student'`;
  revalidatePath('/admin/students');
  revalidatePath('/interview');
  succeed('/admin/students', next === 1 ? 'AI Interview activated for this student.' : 'AI Interview deactivated for this student.');
}

export async function grantStudentInterviewAttempts(f: FormData) {
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  const student = (await sql`select id, name from users where id=${id} and role='student'`)[0];
  if (!student) fail('/admin/students', 'That student no longer exists.');

  // Grant three one-time attempts. Existing attempts remain in place and keep
  // counting normally; infrastructure errors do not consume a bonus credit.
  await sql`
    update users
    set interview_attempt_bonus_granted=coalesce(interview_attempt_bonus_granted,0)+3
    where id=${id} and role='student'
  `;
  revalidatePath('/admin/students');
  succeed('/admin/students', `Added 3 AI Interview attempts for ${String(student.name ?? 'student')}.`);
}

export type AdminTranscriptMessage = { seq: number; role: string; text: string };
export type AdminInterviewDetails = { messages: AdminTranscriptMessage[]; grade: InterviewGrade | null; checkpoints: Array<{ id: number; question: string; status: string }> };

/**
 * Loads the expensive parts of one attempt only when an admin opens its details.
 * The Students table used to select every transcript row and every grade blob on
 * every page render, which grew without bound as interviews accumulated.
 */
export async function loadInterviewDetails(attemptId: number): Promise<AdminInterviewDetails> {
  await need(true);
  if (!Number.isInteger(attemptId) || attemptId < 1) return { messages: [], grade: null, checkpoints: [] };
  const attempt = (await sql`select grade_json, plan_json from interview_attempts where id=${attemptId}`)[0];
  if (!attempt) return { messages: [], grade: null, checkpoints: [] };
  const rows = await sql`select seq, role, text from interview_messages where attempt_id=${attemptId} order by seq`;
  const statuses = await checkpointStatuses(attemptId);
  const plan = parseInterviewPlan(attempt.plan_json);
  return {
    messages: rows.map((row) => ({
      seq: Number(row.seq ?? 0),
      role: String(row.role ?? ''),
      text: String(row.text ?? ''),
    })),
    grade: parseStoredGrade(attempt.grade_json),
    checkpoints: (plan?.checkpoints ?? []).map((item) => ({ id: item.id, question: item.question, status: statuses[item.id] ?? 'not reached' })),
  };
}

export type GradeActionResult = { ok?: boolean; error?: string };

export async function runInterviewGrade(_prev: GradeActionResult, f: FormData): Promise<GradeActionResult> {
  await need(true);
  const attemptId = Number(f.get('attemptId'));
  if (!Number.isInteger(attemptId) || attemptId < 1) return { error: 'Invalid interview attempt.' };

  const attempt = (await sql`
    select id, level, ended_at, plan_json from interview_attempts where id=${attemptId}
  `)[0];
  if (!attempt) return { error: 'That interview attempt no longer exists.' };
  if (attempt.ended_at == null) return { error: 'Only finished attempts can be graded.' };

  const messageRows = await sql`
    select role, text, question_id from interview_messages where attempt_id=${attemptId} order by seq
  `;
  const messages = messageRows.map((row) => ({ questionId: row.question_id == null ? null : Number(row.question_id), role: String(row.role ?? ''), text: String(row.text ?? '') }));
  if (!messages.some((message) => message.role === 'user' && message.text.trim())) {
    return { error: 'This attempt has no student answers to grade.' };
  }

  try {
    const grade = await gradeInterviewTranscript({
      level: String(attempt.level ?? 'early_career'),
      messages,
      plan: parseInterviewPlan(attempt.plan_json),
      checkpointStatuses: await checkpointStatuses(attemptId),
    });
    const gradedAt = Date.now();
    const stored = { ...grade, gradedAt };
    await sql`
      update interview_attempts set grade_json=${JSON.stringify(stored)}, graded_at=${gradedAt}
      where id=${attemptId}
    `;
  } catch (error) {
    if (error instanceof InterviewGradeError) return { error: error.message };
    return { error: 'Could not grade this interview. Try again.' };
  }

  revalidatePath('/admin/students');
  return { ok: true };
}

export async function createStudentInvite(_prev: InviteResult, f: FormData): Promise<InviteResult> {
  await need(true);
  const name = String(f.get('n') ?? '').trim();
  const username = String(f.get('u') ?? '').trim().toLowerCase();
  const email = String(f.get('e') ?? '').trim().toLowerCase();
  if (!name || name.length > 100) return { error: 'Enter a name (100 characters or fewer).' };
  if (!/^[a-z0-9._-]{2,32}$/.test(username)) return { error: 'Username must be 2–32 characters using letters, numbers, dot, underscore or dash.' };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid email address.' };
  try {
    const secret = crypto.randomUUID() + crypto.randomUUID();
    const hash = await bcrypt.hash(secret, 10);
    const rows = await sql`insert into users(username,name,email,password_hash,role,student_onboarding_pending) values (${username},${name},${email},${hash},'student',1) returning id`;
    return { url: await inviteUrl(Number(rows[0].id)) };
  } catch (e: any) {
    if (String(e?.message ?? '').toLowerCase().includes('unique')) return { error: 'That username or email is already in use.' };
    throw e;
  }
}

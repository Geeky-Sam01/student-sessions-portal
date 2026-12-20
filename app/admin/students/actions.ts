'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { activePasswordInvite, createPasswordInvite, revokePasswordInvites } from '@/lib/password-invites';
import { addDaysToIsoDate, todayInPortalTimezone } from '@/lib/student-access';
import { fail, fmtDate, succeed } from '@/lib/validate';
import { revalidatePath } from 'next/cache';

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
  const host = h.get('x-forwarded-host') || h.get('host');
  const protocol = h.get('x-forwarded-proto') || 'http';
  const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || (host ? `${protocol}://${host}` : 'http://localhost:3000');
  return `${base.replace(/\/$/, '')}/invite?token=${encodeURIComponent(token)}`;
}

async function inviteUrl(userId: number) {
  const token = await createPasswordInvite(userId);
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host');
  const protocol = h.get('x-forwarded-proto') || 'http';
  const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || (host ? `${protocol}://${host}` : 'http://localhost:3000');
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
    const rows = await sql`insert into users(username,name,email,password_hash,role) values (${username},${name},${email},${hash},'student') returning id`;
    return { url: await inviteUrl(Number(rows[0].id)) };
  } catch (e: any) {
    if (String(e?.message ?? '').toLowerCase().includes('unique')) return { error: 'That username or email is already in use.' };
    throw e;
  }
}

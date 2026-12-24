import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import { CalendarPlus, Mic, MicOff, Plus, Trash2 } from 'lucide-react';
import { FormButton } from '@/app/form-button';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { fail, succeed } from '@/lib/validate';
import { InviteStudentForm } from './invite-student-form';
import { extendStudentAccess, grantStudentInterviewAttempts, toggleAiInterview } from './actions';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL, normalizeTrack } from '@/lib/tracks';
import { revokePasswordInvites } from '@/lib/password-invites';
import { WEEKLY_ATTEMPT_WINDOW_MS, formatInterviewCostUsd, interviewLevelLabel } from '@/lib/interview';
import { studentAccessDaysRemaining, studentAccessIsActive, todayInPortalTimezone } from '@/lib/student-access';
import { AiInterviewModal, type AdminInterviewAttempt } from './ai-interview-modal';
import { StudentPasswordDialog } from './student-password-dialog';
import { StudentTable, type StudentRow } from './student-table';
import styles from './student-table.module.css';

export const dynamic = 'force-dynamic';

async function pw(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id'));
  const password = String(f.get('p') ?? '');
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  if (password.length < 8) fail('/admin/students', 'Password must be at least 8 characters.');

  const exists = await sql`select id from users where id=${id} and role='student'`;
  if (!exists.length) fail('/admin/students', 'That student no longer exists.');

  const hash = await bcrypt.hash(password, 10);
  await revokePasswordInvites(id);
  await sql`update users set password_hash=${hash}, token_version=token_version+1 where id=${id} and role='student'`;
  revalidatePath('/admin/students');
  succeed('/admin/students', 'Password changed.');
}

async function del(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');

  await sql`delete from session_access where user_id=${id}`;
  await sql`delete from interview_attempts where student_id=${id}`;
  await sql`delete from users where id=${id} and role='student'`;
  revalidatePath('/admin/students');
  revalidatePath('/sessions');
  succeed('/admin/students', 'Student deleted.');
}

function formatAttemptWhen(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Unknown time';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function endReasonLabel(reason: string): string {
  switch (reason) {
    case 'completed':
      return 'Completed';
    case 'incomplete':
      return 'Time ended before required questions were covered';
    case 'student_left':
      return 'Ended by student';
    case 'silence_timeout':
      return 'Silence timeout';
    case 'hard_cap':
      return 'Hit time cap';
    case 'error':
      return 'Connection error';
    default:
      return reason || 'Ended';
  }
}

const loginDateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
});

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await need(true);
  const { err, ok } = await searchParams;
  const now = Date.now();
  const weeklySince = now - WEEKLY_ATTEMPT_WINDOW_MS;
  const st = await sql`select id,username,name,access_until,last_login_at,advance_waitlist,ai_interview_enabled,interview_level,interview_attempt_bonus_granted from users where role='student' order by username`;
  const usageRows = await sql`
    select student_id, count(*) as n, sum(est_cost_usd) as cost
    from interview_attempts
    where ended_at is not null and started_at >= ${weeklySince}
      and (end_reason is null or end_reason <> 'error')
    group by student_id
  `;
  const usageByStudent = new Map<number, { attempts: number; costUsd: number }>();
  for (const row of usageRows) {
    usageByStudent.set(Number(row.student_id), {
      attempts: Number(row.n ?? 0),
      costUsd: Math.max(0, Number(row.cost ?? 0)),
    });
  }
  const bonusUsageRows = await sql`
    select student_id, count(*) as n
    from interview_attempts
    where bonus_credit_used=1
      and (ended_at is null or end_reason is null or end_reason <> 'error')
    group by student_id
  `;
  const bonusUsedByStudent = new Map<number, number>();
  for (const row of bonusUsageRows) bonusUsedByStudent.set(Number(row.student_id), Number(row.n ?? 0));
  // Attempt metadata only. Transcripts and grades are loaded on demand when a
  // details dialog is opened, instead of on every Students page render.
  const attemptRows = await sql`
    select id, student_id, is_trial, level, started_at, ended_at, end_reason, duration_seconds, stt_seconds,
           llm_input_tokens, llm_output_tokens, tts_characters, est_cost_usd
    from interview_attempts
    where ended_at is not null
    order by started_at desc
  `;
  const attemptsByStudent = new Map<number, AdminInterviewAttempt[]>();
  for (const row of attemptRows) {
    const studentId = Number(row.student_id);
    const endReason = row.end_reason == null ? '' : String(row.end_reason);
    const startedAt = Number(row.started_at ?? 0);
    const entries = attemptsByStudent.get(studentId) ?? [];
    entries.push({
      id: Number(row.id),
      levelLabel: interviewLevelLabel(row.level),
      whenLabel: formatAttemptWhen(startedAt),
      endReasonLabel: endReasonLabel(endReason),
      counted: !Number(row.is_trial) && endReason !== 'error' && startedAt >= weeklySince,
      durationSeconds: Math.max(0, Number(row.duration_seconds ?? 0)),
      sttSeconds: Math.max(0, Number(row.stt_seconds ?? 0)),
      llmInputTokens: Math.max(0, Number(row.llm_input_tokens ?? 0)),
      llmOutputTokens: Math.max(0, Number(row.llm_output_tokens ?? 0)),
      ttsCharacters: Math.max(0, Number(row.tts_characters ?? 0)),
      estCostUsd: Math.max(0, Number(row.est_cost_usd ?? 0)),
    });
    attemptsByStudent.set(studentId, entries);
  }
  // Aggregate to one row per student/track instead of shipping every assignment.
  const access = await sql`
    select a.user_id, s.track, sum(case when c.user_id is null then 0 else 1 end) as completed
    from session_access a
    join sessions s on a.session_id=s.id
    left join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    group by a.user_id, s.track
  `;
  const sessionsByStudent = new Map<number, Record<string, number>>();
  for (const row of access) {
    const userId = Number(row.user_id);
    const counts = sessionsByStudent.get(userId) ?? {};
    counts[normalizeTrack(row.track)] = Number(row.completed ?? 0);
    sessionsByStudent.set(userId, counts);
  }

  const totalStudents = st.length;
  const today = todayInPortalTimezone();
  const activeAccessCount = st.filter((s) => studentAccessIsActive(s.access_until, today)).length;
  const activatedCount = st.filter((s) => Number(s.ai_interview_enabled ?? 0) === 1).length;
  const weeklyAttempts = Array.from(usageByStudent.values()).reduce((sum, usage) => sum + usage.attempts, 0);
  const weeklyCost = Array.from(usageByStudent.values()).reduce((sum, usage) => sum + usage.costUsd, 0);

  return (
    <div className="space-y-4">
      <header className="page-header">
        <div>
          <h1 className="page-title">Students</h1>
          <p className="page-subtitle">Create student accounts, manage access and review AI Interview activity.</p>
        </div>
      </header>
      {err && <p role="alert" className="alert-error">{err}</p>}
      {ok && <p role="status" className="alert-success">{ok}</p>}

      <section className="admin-stats" aria-label="Student summary">
        <div className="admin-stat">
          <span>Students</span>
          <strong>{totalStudents}</strong>
        </div>
        <div className="admin-stat">
          <span>Active access</span>
          <strong>{activeAccessCount}</strong>
        </div>
        <div className="admin-stat">
          <span>AI Interview on</span>
          <strong>{activatedCount}</strong>
        </div>
        <div className="admin-stat">
          <span>Interviews (7d)</span>
          <strong>{weeklyAttempts}</strong>
          <small>~{formatInterviewCostUsd(weeklyCost)} est.</small>
        </div>
      </section>

      <details className="editor-panel" open={st.length === 0 || err ? true : undefined}>
        <summary className="editor-summary">New student</summary>
        <div className="editor-body">
          <InviteStudentForm />
        </div>
      </details>

      <StudentTable rows={st.map((s): StudentRow => {
        const completedByTrack = sessionsByStudent.get(Number(s.id)) ?? {};
        const basicCompleted = Math.min(BASIC_TRACK_TOTAL, completedByTrack.basic ?? 0);
        const advanceCompleted = Math.min(ADVANCE_TRACK_TOTAL, completedByTrack.advance ?? 0);
        const daysLeft = studentAccessDaysRemaining(s.access_until, today);
        const activeAccess = daysLeft !== null;
        const expiring = activeAccess && daysLeft <= 7;
        const accessLabel = expiring ? 'Expiring soon' : activeAccess ? 'Active' : 'Deactivated';
        const daysAvailable = daysLeft === null ? '0 days left' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
        const lastLogin = new Date(Number(s.last_login_at ?? 0));
        const lastLoginTime = lastLogin.getTime() > 0 ? lastLogin.getTime() : null;
        const enabled = Number(s.ai_interview_enabled ?? 0) === 1;
        const waitlisted = Number(s.advance_waitlist ?? 0) === 1;
        const interviewLabel = enabled ? 'Deactivate AI Interview' : 'Activate AI Interview';
        const InterviewIcon = enabled ? MicOff : Mic;
        const attemptCount = usageByStudent.get(Number(s.id))?.attempts ?? 0;
        const bonusCreditsAvailable = Math.max(0,
          Number(s.interview_attempt_bonus_granted ?? 0) - (bonusUsedByStudent.get(Number(s.id)) ?? 0),
        );
        const attempts = attemptsByStudent.get(Number(s.id)) ?? [];
        return {
          id: Number(s.id),
          name: String(s.name),
          sortValues: {
            student: String(s.username),
            access: s.access_until ? String(s.access_until).slice(0, 10) : null,
            lastLogin: lastLoginTime,
            interview: `${Number(enabled)} ${attemptCount} ${bonusCreditsAvailable}`,
            waitlist: Number(waitlisted),
            sessions: basicCompleted + advanceCompleted,
          },
          content: <>
            <td data-label="Student">
              <div className="student-cell">
                <p className="student-cell-name wrap-anywhere" title={s.name}>@{s.username}<span className="sr-only"> ({s.name})</span></p>
              </div>
            </td>
            <td data-label="Access & invite">
              <div className="student-cell">
                <p className="student-access-line">
                  <span className={`ai-pill ${expiring ? styles.expiring : activeAccess ? 'ai-pill-ok' : 'ai-pill-danger'}`} title={daysAvailable}>
                    {accessLabel}<span className="sr-only"> ({daysAvailable})</span>
                  </span>
                </p>
              </div>
            </td>
            <td data-label="Last login" className="muted">
              {lastLoginTime !== null ? <time dateTime={lastLogin.toISOString()} title="India Standard Time">{loginDateFormat.format(lastLogin)} IST</time> : 'No login recorded'}
            </td>
            <td data-label="AI Interview">
              <div className="student-cell">
                <p className="student-access-line">
                  <span className={enabled ? 'ai-pill ai-pill-ok' : 'ai-pill ai-pill-neutral'}>
                    {enabled ? 'Active' : 'Inactive'}
                  </span>
                </p>
                <p className="muted student-usage-line">
                  {attemptCount} attempt{attemptCount === 1 ? '' : 's'} in the last 7 days
                </p>
                {bonusCreditsAvailable > 0 && (
                  <p className="muted student-usage-line">
                    {bonusCreditsAvailable} extra attempt{bonusCreditsAvailable === 1 ? '' : 's'} available
                  </p>
                )}
              </div>
            </td>
            <td data-label="Advance wait-list" className="muted whitespace-nowrap">
              {waitlisted ? 'Joined' : 'Not joined'}
            </td>
            <td data-label="Sessions">
              <div className="student-cell">
                <p className="student-count-line">
                  Core <span className="tabular-nums">{basicCompleted} / {BASIC_TRACK_TOTAL}</span>
                </p>
                <p className="student-count-line">
                  Advance <span className="tabular-nums">{advanceCompleted} / {ADVANCE_TRACK_TOTAL}</span>
                </p>
              </div>
            </td>
            <td data-label="Actions">
              <div className={styles.actions}>
                <StudentPasswordDialog>
                  <form action={pw} className="grid gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <label className="field-label">
                      New password (at least 8 characters)
                      <input className="field-input" name="p" type="password" minLength={8} autoComplete="new-password" required />
                    </label>
                    <div><FormButton pendingLabel="Saving…">Save password</FormButton></div>
                  </form>
                </StudentPasswordDialog>
                <form action={extendStudentAccess}>
                  <input type="hidden" name="id" value={s.id} />
                  <FormButton className={`btn-secondary ${styles.iconButton}`} pendingLabel="Extending…" iconLabel="Add 90 days">
                    <CalendarPlus size={16} aria-hidden="true" />
                  </FormButton>
                </form>
                <form action={toggleAiInterview} data-ai-interview-form={s.id}>
                  <input type="hidden" name="id" value={s.id} />
                  <FormButton className={`btn-secondary ${styles.iconButton}`} pendingLabel={enabled ? 'Deactivating…' : 'Activating…'} iconLabel={interviewLabel}>
                    <InterviewIcon size={16} aria-hidden="true" />
                  </FormButton>
                </form>
                <form action={grantStudentInterviewAttempts}>
                  <input type="hidden" name="id" value={s.id} />
                  <FormButton className={`btn-secondary ${styles.iconButton}`} pendingLabel="Adding…" iconLabel="Add 3 interview attempts" confirmation={`Add three one-time extra AI Interview attempts for ${s.name}? Existing interview history will stay unchanged; connection errors will not use a bonus attempt.`}>
                    <Plus size={16} aria-hidden="true" />
                  </FormButton>
                </form>
                <AiInterviewModal
                  studentId={Number(s.id)}
                  studentName={String(s.name ?? '')}
                  username={String(s.username ?? '')}
                  activated={enabled}
                  levelLabel={interviewLevelLabel(s.interview_level)}
                  attempts={attempts}
                />
                <form action={del}>
                  <input type="hidden" name="id" value={s.id} />
                  <FormButton className={`btn-danger ${styles.iconButton}`} pendingLabel="Deleting…" iconLabel="Delete student" confirmation={`Delete the student account for ${s.name}?`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </FormButton>
                </form>
              </div>
            </td>
          </>,
        };
        })} />
    </div>
  );
}

import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import { FormButton } from '@/app/form-button';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { fail, isUniqueViolation, succeed } from '@/lib/validate';
import { InviteStudentForm } from './invite-student-form';
import { extendStudentAccess, toggleAiInterview } from './actions';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL, normalizeTrack } from '@/lib/tracks';
import { revokePasswordInvites } from '@/lib/password-invites';
import {
  WEEKLY_ATTEMPT_WINDOW_MS,
  formatInterviewCostUsd,
  interviewLevelLabel,
  type InterviewGrade,
} from '@/lib/interview';
import { studentAccessDaysRemaining, studentAccessIsActive } from '@/lib/student-access';
import {
  AiInterviewModal,
  type AdminInterviewAttempt,
  type AdminInterviewTranscriptMessage,
} from './ai-interview-modal';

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

function parseStoredGrade(raw: unknown): InterviewGrade | null {
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(String(raw)) as Partial<InterviewGrade>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.summary !== 'string' && !Array.isArray(parsed.dimensions)) return null;
    const verdicts = ['strong_yes', 'yes', 'mixed', 'no'] as const;
    const verdict = verdicts.includes(parsed.verdict as (typeof verdicts)[number])
      ? (parsed.verdict as InterviewGrade['verdict'])
      : 'mixed';
    return {
      overallScore: Math.max(0, Math.min(100, Math.round(Number(parsed.overallScore) || 0))),
      verdict,
      summary: String(parsed.summary ?? ''),
      dimensions: Array.isArray(parsed.dimensions)
        ? parsed.dimensions
            .map((item) => ({
              name: String((item as { name?: unknown })?.name ?? '').trim(),
              score: Math.max(0, Math.min(100, Math.round(Number((item as { score?: unknown })?.score) || 0))),
              feedback: String((item as { feedback?: unknown })?.feedback ?? ''),
            }))
            .filter((item) => item.name)
        : [],
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map((item) => String(item)) : [],
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map((item) => String(item)) : [],
      nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps.map((item) => String(item)) : [],
      gradedAt: Number(parsed.gradedAt) || 0,
      model: String(parsed.model ?? ''),
    };
  } catch {
    return null;
  }
}

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await need(true);
  const { err, ok } = await searchParams;
  const st = await sql`select id,username,name,onboarded_at,access_until,advance_waitlist,ai_interview_enabled,interview_level from users where role='student' order by name`;
  const usageRows = await sql`
    select student_id, count(*) as n, sum(est_cost_usd) as cost from interview_attempts
    where ended_at is not null and started_at >= ${Date.now() - WEEKLY_ATTEMPT_WINDOW_MS}
    group by student_id
  `;
  const usageByStudent = new Map<number, { attempts: number; costUsd: number }>();
  for (const row of usageRows) {
    usageByStudent.set(Number(row.student_id), {
      attempts: Number(row.n ?? 0),
      costUsd: Math.max(0, Number(row.cost ?? 0)),
    });
  }
  const attemptRows = await sql`
    select id, student_id, level, started_at, ended_at, end_reason, duration_seconds, stt_seconds,
           llm_input_tokens, llm_output_tokens, tts_characters, est_cost_usd, grade_json
    from interview_attempts
    where ended_at is not null
    order by started_at desc
  `;
  const messageRows = await sql`
    select attempt_id, seq, role, text from interview_messages order by attempt_id, seq
  `;
  const messagesByAttempt = new Map<number, AdminInterviewTranscriptMessage[]>();
  for (const row of messageRows) {
    const attemptId = Number(row.attempt_id);
    const entries = messagesByAttempt.get(attemptId) ?? [];
    entries.push({ seq: Number(row.seq ?? 0), role: String(row.role ?? ''), text: String(row.text ?? '') });
    messagesByAttempt.set(attemptId, entries);
  }
  const attemptsByStudent = new Map<number, AdminInterviewAttempt[]>();
  for (const row of attemptRows) {
    const studentId = Number(row.student_id);
    const attemptId = Number(row.id);
    const endReason = row.end_reason == null ? '' : String(row.end_reason);
    const entries = attemptsByStudent.get(studentId) ?? [];
    entries.push({
      id: attemptId,
      levelLabel: interviewLevelLabel(row.level),
      whenLabel: formatAttemptWhen(Number(row.started_at ?? 0)),
      endReasonLabel: endReasonLabel(endReason),
      counted: endReason !== 'error',
      durationSeconds: Math.max(0, Number(row.duration_seconds ?? 0)),
      sttSeconds: Math.max(0, Number(row.stt_seconds ?? 0)),
      llmInputTokens: Math.max(0, Number(row.llm_input_tokens ?? 0)),
      llmOutputTokens: Math.max(0, Number(row.llm_output_tokens ?? 0)),
      ttsCharacters: Math.max(0, Number(row.tts_characters ?? 0)),
      estCostUsd: Math.max(0, Number(row.est_cost_usd ?? 0)),
      grade: parseStoredGrade(row.grade_json),
      messages: messagesByAttempt.get(attemptId) ?? [],
    });
    attemptsByStudent.set(studentId, entries);
  }
  const access = await sql`
    select a.user_id, s.track,
           case when c.user_id is null then 0 else 1 end as completed
    from session_access a
    join sessions s on a.session_id=s.id
    left join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    order by s.session_number
  `;
  const sessionsByStudent = new Map<number, { track: string; completed: boolean }[]>();
  for (const row of access) {
    const userId = Number(row.user_id);
    const entries = sessionsByStudent.get(userId) ?? [];
    entries.push({ track: normalizeTrack(row.track), completed: Boolean(Number(row.completed)) });
    sessionsByStudent.set(userId, entries);
  }

  const totalStudents = st.length;
  const activeAccessCount = st.filter((s) => studentAccessIsActive(s.access_until)).length;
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

      <div className="table-panel" role="region" aria-label="Student list" tabIndex={0}>
        <table className="data-table student-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Access &amp; invite</th>
              <th scope="col">AI Interview</th>
              <th scope="col">Advance wait-list</th>
              <th scope="col">Sessions</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {st.map((s) => {
              const assigned = sessionsByStudent.get(Number(s.id)) ?? [];
              const basicAssigned = assigned.filter((session) => session.track === 'basic');
              const advanceAssigned = assigned.filter((session) => session.track === 'advance');
              const basicCompleted = Math.min(BASIC_TRACK_TOTAL, basicAssigned.filter((session) => session.completed).length);
              const advanceCompleted = Math.min(ADVANCE_TRACK_TOTAL, advanceAssigned.filter((session) => session.completed).length);
              const activeAccess = studentAccessIsActive(s.access_until);
              const daysLeft = Math.max(0, studentAccessDaysRemaining(s.access_until) ?? 0);
              const enabled = Number(s.ai_interview_enabled ?? 0) === 1;
              const attemptCount = usageByStudent.get(Number(s.id))?.attempts ?? 0;
              const attempts = attemptsByStudent.get(Number(s.id)) ?? [];
              return (
                <tr key={s.id}>
                  <td data-label="Student">
                    <div className="student-cell">
                      <p className="student-cell-name wrap-anywhere">@{s.username}</p>
                    </div>
                  </td>
                  <td data-label="Access & invite">
                    <div className="student-cell">
                      <p className="student-access-line">
                        <span className={activeAccess ? 'ai-pill ai-pill-ok' : 'ai-pill ai-pill-danger'}>
                          {activeAccess ? 'Active' : 'Inactive'}
                        </span>
                        <span className="muted">
                          {daysLeft} day{daysLeft === 1 ? '' : 's'} left
                        </span>
                      </p>
                    </div>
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
                    </div>
                  </td>
                  <td data-label="Advance wait-list" className="muted whitespace-nowrap">
                    {Number(s.advance_waitlist ?? 0) === 1 ? 'Joined' : 'Not joined'}
                  </td>
                  <td data-label="Sessions">
                    <div className="student-cell">
                      <p className="student-count-line">
                        Basic <span className="tabular-nums">{basicCompleted} / {BASIC_TRACK_TOTAL}</span>
                      </p>
                      <p className="student-count-line">
                        Advance <span className="tabular-nums">{advanceCompleted} / {ADVANCE_TRACK_TOTAL}</span>
                      </p>
                    </div>
                  </td>
                  <td data-label="Actions">
                    <div className="student-row-actions">
                      <details className="student-password">
                        <summary className="btn-secondary">Change password</summary>
                        <form action={pw} className="mt-3 grid gap-2">
                          <input type="hidden" name="id" value={s.id} />
                          <label className="field-label">
                            New password (at least 8 characters)
                            <input className="field-input" name="p" type="password" minLength={8} autoComplete="new-password" required />
                          </label>
                          <div><FormButton pendingLabel="Saving…">Save password</FormButton></div>
                        </form>
                      </details>
                      <form action={extendStudentAccess}>
                        <input type="hidden" name="id" value={s.id} />
                        <FormButton className="btn-secondary" pendingLabel="Extending…">Add 90 days</FormButton>
                      </form>
                      <form action={toggleAiInterview} data-ai-interview-form={s.id}>
                        <input type="hidden" name="id" value={s.id} />
                        <FormButton className="btn-secondary" pendingLabel={enabled ? 'Deactivating…' : 'Activating…'}>
                          {enabled ? 'Deactivate AI Interview' : 'Activate AI Interview'}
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
                        <FormButton className="btn-danger" pendingLabel="Deleting…" confirmation={`Delete the student account for ${s.name}?`}>
                          Delete
                        </FormButton>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {st.length === 0 && (
          <p className="muted px-4 py-6">No students yet. Use the form above to add the first one.</p>
        )}
      </div>
    </div>
  );
}

import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import Link from 'next/link';
import { FormButton } from '@/app/form-button';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { fail, isUniqueViolation, succeed } from '@/lib/validate';
import { InviteStudentForm } from './invite-student-form';
import { extendStudentAccess } from './actions';
import { fmtDate } from '@/lib/validate';
import { revokeStudentInvite } from './actions';
import { ReplacementInviteForm } from './replacement-invite-form';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL, normalizeTrack, trackLabel } from '@/lib/tracks';
import { revokePasswordInvites } from '@/lib/password-invites';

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
  await sql`delete from users where id=${id} and role='student'`;
  revalidatePath('/admin/students');
  revalidatePath('/sessions');
  succeed('/admin/students', 'Student deleted.');
}

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await need(true);
  const { err, ok } = await searchParams;
  const st = await sql`select id,username,name,email,onboarded_at,access_until,advance_waitlist from users where role='student' order by name`;
  const inviteRows = await sql`select user_id,expires_at,used_at,revoked_at from password_setup_tokens order by expires_at desc`;
  const latestInvite = new Map<number, any>();
  for (const invite of inviteRows) if (!latestInvite.has(Number(invite.user_id))) latestInvite.set(Number(invite.user_id), invite);
  const access = await sql`
    select a.user_id,s.id as session_id,s.session_number,s.track,s.title,
           case when c.user_id is null then 0 else 1 end as completed
    from session_access a
    join sessions s on a.session_id=s.id
    left join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    order by s.session_number
  `;
  const sessionsByStudent = new Map<number, { id: number; number: number; track: string; title: string; completed: boolean }[]>();
  for (const row of access) {
    const userId = Number(row.user_id);
    const entries = sessionsByStudent.get(userId) ?? [];
    entries.push({ id: Number(row.session_id), number: Number(row.session_number), track: normalizeTrack(row.track), title: String(row.title), completed: Boolean(Number(row.completed)) });
    sessionsByStudent.set(userId, entries);
  }

  return (
    <div className="space-y-4">
      <header className="page-header">
        <div>
          <h1 className="page-title">Students</h1>
            <p className="page-subtitle">Create student accounts and share their one-time password setup link.</p>
        </div>
      </header>
      {err && <p role="alert" className="alert-error">{err}</p>}
      {ok && <p role="status" className="alert-success">{ok}</p>}

      <details className="editor-panel" open={st.length === 0 || err ? true : undefined}>
        <summary className="editor-summary">New student</summary>
        <div className="editor-body">
          <InviteStudentForm />
        </div>
      </details>

      <div className="table-panel" role="region" aria-label="Student list" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Access until</th>
              <th scope="col">Invite</th>
              <th scope="col">Advance wait-list</th>
              <th scope="col">Assigned sessions</th>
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
              return (
              <tr key={s.id}>
                <td data-label="Student" className="w-1/2 wrap-anywhere">
                  <div className="student-table-identity">
                    <p className="font-medium">{s.name}</p>
                    <p className="muted">@{s.username}</p>
                    <p className="muted">{s.email}</p>
                  </div>
                </td>
                <td data-label="Access until" className="muted whitespace-nowrap">{fmtDate(s.access_until)}</td>
                <td data-label="Invite" className="muted whitespace-nowrap">
                  {s.onboarded_at ? 'Accepted' : (() => {
                    const invite = latestInvite.get(Number(s.id));
                    if (!invite) return 'No invite';
                    if (invite.used_at) return 'Accepted';
                    if (invite.revoked_at) return 'Revoked';
                    if (Number(invite.expires_at) <= Date.now()) return 'Expired';
                    return `Pending · expires ${new Date(Number(invite.expires_at)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}`;
                  })()}
                </td>
                <td data-label="Advance wait-list" className="muted whitespace-nowrap">{Number(s.advance_waitlist ?? 0) === 1 ? 'Joined' : 'Not joined'}</td>
                <td data-label="Assigned sessions">
                  <div className="grid gap-2">
                    {assigned.length ? (
                      <div className="student-access-list">
                        {assigned.map((session) => (
                          <Link key={session.id} className="student-session-chip" href={`/admin/sessions?edit=${session.id}#edit-session`}>
                            <span className="muted">#{session.number}</span> {session.title}
                            <span className="muted">· {trackLabel(session.track)}</span>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <span className="access-empty">No sessions assigned</span>
                    )}
                    <div className="grid gap-1">
                      <p className="assigned-progress">{`Basic: ${basicCompleted} of ${BASIC_TRACK_TOTAL} complete`}</p>
                      <p className="assigned-progress">{`Advance: ${advanceCompleted} of ${ADVANCE_TRACK_TOTAL} complete`}</p>
                    </div>
                  </div>
                </td>
                <td data-label="Actions">
                  <div className="flex flex-wrap items-start gap-2">
                    {!s.onboarded_at && <>
                      <ReplacementInviteForm id={Number(s.id)} />
                      {latestInvite.get(Number(s.id)) && !latestInvite.get(Number(s.id)).used_at && !latestInvite.get(Number(s.id)).revoked_at && Number(latestInvite.get(Number(s.id)).expires_at) > Date.now() && <form action={revokeStudentInvite}><input type="hidden" name="id" value={s.id} /><FormButton className="btn-secondary" pendingLabel="Revoking…" confirmation="Revoke the active invite link?">Revoke invite</FormButton></form>}
                    </>}
                    <form action={extendStudentAccess}>
                      <input type="hidden" name="id" value={s.id} />
                      <FormButton className="btn-secondary" pendingLabel="Extending…">Add 90 days</FormButton>
                    </form>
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

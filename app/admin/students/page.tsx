import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import Link from 'next/link';
import { FormButton } from '@/app/form-button';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { fail, isUniqueViolation, succeed } from '@/lib/validate';

export const dynamic = 'force-dynamic';

async function add(f: FormData) {
  'use server';
  await need(true);

  const name = String(f.get('n') ?? '').trim();
  const username = String(f.get('u') ?? '').trim().toLowerCase();
  const password = String(f.get('p') ?? '');

  if (!name) fail('/admin/students', 'Full name is required.');
  if (name.length > 100) fail('/admin/students', 'Full name must be 100 characters or fewer.');
  if (!/^[a-z0-9._-]{2,32}$/.test(username)) {
    fail('/admin/students', 'Username must be 2–32 characters using letters, numbers, dot, underscore or dash.');
  }
  if (password.length < 6) fail('/admin/students', 'Password must be at least 6 characters.');

  const hash = await bcrypt.hash(password, 10);
  try {
    await sql`insert into users(username,name,password_hash,role) values (${username},${name},${hash},'student')`;
  } catch (error) {
    if (isUniqueViolation(error)) fail('/admin/students', `Username "${username}" is already taken.`);
    throw error;
  }

  revalidatePath('/admin/students');
  succeed('/admin/students', `Student ${name} added.`);
}

async function pw(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id'));
  const password = String(f.get('p') ?? '');
  if (!Number.isInteger(id) || id < 1) fail('/admin/students', 'Invalid student.');
  if (password.length < 6) fail('/admin/students', 'Password must be at least 6 characters.');

  const exists = await sql`select id from users where id=${id} and role='student'`;
  if (!exists.length) fail('/admin/students', 'That student no longer exists.');

  const hash = await bcrypt.hash(password, 10);
  await sql`update users set password_hash=${hash} where id=${id} and role='student'`;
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
  const st = await sql`select id,username,name from users where role='student' order by name`;
  const access = await sql`
    select a.user_id,s.id as session_id,s.session_number,s.title
    from session_access a join sessions s on a.session_id=s.id
    order by s.session_number
  `;
  const sessionsByStudent = new Map<number, { id: number; number: number; title: string }[]>();
  for (const row of access) {
    const userId = Number(row.user_id);
    const entries = sessionsByStudent.get(userId) ?? [];
    entries.push({ id: Number(row.session_id), number: Number(row.session_number), title: String(row.title) });
    sessionsByStudent.set(userId, entries);
  }

  return (
    <div className="space-y-4">
      <header className="page-header">
        <div>
          <h1 className="page-title">Students</h1>
          <p className="page-subtitle">Create student accounts and manage their sign-in details.</p>
        </div>
      </header>
      {err && <p role="alert" className="alert-error">{err}</p>}
      {ok && <p role="status" className="alert-success">{ok}</p>}

      <details className="editor-panel" open={st.length === 0 || err ? true : undefined}>
        <summary className="editor-summary">New student</summary>
        <div className="editor-body">
          <form action={add} className="form-grid">
            <label className="field-label">
              Full name
              <input className="field-input" name="n" maxLength={100} autoComplete="off" required />
            </label>
            <label className="field-label">
              Username
              <input className="field-input" name="u" autoCapitalize="none" autoComplete="off" required />
            </label>
            <label className="field-label">
              Password (at least 6 characters)
              <input className="field-input" name="p" type="password" minLength={6} autoComplete="new-password" required />
            </label>
            <div className="form-grid-full">
              <FormButton pendingLabel="Adding…">Add student</FormButton>
            </div>
          </form>
        </div>
      </details>

      <div className="table-panel" role="region" aria-label="Student list" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Assigned sessions</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {st.map((s) => (
              <tr key={s.id}>
                <td data-label="Student" className="w-1/2 wrap-anywhere">
                  <div className="student-table-identity">
                    <p className="font-medium">{s.name}</p>
                    <p className="muted">@{s.username}</p>
                  </div>
                </td>
                <td data-label="Assigned sessions">
                  {sessionsByStudent.get(Number(s.id))?.length ? (
                    <div className="student-access-list">
                      {sessionsByStudent.get(Number(s.id))!.map((session) => (
                        <Link key={session.id} className="student-session-chip" href={`/admin/sessions?edit=${session.id}#edit-session`}>
                          <span className="muted">#{session.number}</span> {session.title}
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <span className="access-empty">No sessions assigned</span>
                  )}
                </td>
                <td data-label="Actions">
                  <div className="flex flex-wrap items-start gap-2">
                    <details className="student-password">
                      <summary className="btn-secondary">Change password</summary>
                      <form action={pw} className="mt-3 grid gap-2">
                        <input type="hidden" name="id" value={s.id} />
                        <label className="field-label">
                          New password (at least 6 characters)
                          <input className="field-input" name="p" type="password" minLength={6} autoComplete="new-password" required />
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
            ))}
          </tbody>
        </table>
        {st.length === 0 && (
          <p className="muted px-4 py-6">No students yet. Use the form above to add the first one.</p>
        )}
      </div>
    </div>
  );
}

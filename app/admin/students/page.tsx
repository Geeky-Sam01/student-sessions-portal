import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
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

const input = 'border rounded-lg px-3 py-2 text-base w-full';

export default async function P({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await need(true);
  const { err, ok } = await searchParams;
  const st = await sql`select id,username,name from users where role='student' order by name`;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Students</h1>
      {err && <p className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{err}</p>}
      {ok && <p className="bg-green-50 border border-green-200 text-green-800 rounded-lg px-3 py-2 text-sm">{ok}</p>}

      <form action={add} className="bg-white border rounded-xl p-4 grid sm:grid-cols-4 gap-3">
        <input
          className={input}
          name="n"
          placeholder="Full name"
          aria-label="Full name"
          maxLength={100}
          autoComplete="off"
          required
        />
        <input
          className={input}
          name="u"
          placeholder="Username"
          aria-label="Username"
          autoCapitalize="none"
          autoComplete="off"
          required
        />
        <input
          className={input}
          name="p"
          type="password"
          placeholder="Password (min 6 characters)"
          aria-label="Password"
          minLength={6}
          autoComplete="new-password"
          required
        />
        <button className="bg-stone-900 text-white rounded-lg py-2">Add student</button>
      </form>

      <div className="bg-white border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-stone-500 border-b bg-stone-50">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Username</th>
              <th className="px-4 py-3 font-medium">Change password</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {st.map((s) => (
              <tr key={s.id} className="border-b last:border-0">
                <td className="px-4 py-3 font-medium align-middle">{s.name}</td>
                <td className="px-4 py-3 text-stone-500 align-middle">{s.username}</td>
                <td className="px-4 py-3 align-middle">
                  <form action={pw} className="flex gap-2">
                    <input type="hidden" name="id" value={s.id} />
                    <input
                      className="border rounded-lg px-3 py-1.5 text-sm w-full min-w-32 max-w-xs"
                      name="p"
                      type="password"
                      placeholder="New password (min 6)"
                      aria-label={`New password for ${s.name}`}
                      minLength={6}
                      autoComplete="new-password"
                      required
                    />
                    <button className="border rounded-lg px-3 py-1.5 text-sm whitespace-nowrap">Change</button>
                  </form>
                </td>
                <td className="px-4 py-3 align-middle text-right">
                  <form action={del}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className="text-red-600 text-sm">Delete</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {st.length === 0 && (
          <p className="text-stone-500 text-sm px-4 py-6">No students yet. Add the first one above.</p>
        )}
      </div>
    </div>
  );
}

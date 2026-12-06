import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { sql } from '@/lib/db';
import { login } from '@/lib/auth';

async function go(f: FormData) {
  'use server';
  const username = String(f.get('u') ?? '').trim().toLowerCase();
  const password = String(f.get('p') ?? '');
  const r = await sql`select id,password_hash from users where username=${username}`;
  if (!r[0] || !(await bcrypt.compare(password, r[0].password_hash))) redirect('/login?e=1');
  await login(r[0].id);
  redirect('/sessions');
}

const input = 'w-full border rounded-lg px-3 py-3 text-base';

export default async function P({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  return (
    <form action={go} className="max-w-sm mx-auto mt-16 bg-white border rounded-xl p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Log in</h1>
      {e && <p className="text-red-600 text-sm">Wrong username or password.</p>}
      <input
        className={input}
        name="u"
        placeholder="Username"
        aria-label="Username"
        autoCapitalize="none"
        autoComplete="username"
        required
      />
      <input
        className={input}
        name="p"
        type="password"
        placeholder="Password"
        aria-label="Password"
        autoComplete="current-password"
        required
      />
      <button className="w-full bg-stone-900 text-white rounded-lg py-3">Log in</button>
    </form>
  );
}

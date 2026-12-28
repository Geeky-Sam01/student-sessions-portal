import { SignJWT, jwtVerify } from 'jose';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { sql } from './db';
import { authSecret } from './env';
import { securityAudit } from './security-audit';

export async function login(id: number, remember = true) {
  const row = (await sql`select token_version, role from users where id=${id}`)[0];
  if (!row) throw new Error('Cannot create a session for a missing user.');
  const seconds = remember ? (row.role === 'admin' ? 8 * 60 * 60 : 30 * 24 * 60 * 60) : 30 * 60;
  const t = await new SignJWT({ id, tv: Number(row.token_version ?? 0) })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(`${seconds}s`)
    .sign(authSecret());
  const options: any = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
  if (remember) options.maxAge = seconds;
  const cookieStore = await cookies();
  if (row.role === 'student') {
    const signedInAt = Date.now();
    await sql`update users set last_login_at=${signedInAt} where id=${id} and role=${'student'}
      and (last_login_at is null or last_login_at < ${signedInAt})`;
  }
  cookieStore.set('s', t, options);
  if (row.role === 'admin') securityAudit('admin_login', { userId: id });
}

// Re-checks the DB so deleted users / role changes take effect immediately.
// React cache() dedupes the layout's me() call with each page's need() call in
// the same render pass; Server Actions and Route Handlers still run it fresh.
export const me = cache(async () => {
  const t = (await cookies()).get('s')?.value;
  if (!t) return null;
  try {
    const p: any = (await jwtVerify(t, authSecret(), { algorithms: ['HS256'] })).payload;
    const u = (await sql`select id,username,name,role,token_version,onboarded_at,access_until,ai_interview_enabled,interview_level from users where id=${p.id}`)[0];
    if (!u || Number(u.token_version ?? 0) !== Number(p.tv ?? 0)) return null;
    return u;
  } catch {
    return null;
  }
});

export async function need(admin = false) {
  const u = await me();
  if (!u) redirect('/login');
  if (admin && u.role !== 'admin') redirect('/sessions');
  return u;
}

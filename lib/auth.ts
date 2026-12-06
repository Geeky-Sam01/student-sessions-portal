import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { sql } from './db';
import { authSecret } from './env';

export async function login(id: number) {
  const t = await new SignJWT({ id })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('7d')
    .sign(authSecret());
  (await cookies()).set('s', t, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 604800,
  });
}

// Re-checks the DB so deleted users / role changes take effect immediately
export async function me() {
  const t = (await cookies()).get('s')?.value;
  if (!t) return null;
  try {
    const p: any = (await jwtVerify(t, authSecret())).payload;
    return (await sql`select id,name,role from users where id=${p.id}`)[0] || null;
  } catch {
    return null;
  }
}

export async function need(admin = false) {
  const u = await me();
  if (!u) redirect('/login');
  if (admin && u.role !== 'admin') redirect('/sessions');
  return u;
}

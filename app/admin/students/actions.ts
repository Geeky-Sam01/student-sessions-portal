'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { createPasswordInvite } from '@/lib/password-invites';

export type InviteResult = { url?: string; error?: string };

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
    const token = await createPasswordInvite(Number(rows[0].id));
    const h = await headers();
    const host = h.get('x-forwarded-host') || h.get('host');
    const protocol = h.get('x-forwarded-proto') || 'http';
    const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || (host ? `${protocol}://${host}` : 'http://localhost:3000');
    return { url: `${base.replace(/\/$/, '')}/invite?token=${encodeURIComponent(token)}` };
  } catch (e: any) {
    if (String(e?.message ?? '').toLowerCase().includes('unique')) return { error: 'That username or email is already in use.' };
    throw e;
  }
}

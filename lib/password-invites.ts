import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { sql } from './db';
import { addDaysToIsoDate, STUDENT_ACCESS_DAYS, todayInPortalTimezone } from './student-access';
import { authSecret } from './env';

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const encryptToken = (token: string) => {
  const key = createHash('sha256').update(authSecret()).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
};
const decryptToken = (value: string) => {
  const [ivText, tagText, dataText] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(authSecret()).digest(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataText, 'base64url')), decipher.final()]).toString('utf8');
};

export async function createPasswordInvite(userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await sql`update password_setup_tokens set revoked_at=${Date.now()}, token_ciphertext=null where user_id=${userId} and used_at is null and revoked_at is null`;
  await sql`insert into password_setup_tokens(token_hash,user_id,expires_at,used_at,revoked_at,token_ciphertext) values (${tokenHash(token)},${userId},${Date.now() + 24 * 60 * 60 * 1000},null,null,${encryptToken(token)})`;
  return token;
}

export async function activePasswordInvite(userId: number): Promise<{ token: string; expiresAt: number } | null> {
  const rows = await sql`select token_ciphertext,expires_at from password_setup_tokens where user_id=${userId} and used_at is null and revoked_at is null and expires_at>${Date.now()} order by expires_at desc limit 1`;
  if (!rows[0]?.token_ciphertext) return null;
  try { return { token: decryptToken(String(rows[0].token_ciphertext)), expiresAt: Number(rows[0].expires_at) }; } catch { return null; }
}

export async function passwordInviteUsername(token: string): Promise<string | null> {
  if (!token || token.length > 200) return null;
  const rows = await sql`
    select u.username
    from password_setup_tokens t join users u on u.id=t.user_id
    where t.token_hash=${tokenHash(token)} and t.used_at is null and t.revoked_at is null and t.expires_at>${Date.now()} and u.role='student'
    limit 1
  `;
  return rows[0]?.username ? String(rows[0].username) : null;
}

export async function completePasswordInvite(token: string, passwordHash: string): Promise<boolean> {
  if (!token || token.length > 200) return false;
  const now = Date.now();
  const rows = await sql`update password_setup_tokens set used_at=${now} where token_hash=${tokenHash(token)} and used_at is null and revoked_at is null and expires_at>${now} returning user_id`;
  if (!rows.length) return false;
  const onboardedAt = todayInPortalTimezone();
  const accessUntil = addDaysToIsoDate(onboardedAt, STUDENT_ACCESS_DAYS);
  try {
    const updated = await sql`update users set password_hash=${passwordHash},token_version=token_version+1,onboarded_at=${onboardedAt},access_until=${accessUntil} where id=${rows[0].user_id} and role='student' returning id`;
    if (!updated.length) throw new Error('Invite student no longer exists.');
    await sql`update password_setup_tokens set token_ciphertext=null where token_hash=${tokenHash(token)} and used_at=${now}`;
    return true;
  } catch (error) {
    await sql`update password_setup_tokens set used_at=null where token_hash=${tokenHash(token)} and used_at=${now} and revoked_at is null`;
    throw error;
  }
}

export async function revokePasswordInvites(userId: number): Promise<void> {
  await sql`update password_setup_tokens set revoked_at=${Date.now()}, token_ciphertext=null where user_id=${userId} and used_at is null and revoked_at is null`;
}

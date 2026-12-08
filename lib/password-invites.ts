import { createHash, randomBytes } from 'node:crypto';
import { sql } from './db';
import { addDaysToIsoDate, STUDENT_ACCESS_DAYS, todayInPortalTimezone } from './student-access';

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createPasswordInvite(userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await sql`update password_setup_tokens set revoked_at=${Date.now()} where user_id=${userId} and used_at is null and revoked_at is null`;
  await sql`insert into password_setup_tokens(token_hash,user_id,expires_at,used_at,revoked_at) values (${tokenHash(token)},${userId},${Date.now() + 24 * 60 * 60 * 1000},null,null)`;
  return token;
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
  const rows = await sql`update password_setup_tokens set used_at=${Date.now()} where token_hash=${tokenHash(token)} and used_at is null and revoked_at is null and expires_at>${Date.now()} returning user_id`;
  if (!rows.length) return false;
  const onboardedAt = todayInPortalTimezone();
  const accessUntil = addDaysToIsoDate(onboardedAt, STUDENT_ACCESS_DAYS);
  await sql`update users set password_hash=${passwordHash},token_version=token_version+1,onboarded_at=${onboardedAt},access_until=${accessUntil} where id=${rows[0].user_id} and role='student'`;
  return true;
}

export async function revokePasswordInvites(userId: number): Promise<void> {
  await sql`update password_setup_tokens set revoked_at=${Date.now()} where user_id=${userId} and used_at is null and revoked_at is null`;
}

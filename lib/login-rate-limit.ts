import { createHmac } from 'node:crypto';
import { sql } from './db';
import { authSecret } from './env';

export const LOGIN_LOCK_MS = 15 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const PAIR_LOCK_ON_ATTEMPT = 6;
const IP_LOCK_ON_FAILURE = 30;

function hashBucket(scope: string, value: string) {
  return createHmac('sha256', authSecret()).update(`${scope}\0${value}`).digest('hex');
}

export const RATE_LIMIT_LOCK_MS = LOGIN_LOCK_MS;

// Purpose-separated key derivation shared by login and invite throttling. Raw usernames,
// tokens and IPs never reach the table, and scopes cannot collide.
export function rateLimitBucketKey(scope: string, value: string) {
  return hashBucket(scope, value);
}

export function loginBucketKeys(ip: string, username: string) {
  return {
    pair: hashBucket('login-pair', `${ip}\0${username}`),
    account: hashBucket('login-account', username),
    ip: hashBucket('login-ip', ip),
  };
}

export async function isBucketBlocked(bucketKey: string, now = Date.now()) {
  const rows = await sql`select blocked_until from login_rate_limits where bucket_key=${bucketKey}`;
  return Number(rows[0]?.blocked_until ?? 0) > now;
}

export async function isLoginIpBlocked(bucketKey: string, now = Date.now()) {
  return isBucketBlocked(bucketKey, now);
}

async function recordAttempt(bucketKey: string, blockOnAttempt: number, now: number) {
  const cutoff = now - WINDOW_MS;
  const rows = await sql`
    insert into login_rate_limits(bucket_key,window_started_at,attempts,blocked_until,updated_at)
    values (${bucketKey},${now},1,0,${now})
    on conflict (bucket_key) do update set
      window_started_at = case
        when login_rate_limits.blocked_until <= ${now}
          and login_rate_limits.window_started_at <= ${cutoff}
        then ${now} else login_rate_limits.window_started_at end,
      attempts = case
        when login_rate_limits.blocked_until <= ${now}
          and login_rate_limits.window_started_at <= ${cutoff}
        then 1 else login_rate_limits.attempts + 1 end,
      blocked_until = case
        when login_rate_limits.blocked_until > ${now} then login_rate_limits.blocked_until
        when login_rate_limits.window_started_at <= ${cutoff} then 0
        when login_rate_limits.attempts + 1 >= ${blockOnAttempt} then ${now + LOGIN_LOCK_MS}
        else 0 end,
      updated_at = ${now}
    returning attempts,blocked_until
  `;
  return Number(rows[0]?.blocked_until ?? 0) > now;
}

export async function allowBucketAttempt(bucketKey: string, blockOnAttempt: number, now = Date.now()) {
  await sql`delete from login_rate_limits where updated_at < ${now - RETENTION_MS}`;
  return !(await recordAttempt(bucketKey, blockOnAttempt, now));
}

export async function recordBucketFailure(bucketKey: string, blockOnAttempt: number, now = Date.now()) {
  return recordAttempt(bucketKey, blockOnAttempt, now);
}

export async function allowLoginAttempt(bucketKey: string, now = Date.now()) {
  return allowBucketAttempt(bucketKey, PAIR_LOCK_ON_ATTEMPT, now);
}

export async function recordFailedLogin(bucketKey: string, now = Date.now()) {
  return recordBucketFailure(bucketKey, IP_LOCK_ON_FAILURE, now);
}

export async function clearLoginBucket(pairKey: string) {
  await sql`delete from login_rate_limits where bucket_key=${pairKey}`;
}

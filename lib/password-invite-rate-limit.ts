import {
  RATE_LIMIT_LOCK_MS,
  allowBucketAttempt,
  isBucketBlocked,
  rateLimitBucketKey,
  recordBucketFailure,
} from './login-rate-limit';

// Invite setup reuses the login throttle table with purpose-separated HMAC keys, so an
// invite cooldown can never lock a login bucket (or the reverse). Only the derived keys
// are stored; raw tokens and IP addresses stay out of the database.
export const INVITE_LOCK_MS = RATE_LIMIT_LOCK_MS;
const TOKEN_LOCK_ON_ATTEMPT = 6;
const IP_LOCK_ON_FAILURE = 30;

export function inviteBucketKeys(ip: string, token: string) {
  return {
    token: rateLimitBucketKey('invite-token', `${ip}\0${token}`),
    ip: rateLimitBucketKey('invite-ip', ip),
  };
}

export async function isInviteIpBlocked(bucketKey: string, now = Date.now()) {
  return isBucketBlocked(bucketKey, now);
}

export async function allowInviteAttempt(bucketKey: string, now = Date.now()) {
  return allowBucketAttempt(bucketKey, TOKEN_LOCK_ON_ATTEMPT, now);
}

export async function recordFailedInvite(bucketKey: string, now = Date.now()) {
  return recordBucketFailure(bucketKey, IP_LOCK_ON_FAILURE, now);
}

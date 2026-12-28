import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { completePasswordInvite, passwordInviteUsername } from '@/lib/password-invites';
import { allowInviteAttempt, inviteBucketKeys, isInviteIpBlocked, recordFailedInvite } from '@/lib/password-invite-rate-limit';
import { FormButton } from '@/app/form-button';
import { CopyButton } from '@/app/copy-button';

export const dynamic = 'force-dynamic';

async function setPassword(f: FormData) {
  'use server';
  const token = String(f.get('token') ?? '');
  const password = String(f.get('password') ?? '');
  if (!token || token.length > 200) redirect('/invite?error=expired');

  const requestHeaders = await headers();
  const ip = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const keys = inviteBucketKeys(ip, token);
  if (ip !== 'unknown' && await isInviteIpBlocked(keys.ip)) redirect('/invite?error=locked');
  if (!(await allowInviteAttempt(keys.token))) redirect('/invite?error=locked');

  // Reject dead tokens before bcrypt work; completePasswordInvite stays the one-use authority.
  if (!(await passwordInviteUsername(token))) {
    await recordFailedInvite(keys.ip);
    redirect('/invite?error=expired');
  }
  if (password.length < 8) redirect(`/invite?token=${encodeURIComponent(token)}&error=short`);
  if (Buffer.byteLength(password, 'utf8') > 72) redirect(`/invite?token=${encodeURIComponent(token)}&error=long`);
  const hash = await bcrypt.hash(password, 10);
  if (!(await completePasswordInvite(token, hash))) {
    await recordFailedInvite(keys.ip);
    redirect('/invite?error=expired');
  }
  redirect('/login?invited=1');
}

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  const username = token ? await passwordInviteUsername(token) : null;
  return <section className="login-shell animate-in" aria-labelledby="invite-title">
    <div className="login-form-side">
      <form action={setPassword} className="login-form">
        <h1 id="invite-title">Welcome to Sam&apos;s Classroom</h1>
        <p className="login-form-intro">Set your password to activate your account.</p>
        {error === 'expired' && <p role="alert" className="alert-error">This invite link is invalid, expired, or already used. Ask your administrator for a new link.</p>}
        {error === 'locked' && <p role="alert" className="alert-error">Too many setup attempts. Wait 15 minutes, then try again.</p>}
        {error === 'short' && <p role="alert" className="alert-error">Use at least 8 characters for your password.</p>}
        {error === 'long' && <p role="alert" className="alert-error">Use a password of at most 72 UTF-8 bytes.</p>}
        {!token ? <p role="alert" className="alert-error">This invite link is missing its token.</p> : !username ? <p role="alert" className="alert-error">This invite link is invalid, expired, or already used. Ask your administrator to reset your password.</p> : <>
          <input type="hidden" name="token" value={token} />
          <label className="field-label">Username
            <span className="flex gap-2">
              <input className="field-input" value={username} readOnly aria-label="Your username" />
              <CopyButton value={username} label="Copy username" />
            </span>
          </label>
          <label className="field-label">New password<input className="field-input" name="password" type="password" minLength={8} maxLength={128} autoComplete="new-password" required /></label>
          <FormButton className="btn-primary login-submit" pendingLabel="Saving…">Set password</FormButton>
        </>}
      </form>
    </div>
  </section>;
}

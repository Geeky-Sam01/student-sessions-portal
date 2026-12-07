import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { completePasswordInvite, passwordInviteUsername } from '@/lib/password-invites';
import { FormButton } from '@/app/form-button';
import { CopyButton } from '@/app/copy-button';

export const dynamic = 'force-dynamic';

async function setPassword(f: FormData) {
  'use server';
  const token = String(f.get('token') ?? '');
  const password = String(f.get('password') ?? '');
  if (password.length < 8) redirect(`/invite?token=${encodeURIComponent(token)}&error=short`);
  const hash = await bcrypt.hash(password, 10);
  if (!(await completePasswordInvite(token, hash))) redirect('/invite?error=expired');
  redirect('/login?invited=1');
}

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  const username = token ? await passwordInviteUsername(token) : null;
  return <section className="login-shell animate-in" aria-labelledby="invite-title">
    <div className="login-form-side">
      <form action={setPassword} className="login-form">
        <h1 id="invite-title">Set your password</h1>
        <p className="login-form-intro">Choose a password to activate your Sam&apos;s Classroom account.</p>
        {error === 'expired' && <p role="alert" className="alert-error">This invite link is invalid, expired, or already used. Ask your administrator for a new link.</p>}
        {error === 'short' && <p role="alert" className="alert-error">Use at least 8 characters for your password.</p>}
        {!token ? <p role="alert" className="alert-error">This invite link is missing its token.</p> : !username ? <p role="alert" className="alert-error">This invite link is invalid, expired, or already used. Ask your administrator to reset your password.</p> : <>
          <input type="hidden" name="token" value={token} />
          <label className="field-label">Username
            <span className="flex gap-2">
              <input className="field-input" value={username} readOnly aria-label="Your username" />
              <CopyButton value={username} label="Copy username" />
            </span>
          </label>
          <label className="field-label">New password<input className="field-input" name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
          <FormButton className="btn-primary login-submit" pendingLabel="Saving…">Set password</FormButton>
        </>}
      </form>
    </div>
  </section>;
}

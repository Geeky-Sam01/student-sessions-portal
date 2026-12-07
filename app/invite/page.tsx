import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { completePasswordInvite } from '@/lib/password-invites';
import { FormButton } from '@/app/form-button';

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
  return <section className="login-shell animate-in" aria-labelledby="invite-title">
    <div className="login-form-side">
      <form action={setPassword} className="login-form">
        <h1 id="invite-title">Set your password</h1>
        <p className="login-form-intro">Choose a password to activate your Sam&apos;s Classroom account.</p>
        {error === 'expired' && <p role="alert" className="alert-error">This invite link is invalid, expired, or already used. Ask your administrator for a new link.</p>}
        {error === 'short' && <p role="alert" className="alert-error">Use at least 8 characters for your password.</p>}
        {!token ? <p role="alert" className="alert-error">This invite link is missing its token.</p> : <>
          <input type="hidden" name="token" value={token} />
          <label className="field-label">New password<input className="field-input" name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
          <FormButton className="btn-primary login-submit" pendingLabel="Saving…">Set password</FormButton>
        </>}
      </form>
    </div>
  </section>;
}

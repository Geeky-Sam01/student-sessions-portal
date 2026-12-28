import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { ArrowRight, BookOpen } from 'lucide-react';
import { sql } from '@/lib/db';
import { login, me } from '@/lib/auth';
import { allowLoginAttempt, clearLoginBucket, isLoginIpBlocked, loginBucketKeys, recordFailedLogin } from '@/lib/login-rate-limit';
import { FormButton } from '@/app/form-button';
import { BrandLogo } from '@/app/brand-logo';

async function signIn(f: FormData) {
  'use server';
  const username = String(f.get('u') ?? '').trim().toLowerCase();
  const password = String(f.get('p') ?? '');
  const remember = f.get('remember') === 'on';

  const requestHeaders = await headers();
  const ip = requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const keys = loginBucketKeys(ip, username);
  if (ip !== 'unknown' && await isLoginIpBlocked(keys.ip)) redirect('/login?e=1&locked=1');
  if (!(await allowLoginAttempt(keys.account))) redirect('/login?e=1&locked=1');
  if (!(await allowLoginAttempt(keys.pair))) redirect('/login?e=1&locked=1');

  const r = await sql`select id,password_hash from users where username=${username}`;
  const valid = await bcrypt.compare(password, r[0]?.password_hash ?? '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
  if (!r[0] || !valid) {
    const ipLocked = ip !== 'unknown' && await recordFailedLogin(keys.ip);
    redirect(ipLocked ? '/login?e=1&locked=1' : '/login?e=1');
  }
  await clearLoginBucket(keys.pair);
  await clearLoginBucket(keys.account);
  await login(r[0].id, remember);
  redirect('/sessions');
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; locked?: string; invited?: string }>;
}) {
  if (await me()) redirect('/sessions');
  const { e, locked, invited } = await searchParams;

  return (
    <section className="login-shell animate-in" aria-labelledby="sign-in-title">
      <div className="login-hero">
        <div className="brand-lockup">
          <BrandLogo className="brand-mark" />
          <span>
            <span className="brand-name">Sam's Classroom</span>
            <span className="brand-sub">Your learning space</span>
          </span>
        </div>

        <div className="login-hero-body">
          <BookOpen size={30} strokeWidth={1.5} aria-hidden="true" />
          <p className="login-headline">Your class, clearly in view.</p>
          <p>Find your upcoming sessions and the materials your instructor has shared with you.</p>
        </div>
      </div>

      <div className="login-form-side">
        <form action={signIn} className="login-form">
          <h1 id="sign-in-title">Sign in</h1>
          <p className="login-form-intro">
            Use the username and password provided by your administrator.
          </p>
          {invited && <p role="status" className="alert-success">Password set. You can now sign in.</p>}

          {e && (
            <p role="alert" className="alert-error">
              {locked ? 'Too many sign-in attempts. Wait 15 minutes, then try again.' : 'That username and password do not match.'}
            </p>
          )}

          <label className="field-label" htmlFor="login-username">
            Username
            <input
              className="field-input"
              id="login-username"
              name="u"
              autoCapitalize="none"
              autoComplete="username"
              placeholder="Your username"
              required
            />
          </label>

          <label className="field-label" htmlFor="login-password">
            Password
            <input
              className="field-input"
              id="login-password"
              name="p"
              type="password"
              autoComplete="current-password"
              placeholder="Your password"
              required
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-[var(--color-muted)]">
              <input type="checkbox" name="remember" defaultChecked className="accent-white" />
              Remember me on this device
            </label>
            <a className="text-sm font-semibold underline underline-offset-4" href="mailto:samannway1@gmail.com?subject=Sign-in%20help">Need help?</a>
          </div>

          <FormButton className="btn-primary login-submit" pendingLabel="Signing in…">
            Sign in <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </FormButton>
          <p className="login-help-text">Having trouble signing in? Contact your administrator for help with your account.</p>
        </form>
      </div>
    </section>
  );
}

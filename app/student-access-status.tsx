import { fmtDate } from '@/lib/validate';
import { studentAccessDaysRemaining, studentAccessIsActive } from '@/lib/student-access';
import Link from 'next/link';

export function StudentAccessStatus({ accessUntil, username, name }: { accessUntil: unknown; username: string; name: string }) {
  const active = studentAccessIsActive(accessUntil);
  const daysRemaining = studentAccessDaysRemaining(accessUntil);
  const body = encodeURIComponent(`Username: ${username}\nPlease extend my access by 90 days for Rs 199.`);
  const renewalHref = `mailto:samannway1@gmail.com?subject=Access%20extension&body=${body}`;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = name.trim().split(/\s+/)[0] || name;
  return <div className={`student-access-status${active ? '' : ' is-expired'}`}>
    <span className="student-greeting">{greeting}, {firstName}</span>
    <span>{active ? 'Access through' : 'Access ended'}</span>
    <time dateTime={String(accessUntil ?? '').slice(0, 10)}>{fmtDate(accessUntil)}</time>
    {active && daysRemaining !== null && daysRemaining <= 7 && <a className="student-renewal-link" href={renewalHref}>{daysRemaining === 0 ? 'Renew today' : `Renew · ${daysRemaining}d left`} · ₹199 / 90 days</a>}
  </div>;
}

export function AccessRenewalNotice({ accessUntil, username, completed = 0, total = 0 }: { accessUntil: unknown; username: string; completed?: number; total?: number }) {
  const body = encodeURIComponent(`Username: ${username}\nPlease extend my access by 90 days for Rs 199.`);
  const renewalHref = `mailto:samannway1@gmail.com?subject=Access%20extension&body=${body}`;
  return <section id="access-renewal" className="access-renewal" aria-labelledby="access-renewal-title">
    <p className="eyebrow">CONTINUE YOUR LEARNING</p>
    <h2 id="access-renewal-title">Your 45-day access period has ended</h2>
    <p>Your access ended on {fmtDate(accessUntil)}. Request another 90 days of sessions and resources for ₹199.</p>
    {total > 0 && <p>{`You completed ${completed} of ${total} sessions before your access ended.`}</p>}
    <a className="btn-primary" href={renewalHref}>Request 90-day extension · ₹199</a>
  </section>;
}

export function AccessRestrictedPage({ accessUntil, username, completed = 0, total = 0 }: { accessUntil: unknown; username: string; completed?: number; total?: number }) {
  return <div className="access-restricted-page">
    <AccessRenewalNotice accessUntil={accessUntil} username={username} completed={completed} total={total} />
    <Link className="back-link" href="/sessions">Return to tracks</Link>
  </div>;
}

import Link from 'next/link';
import { ArrowRight, BookOpen, LockKeyhole, Mic } from 'lucide-react';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from './session-list-view';
import { isoDate } from '@/lib/validate';
import { todayInPortalTimezone, studentAccessIsActive } from '@/lib/student-access';
import { AccessRenewalNotice } from '../student-access-status';
import { BASIC_TRACK_TOTAL, ADVANCE_TRACK_TOTAL } from '@/lib/tracks';
import { AdvanceTrackPreview } from './advance-track-preview';

export const dynamic = 'force-dynamic';

export default async function SessionsPage() {
  const user = await need();

  if (user.role === 'student') {
    const accessActive = studentAccessIsActive(user.access_until);
    const advanceProgressRow = (await sql`select progress,promo_active from track_progress where track_key='advance'`)[0];
    const advanceProgress = Math.max(0, Math.min(100, Number(advanceProgressRow?.progress ?? 0)));
    const advancePromoActive = Number(advanceProgressRow?.promo_active ?? 1) === 1;
    const previewRow = advancePromoActive && advanceProgress < 100
      ? (await sql`select advance_waitlist,advance_preview_dismissed,advance_preview_price from users where id=${user.id}`)[0]
      : undefined;
    const sessions = await sql`
      select s.id, s.track, s.session_date, c.session_id as completed
      from session_access a
      join sessions s on s.id = a.session_id
      left join session_completions c on c.session_id = a.session_id and c.user_id = a.user_id
      where a.user_id = ${user.id}
      order by s.session_number
    `;
    const basic = sessions.filter(row => row.track === 'basic');
    const completed = basic.filter(row => row.completed != null);
    const today = todayInPortalTimezone();
    const next = basic.filter(row => row.completed == null && isoDate(row.session_date) >= today)
      .sort((a, b) => isoDate(a.session_date).localeCompare(isoDate(b.session_date)))[0];
    const last = completed.sort((a, b) => isoDate(b.session_date).localeCompare(isoDate(a.session_date)))[0];
    const target = next ?? last;
    const corePercent = Math.round(Math.min(completed.length, BASIC_TRACK_TOTAL) / BASIC_TRACK_TOTAL * 100);
    const courseTotal = BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL;
    const courseCompleted = Math.min(courseTotal, sessions.filter(row => row.completed != null).length);
    return (
      <div className="tracks-page">
        <header className="page-header">
          <div>
            <h1 className="page-title">Tracks</h1>
          </div>
        </header>

        {!accessActive && <AccessRenewalNotice accessUntil={user.access_until} username={user.username} />}

        <section className="track-grid" aria-label="Available learning tracks">
          {accessActive ? <Link className="track-card track-card-available core-track-card" href={target ? `/sessions/basic#session-${target.id}` : "/sessions/basic"}>
            <span className="track-design-top"><span className="track-icon"><BookOpen size={20} strokeWidth={1.8} aria-hidden="true" /></span><span className="track-status">{corePercent === 100 ? 'Complete' : corePercent > 0 ? 'In progress' : 'Not started'}</span></span>
            <span className="track-design-body">
              <span className="track-kicker">YOUR CURRENT TRACK</span>
              <span className="track-title">Core track</span>
              <span className="track-description">Foundations of modern AI, including LLMs, prompt engineering and retrieval-augmented generation.</span>
            </span>
              <span className="core-progress-row">
                <span className="core-progress" role="progressbar" aria-label="Core track completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={corePercent} style={{ background: `conic-gradient(#f4f4f5 ${corePercent}%, #292929 0)` }}><span>{corePercent}%</span></span>
                <span className="core-progress-details">
                  <span>{Math.min(completed.length, BASIC_TRACK_TOTAL)} of {BASIC_TRACK_TOTAL} sessions complete</span>
                  <span className="track-dots" aria-hidden="true">{Array.from({ length: BASIC_TRACK_TOTAL }, (_, index) => <span key={index} className={index < completed.length ? 'is-complete' : ''} />)}</span>
                </span>
                <span className="core-action">{next ? 'Continue' : last ? 'Review session' : 'View sessions'} <ArrowRight size={14} aria-hidden="true" /></span>
              </span>
          </Link> : <article className="track-card track-card-locked" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">ACCESS ENDED</span>
              <span className="track-title">Core track</span>
              <span className="track-description">
                {`You completed ${courseCompleted} of ${courseTotal} course sessions. Renew your access to continue viewing sessions and class materials.`}
              </span>
            </span>
            <span className="coming-soon-badge">Renew to unlock</span>
          </article>}

          {advanceProgress >= 100 ? (accessActive ? <Link className="track-card track-card-available" href="/sessions/advance">
            <span className="track-icon"><BookOpen size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">YOUR NEXT TRACK</span>
              <span className="track-title">Advance track</span>
              <span className="track-description">Your 3-session practical AI systems track. Sessions and materials are ready.</span>
            </span>
            <span className="coming-soon-badge">Open Advance</span>
          </Link> : <article className="track-card track-card-locked" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy"><span className="track-kicker">ACCESS ENDED</span><span className="track-title">Advance track</span><span className="track-description">Renew your student access to open the Advance sessions and materials.</span></span>
            <span className="coming-soon-badge">Renew to unlock</span>
          </article>) : advancePromoActive ? <AdvanceTrackPreview
            userId={user.id}
            progress={advanceProgress}
            total={ADVANCE_TRACK_TOTAL}
            joinedWaitlist={Number(previewRow?.advance_waitlist ?? 0) === 1}
            dismissedPreview={Number(previewRow?.advance_preview_dismissed ?? 0) === 1}
            priceOverride={previewRow?.advance_preview_price == null ? null : Number(previewRow.advance_preview_price)}
          /> : <article className="track-card track-card-locked" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy"><span className="track-kicker">YOUR NEXT TRACK</span><span className="track-title">Advance track</span><span className="track-description">The Advance Track preview is currently unavailable.</span></span>
            <span className="coming-soon-badge">Coming soon</span>
          </article>}
        </section>

        <section className="tracks-whats-new" aria-labelledby="whats-new-title">
          <h2 id="whats-new-title">What's new?</h2>
          <Link className="track-card track-card-available maya-card" href="/interview">
            <span className="track-icon"><Mic size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">PRACTICE YOUR SKILLS</span>
              <span className="track-title">Meet Maya, your AI interviewer</span>
              <span className="track-description">Practice answering interview questions with Maya and build your confidence.</span>
              <span className="text-sm font-semibold">Explore AI Interview</span>
            </span>
            <ArrowRight className="track-arrow" size={19} aria-hidden="true" />
          </Link>
        </section>
      </div>
    );
  }

  const sessions = await sql`select * from sessions order by session_number`;
  return <SessionListView sessions={sessions} audience="admin" />;
}

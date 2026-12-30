import { ProgressNotice } from './progress-notice';
import Link from 'next/link';
import { ArrowRight, BookOpen, LockKeyhole } from 'lucide-react';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from './session-list-view';
import { isoDate } from '@/lib/validate';
import { todayInPortalTimezone, studentAccessIsActive } from '@/lib/student-access';
import { AccessRenewalNotice } from '../student-access-status';
import { BASIC_TRACK_TOTAL, ADVANCE_TRACK_TOTAL } from '@/lib/tracks';
import { AdvanceTrackPreview } from './advance-track-preview';
import { TrackCardContent, TrackRing, TrackSegments, trackCardStyles as cardStyles } from './track-card';
import { MayaOrb } from '../interview/maya-orb';

import { CalBookingButton } from './cal-booking-button';
import styles from './student-cards.module.css';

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
      select s.id, s.track, s.title, s.session_date, c.session_id as completed, p.completed as seen
      from session_access a
      join sessions s on s.id = a.session_id
      left join session_completions c on c.session_id = a.session_id and c.user_id = a.user_id
      left join student_progress_seen p on p.user_id=a.user_id and p.track=s.track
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
    const latest = sessions.filter(row => row.track === 'basic' || (row.track === 'advance' && advanceProgress >= 100))
      .sort((a, b) => isoDate(b.session_date).localeCompare(isoDate(a.session_date)) || Number(b.id) - Number(a.id))[0];
    const pendingTrack = ['basic', 'advance'].find(track => {
      if (track === 'advance' && advanceProgress < 100) return false;
      const done = sessions.filter(row => row.track === track && row.completed != null);
      return done.length > Number(done[0]?.seen ?? 0);
    });
    const corePercent = Math.round(Math.min(completed.length, BASIC_TRACK_TOTAL) / BASIC_TRACK_TOTAL * 100);
    const advanceCompleted = sessions.filter(row => row.track === 'advance' && row.completed != null).length;
    const advancePercent = Math.round(Math.min(advanceCompleted, ADVANCE_TRACK_TOTAL) / ADVANCE_TRACK_TOTAL * 100);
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

        {accessActive && pendingTrack && <ProgressNotice key={pendingTrack} track={pendingTrack} />}
        {accessActive && <section className={styles.nextCard} aria-label={latest ? 'Your latest session' : 'Get started'}>
          <div className={styles.copy}>
            <span className={styles.kicker}>{latest ? 'LATEST SESSION' : 'GET STARTED'}</span>
            <h2>{latest ? latest.title : `Welcome, ${user.name.split(' ')[0]}`}</h2>
            <p>{latest ? 'Revisit your class materials or book your next session.' : 'Your sessions and materials will appear here after each class.'}</p>
            {!latest && <p className={styles.reassurance}>Already booked? You're all set.</p>}
          </div>
          <div className={styles.actions}>
            {latest && <Link className={styles.primary} href={`/sessions/${latest.track}#session-${latest.id}`}>Review latest session <ArrowRight size={16} aria-hidden="true" /></Link>}
            <span className={latest ? styles.secondaryBooking : undefined}><CalBookingButton
              calLink={latest?.track === 'advance' ? 'samannway-sil-ai-learning-session/advance-ai-learning-sessions' : undefined}
              namespace={latest?.track === 'advance' ? 'advance' : undefined}
              label={latest ? 'Book next session' : 'Book your first session'}
            /></span>
          </div>
        </section>}

        <section className={`track-grid ${cardStyles.grid}`} aria-label="Available learning tracks">
          {accessActive ? <Link data-tour="tracks-content" className={`track-card core-track-card ${cardStyles.card}`} href={target ? `/sessions/basic#session-${target.id}` : '/sessions/basic'}>
            <TrackCardContent icon={<BookOpen size={20} strokeWidth={1.8} />} kicker="YOUR CURRENT TRACK" title="Core track"
              description="Foundations of modern AI, including LLMs, prompt engineering and retrieval-augmented generation."
              indicator={<TrackRing percent={corePercent} label="Core track completion" />}
              footer={<><TrackSegments completed={completed.length} total={BASIC_TRACK_TOTAL} /><span className={cardStyles.action}>{next ? 'Continue' : last ? 'Review session' : 'View sessions'} <ArrowRight size={16} aria-hidden="true" /></span></>} />
          </Link> : <article data-tour="tracks-content" className={`track-card ${cardStyles.card}`} aria-disabled="true">
            <TrackCardContent icon={<LockKeyhole size={19} strokeWidth={1.8} />} kicker="ACCESS ENDED" title="Core track"
              description={`You completed ${courseCompleted} of ${courseTotal} course sessions. Renew your access to continue viewing sessions and class materials.`}
              footer={<span className={cardStyles.note}>Renew to unlock</span>} />
          </article>}

          {advanceProgress >= 100 ? (accessActive ? <Link className={`track-card ${cardStyles.card}`} href="/sessions/advance">
            <TrackCardContent icon={<BookOpen size={20} strokeWidth={1.8} />} kicker="YOUR NEXT TRACK" title="Advance track"
              description="Your 3-session practical AI systems track. Sessions and materials are ready."
              indicator={<TrackRing percent={advancePercent} label="Advance track completion" />}
              footer={<><TrackSegments completed={advanceCompleted} total={ADVANCE_TRACK_TOTAL} /><span className={cardStyles.action}>Open Advance <ArrowRight size={16} aria-hidden="true" /></span></>} />
          </Link> : <article className={`track-card ${cardStyles.card}`} aria-disabled="true">
            <TrackCardContent icon={<LockKeyhole size={19} strokeWidth={1.8} />} kicker="ACCESS ENDED" title="Advance track"
              description="Renew your student access to open the Advance sessions and materials." footer={<span className={cardStyles.note}>Renew to unlock</span>} />
          </article>) : advancePromoActive ? <AdvanceTrackPreview
            deferAutoOpen={!latest || Boolean(pendingTrack)}
            userId={user.id}
            progress={advanceProgress}
            total={ADVANCE_TRACK_TOTAL}
            joinedWaitlist={Number(previewRow?.advance_waitlist ?? 0) === 1}
            dismissedPreview={Number(previewRow?.advance_preview_dismissed ?? 0) === 1}
            priceOverride={previewRow?.advance_preview_price == null ? null : Number(previewRow.advance_preview_price)}
          /> : <article className={`track-card locked-next-track ${cardStyles.card}`} aria-disabled="true">
            <TrackCardContent icon={<LockKeyhole size={19} strokeWidth={1.8} />} kicker="YOUR NEXT TRACK" title="Advance track"
              description="The Advance Track preview is currently unavailable." mobileDescription="Unlocks after Core track · Agents, evals, and production AI systems." footer={<span className={cardStyles.note}>Coming soon</span>} />
          </article>}
        </section>

        <section className="tracks-whats-new" aria-labelledby="whats-new-title">
          <h2 id="whats-new-title">What's new?</h2>
          <Link className="track-card track-card-available maya-card" href="/interview">
            <span className="maya-card-orb">
              <MayaOrb state="idle" size="fill" />
            </span>
            <span className="track-copy">
              <span className="track-kicker">PRACTICE YOUR SKILLS</span>
              <span className="track-title">Meet Maya, your AI interviewer</span>
              <span className="track-description">Practice answering interview questions with Maya and build your confidence.</span>
              <span className="maya-link-label text-sm font-semibold">Explore AI Interview</span>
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

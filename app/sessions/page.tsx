import Link from 'next/link';
import { ArrowRight, BookOpen, LockKeyhole } from 'lucide-react';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from './session-list-view';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRenewalNotice } from '../student-access-status';
import { BASIC_TRACK_TOTAL, ADVANCE_TRACK_TOTAL } from '@/lib/tracks';

export const dynamic = 'force-dynamic';

export default async function SessionsPage() {
  const user = await need();

  if (user.role === 'student') {
    const accessActive = studentAccessIsActive(user.access_until);
    const progressRow = (await sql`select progress from track_progress where track_key='advance'`)[0];
    const advanceProgress = Math.max(0, Math.min(100, Number(progressRow?.progress ?? 0)));
    const basicProgressRow = (await sql`
      select sum(case when c.session_id is null then 0 else 1 end) as completed
      from session_access a
      join sessions s on s.id = a.session_id
      left join session_completions c on c.session_id = a.session_id and c.user_id = a.user_id
      where a.user_id = ${user.id} and s.track = 'basic'
    `)[0];
    const basicCompleted = Math.min(BASIC_TRACK_TOTAL, Number(basicProgressRow?.completed ?? 0));
    const basicPercent = BASIC_TRACK_TOTAL > 0 ? Math.round((basicCompleted / BASIC_TRACK_TOTAL) * 100) : 0;
    return (
      <div>
        <header className="page-header">
          <div>
            <h1 className="page-title">Choose your track</h1>
          </div>
        </header>

        {!accessActive && <AccessRenewalNotice accessUntil={user.access_until} username={user.username} />}

        <section className="track-grid" aria-label="Available learning tracks">
          {accessActive ? <Link className="track-card track-card-available" href="/sessions/basic">
            <span className="track-icon"><BookOpen size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">YOUR CURRENT TRACK</span>
              <span className="track-title">Basic track</span>
              <span className="track-description">Your 8-session core track with presentations and class materials.</span>
              <span className="track-progress-label"><span>{`${basicCompleted} of ${BASIC_TRACK_TOTAL} complete`}</span><span className="tabular-nums">{basicPercent}%</span></span>
              <span className="track-progress-track" role="progressbar" aria-label="Basic track session progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={basicPercent} aria-valuetext={`${basicCompleted} of ${BASIC_TRACK_TOTAL} sessions complete`}>
                <span className="track-progress-fill" style={{ width: `${basicPercent}%` }} />
              </span>
            </span>
            <ArrowRight className="track-arrow" size={19} aria-hidden="true" />
          </Link> : <article className="track-card track-card-locked" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">ACCESS ENDED</span>
              <span className="track-title">Basic track</span>
              <span className="track-description">
                {`You completed ${basicCompleted} of ${BASIC_TRACK_TOTAL} sessions. Renew your access to continue viewing sessions and class materials.`}
              </span>
            </span>
            <span className="coming-soon-badge">Renew to unlock</span>
          </article>}

          <article className="track-card track-card-upcoming" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">YOUR NEXT TRACK</span>
              <span className="track-title">Advance track</span>
              <span className="track-description">{`A deeper ${ADVANCE_TRACK_TOTAL}-session track covering AI workflows, Agentic RAG, Multi Agent Research System.`}</span>
              <span className="track-progress-label">In progress <span>{advanceProgress}%</span></span>
              <span className="track-progress-track" role="progressbar" aria-label="Advance track development progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={advanceProgress}>
                <span className="track-progress-fill" style={{ width: `${advanceProgress}%` }} />
              </span>
            </span>
            <span className="coming-soon-badge">Coming soon</span>
          </article>
        </section>
      </div>
    );
  }

  const sessions = await sql`select * from sessions order by session_number`;
  return <SessionListView sessions={sessions} audience="admin" />;
}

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
    const advanceProgressRow = (await sql`select progress from track_progress where track_key='advance'`)[0];
    const advanceProgress = Math.max(0, Math.min(100, Number(advanceProgressRow?.progress ?? 0)));
    const courseProgressRow = (await sql`
      select count(*) as completed
      from session_access a
      join sessions s on s.id = a.session_id
      join session_completions c on c.session_id = a.session_id and c.user_id = a.user_id
      where a.user_id = ${user.id}
    `)[0];
    const courseTotal = BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL;
    const courseCompleted = Math.min(courseTotal, Number(courseProgressRow?.completed ?? 0));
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
            </span>
            <ArrowRight className="track-arrow" size={19} aria-hidden="true" />
          </Link> : <article className="track-card track-card-locked" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">ACCESS ENDED</span>
              <span className="track-title">Basic track</span>
              <span className="track-description">
                {`You completed ${courseCompleted} of ${courseTotal} course sessions. Renew your access to continue viewing sessions and class materials.`}
              </span>
            </span>
            <span className="coming-soon-badge">Renew to unlock</span>
          </article>}

          <details className="advance-preview">
          <summary className="track-card track-card-upcoming">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">YOUR NEXT TRACK</span>
              <span className="track-title">Advance track</span>
              <span className="track-description">
                <span className="track-description-full">{`A deeper ${ADVANCE_TRACK_TOTAL}-session track covering AI workflows, Agentic RAG, Multi Agent Research System.`}</span>
                <span className="track-description-mobile">AI workflows, Agentic RAG, and multi-agent research.</span>
              </span>
              <span className="track-progress-label">In progress <span>{advanceProgress}%</span></span>
              <span className="track-progress-track" role="progressbar" aria-label="Advance track development progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={advanceProgress}>
                <span className="track-progress-fill" style={{ width: `${advanceProgress}%` }} />
              </span>
            </span>
            <span className="coming-soon-badge">Explore preview</span>
          </summary>
          <div className="advance-preview-content">
            <h2>Advance track preview</h2>
            <p className="muted">Planned for the last week of December. Sessions remain locked until launch.</p>
            {[
              { title: 'AI workflows', detail: 'Explore how to connect model calls and tools into a repeatable workflow.' },
              { title: 'Agentic RAG', detail: 'Explore retrieval that adapts to a question and gathers supporting context.' },
              { title: 'Multi-agent research systems', detail: 'Explore how multiple agents can share research tasks and combine findings.' },
            ].map((topic, index) => <details className="preview-topic" key={topic.title}>
              <summary><LockKeyhole size={16} aria-hidden="true" /> Session {index + 1} · {topic.title}</summary>
              <p className="muted">{topic.detail}</p>
            </details>)}
          </div>
          </details>
        </section>
      </div>
    );
  }

  const sessions = await sql`select * from sessions order by session_number`;
  return <SessionListView sessions={sessions} audience="admin" />;
}

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { BASIC_TRACK_TOTAL, ADVANCE_TRACK_TOTAL } from '@/lib/tracks';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../student-access-status';
import { todayInPortalTimezone } from '@/lib/student-access';
import { fmtDate, isoDate } from '@/lib/validate';
import { Award, Check, LockKeyhole } from 'lucide-react';
import styles from './progress.module.css';

export const dynamic = 'force-dynamic';

export default async function ProgressPage() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');

  const rows = await sql`
    select s.id, s.title, s.session_number, s.track, s.session_date,
           case when c.session_id is null then 0 else 1 end as completed
    from session_access a
    join sessions s on s.id=a.session_id
    left join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    where a.user_id=${user.id}
  `;
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.track, (counts.get(row.track) ?? 0) + Number(row.completed));
  }
  const tracks = [
    { label: 'Core track', completed: Math.min(BASIC_TRACK_TOTAL, counts.get('basic') ?? 0), total: BASIC_TRACK_TOTAL },
    { label: 'Advance track', completed: Math.min(ADVANCE_TRACK_TOTAL, counts.get('advance') ?? 0), total: ADVANCE_TRACK_TOTAL },
  ];
  const completed = tracks.reduce((sum, track) => sum + track.completed, 0);
  const total = BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL;
  const today = todayInPortalTimezone();
  const incomplete = rows.filter((row) => !Number(row.completed));
  const due = incomplete.filter((row) => isoDate(row.session_date) <= today).length;
  const next = incomplete.filter((row) => isoDate(row.session_date) > today)
    .sort((a, b) => isoDate(a.session_date).localeCompare(isoDate(b.session_date)))[0];
  const missing = Math.max(0, total - rows.length);
  const hint = due ? `${due} ${due === 1 ? 'session' : 'sessions'} awaiting completion.`
    : next ? `Next session ${fmtDate(next.session_date)}`
      : missing ? `${missing} ${missing === 1 ? 'session' : 'sessions'} still to be scheduled.`
        : completed === total ? 'All sessions complete' : '';

  if (!studentAccessIsActive(user.access_until)) {
    return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} completed={completed} total={total} />;
  }

  const milestones = [
    { label: 'First session', target: 1, value: completed },
    { label: 'Halfway through Core', target: Math.ceil(BASIC_TRACK_TOTAL / 2), value: tracks[0].completed },
    { label: 'Core graduate', target: BASIC_TRACK_TOTAL, value: tracks[0].completed },
    { label: 'Course complete', target: total, value: completed },
  ];
  const nextMilestone = milestones.find((badge) => badge.value < badge.target);

  return <div>
    <header className="page-header">
      <h1 className="page-title">Course progress</h1>
    </header>
    <section className="session-progress" aria-label="Overall course progress">
      <div className={styles.summary}>
        <div className={styles.circle} role="progressbar" aria-label="Overall course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(completed / total * 100)} aria-valuetext={`${completed} of ${total} sessions complete`}>
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <circle className={styles.circleTrack} cx="24" cy="24" r="20" />
            <circle className={styles.circleFill} cx="24" cy="24" r="20" pathLength="100" strokeDasharray={`${completed / total * 100} 100`} />
          </svg>
          <span>{Math.round(completed / total * 100)}%</span>
        </div>
        <div className={styles.summaryDetails}>
          <ProgressBar label="Overall course progress" completed={completed} total={total} />
        </div>
      </div>
      {hint && <p className="session-progress-hint">{hint}</p>}
    </section>
    <section className="learning-section" aria-labelledby="milestones-title">
      <h2 id="milestones-title">Milestone badges</h2>
      {tracks[0].completed === BASIC_TRACK_TOTAL && <p className="graduation-notice">Core track completed! You’ve earned your Core graduate badge.</p>}
      {nextMilestone ? <p className="muted">{`Complete ${nextMilestone.target - nextMilestone.value} more ${nextMilestone.target - nextMilestone.value === 1 ? 'session' : 'sessions'} to reach ${nextMilestone.label}.`}</p>
        : <p className="muted">All milestones earned. Congratulations!</p>}
      <div className="milestone-grid">
        {milestones.map((badge) => {
          const earned = badge.value >= badge.target;
          return <article className={`milestone-badge${earned ? ' is-earned' : ''}`} key={badge.label}>
            {earned ? <Award size={22} aria-hidden="true" /> : <LockKeyhole size={22} aria-hidden="true" />}
            <h3>{badge.label}</h3>
            <span>{earned ? 'Earned' : `${badge.value} / ${badge.target} sessions`}</span>
          </article>;
        })}
      </div>
    </section>
    <section className="learning-section" aria-labelledby="checklist-title">
      <h2 id="checklist-title">Topic checklist</h2>
      {tracks.map((track, index) => {
        const topics = rows.filter((row) => row.track === (index === 0 ? 'basic' : 'advance'))
          .sort((a, b) => Number(a.session_number) - Number(b.session_number));
        return <div className="topic-group" key={track.label}>
          <h3>{track.label}</h3>
          {topics.length ? <ul className="topic-checklist">{topics.map((topic) => <li key={topic.id}>
            <span className={`topic-status${Number(topic.completed) ? ' is-complete' : ''}`}>
              {Number(topic.completed) ? <Check size={15} aria-hidden="true" /> : <span className="topic-circle" aria-hidden="true" />}
            </span>
            <span>{topic.title}</span>
            <span className="muted topic-state">{Number(topic.completed) ? 'Completed' : isoDate(topic.session_date) > today ? 'Scheduled' : 'Awaiting completion'}</span>
          </li>)}</ul> : <p className="muted">No sessions assigned yet.</p>}
        </div>;
      })}
    </section>
    <section className="progress-track-list" aria-label="Progress by track">
      {tracks.map((track) => <article className="session-progress" key={track.label}>
        <h2 className="progress-track-title">{track.label}</h2>
        <ProgressBar label={track.label} completed={track.completed} total={track.total} />
      </article>)}
    </section>
    <Link className="back-link" href="/sessions">Return to tracks</Link>
  </div>;
}

function ProgressBar({ label, completed, total }: { label: string; completed: number; total: number }) {
  const percent = Math.round(completed / total * 100);
  return <>
    <div className="session-progress-head">
      <span>{`${completed} of ${total} sessions complete`}</span>
      <span className="tabular-nums">{percent}%</span>
    </div>
    <div className="session-progress-track" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      aria-valuetext={`${completed} of ${total} sessions complete`}>
      <span className="session-progress-fill" style={{ width: `${percent}%` }} />
    </div>
  </>;
}

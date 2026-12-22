import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, LockKeyhole, ShieldAlert } from 'lucide-react';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';
import { fmtDate } from '@/lib/validate';
import {
  INTERVIEW_LEVELS,
  WEEKLY_ATTEMPT_WINDOW_MS,
  getInterviewTiming,
  interviewLevelLabel,
  normalizeInterviewLevel,
} from '@/lib/interview';
import { AccessRenewalNotice } from '../student-access-status';
import { InterviewClient, type InterviewAttemptSummary } from './interview-client';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: "AI Interview · Sam's Classroom",
};

function formatAttemptWhen(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Unknown time';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export default async function InterviewPage() {
  const user = await me();
  if (!user) redirect('/login');
  if (user.role !== 'student') redirect('/admin/students');

  const enabled = Number(user.ai_interview_enabled ?? 0) === 1;
  const accessActive = studentAccessIsActive(user.access_until);

  if (!enabled) {
    return (
      <div className="interview-shell">
        <section className="interview-panel interview-locked" aria-labelledby="interview-locked-title">
          <span className="interview-locked-icon" aria-hidden="true">
            <LockKeyhole size={23} strokeWidth={1.8} />
          </span>
          <div className="interview-locked-copy">
            <span className="interview-cap-pill">Locked</span>
            <h2 id="interview-locked-title">AI Interview is locked for your account</h2>
            <p>
              An admin needs to activate AI Interview for your account before you can start a live voice mock
              interview. Once it is activated, you will be able to choose a level, start an interview and see
              your weekly attempts here.
            </p>
            {!accessActive && (
              <p className="interview-note">
                Your portal access has also expired. Renew your access so student features are ready when AI
                Interview is activated.
              </p>
            )}
            <div className="interview-actions">
              <Link className="btn-primary" href="/sessions">
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back to Tracks</span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (!accessActive) {
    return (
      <div className="interview-shell">
        <section className="interview-panel interview-locked" aria-labelledby="interview-expired-title">
          <span className="interview-locked-icon" aria-hidden="true">
            <ShieldAlert size={23} strokeWidth={1.8} />
          </span>
          <div className="interview-locked-copy">
            <h2 id="interview-expired-title">Your student access has expired</h2>
            <p>
              Your portal access expired on {fmtDate(user.access_until)}, so AI Interview is unavailable right
              now. AI Interview needs an active student access period before you can start an attempt.
            </p>
            <div className="interview-actions">
              <Link className="btn-primary" href="/sessions">
                <ArrowLeft size={16} aria-hidden="true" />
                <span>Back to Tracks</span>
              </Link>
            </div>
          </div>
        </section>
        <AccessRenewalNotice accessUntil={user.access_until} username={user.username} />
      </div>
    );
  }

  const timing = getInterviewTiming(process.env);
  const since = Date.now() - WEEKLY_ATTEMPT_WINDOW_MS;

  // Countable attempts: ended attempts in the last 7 days, excluding network errors.
  const usedRows = await sql`
    select count(*) as used
    from interview_attempts
    where student_id=${user.id}
      and started_at >= ${since}
      and ended_at is not null
      and (end_reason is null or end_reason <> 'error')
  `;
  const used = Math.max(0, Number(usedRows[0]?.used ?? 0));
  const weeklyUsedRows = await sql`
    select count(*) as used
    from interview_attempts
    where student_id=${user.id}
      and started_at >= ${since}
      and ended_at is not null
      and (end_reason is null or end_reason <> 'error')
      and coalesce(bonus_credit_used,0) <> 1
  `;
  const weeklyUsed = Math.max(0, Number(weeklyUsedRows[0]?.used ?? 0));
  const remaining = Math.max(0, timing.weeklyAttemptCap - weeklyUsed);
  const bonusRows = await sql`
    select coalesce(u.interview_attempt_bonus_granted,0) as granted,
      (select count(*) from interview_attempts a
        where a.student_id=u.id and a.bonus_credit_used=1
          and (a.ended_at is null or a.end_reason is null or a.end_reason <> 'error')) as spent
    from users u
    where u.id=${user.id} and u.role='student'
  `;
  const bonusAvailable = Math.max(0,
    Number(bonusRows[0]?.granted ?? 0) - Number(bonusRows[0]?.spent ?? 0),
  );

  const recentRows = await sql`
    select id, level, started_at, ended_at, end_reason, duration_seconds, est_cost_usd
    from interview_attempts
    where student_id=${user.id}
      and ended_at is not null
    order by started_at desc
    limit 5
  `;
  const recentAttempts: InterviewAttemptSummary[] = recentRows.map((row) => {
    const endReason = row.end_reason == null ? '' : String(row.end_reason);
    return {
      id: Number(row.id),
      levelLabel: interviewLevelLabel(row.level),
      whenLabel: formatAttemptWhen(Number(row.started_at ?? 0)),
      durationSeconds: Math.max(0, Number(row.duration_seconds ?? 0)),
      endReason,
      counted: endReason !== 'error',
      costUsd: Math.max(0, Number(row.est_cost_usd ?? 0)),
    };
  });

  return (
    <InterviewClient
      initialLevel={normalizeInterviewLevel(user.interview_level)}
      levels={INTERVIEW_LEVELS.map(({ key, label, summary, description }) => ({
        key,
        label,
        summary,
        description,
      }))}
      maxSeconds={timing.maxSeconds}
      wrapupSeconds={timing.wrapupSeconds}
      weeklyCap={timing.weeklyAttemptCap}
      used={used}
      remaining={remaining}
      bonusAvailable={bonusAvailable}
      recentAttempts={recentAttempts}
    />
  );
}

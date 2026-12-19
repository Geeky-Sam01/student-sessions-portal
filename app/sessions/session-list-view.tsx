import { ArrowUpRight, BookOpen, Calendar, FileText, Video } from 'lucide-react';
import { fmtDate, isoDate } from '@/lib/validate';
import { todayInPortalTimezone } from '@/lib/student-access';
import { trackLabel } from '@/lib/tracks';
import { SessionGrid } from './session-grid';
import { CalBookingButton } from './cal-booking-button';

type Audience = 'admin' | 'student';

export function SessionListView({
  sessions,
  audience,
  courseCompleted,
  courseTotal,
  trackCompleted,
  trackTotal,
}: {
  sessions: any[];
  audience: Audience;
  courseCompleted?: number;
  courseTotal?: number;
  trackCompleted?: number;
  trackTotal?: number;
}) {
  const isStudent = audience === 'student';
  const today = isStudent ? todayInPortalTimezone() : '';
  const isComplete = (session: any) => Boolean(Number(session.completed));
  const orderedSessions = isStudent
    ? [...sessions].sort((a, b) => {
        const aDate = isoDate(a.session_date);
        const bDate = isoDate(b.session_date);
        const aUpcoming = aDate >= today;
        const bUpcoming = bDate >= today;
        if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
        return aUpcoming ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      })
    : sessions;
  const nextSessionId = isStudent
    ? orderedSessions.find((session) => !isComplete(session) && isoDate(session.session_date) >= today)?.id
    : undefined;

  return (
    <div>
      <header className="page-header session-page-header">
        <div>
          <h1 className={`page-title${isStudent ? ' student-track-title' : ''}`}>{isStudent ? 'Basic track' : 'Sessions'}</h1>
          {!isStudent && <p className="page-subtitle">Browse the class schedule and shared resources.</p>}
        </div>
        {isStudent && <CalBookingButton />}
      </header>

      {isStudent && courseCompleted !== undefined && courseTotal !== undefined && (
        <section className="session-progress" aria-label="Overall course progress">
          <ProgressBar
            label="Overall course progress"
            completed={courseCompleted}
            total={courseTotal}
            text={`${courseCompleted} of ${courseTotal} course sessions complete`}
          />
        </section>
      )}

      {isStudent && trackCompleted !== undefined && trackTotal !== undefined && (
        <section className="session-progress" aria-label="Basic track progress">
          <ProgressBar
            label="Basic track progress"
            completed={trackCompleted}
            total={trackTotal}
            text={`${trackCompleted} of ${trackTotal} sessions complete`}
          />
        </section>
      )}

      {sessions.length === 0 ? (
        <div className="session-empty">
          <BookOpen className="session-empty-icon" strokeWidth={1.5} aria-hidden="true" />
          <h2>No sessions yet</h2>
          <p>{isStudent ? 'Sessions will appear here once your instructor shares them with you.' : 'Create a session to start sharing it with students.'}</p>
        </div>
      ) : (
        <SessionGrid>
          {orderedSessions.map((session) => {
            const links: { label: string; url: string; icon: typeof FileText }[] = [];
            if (session.presentation_url) links.push({ label: 'Presentation', url: session.presentation_url, icon: Video });
            if (session.material_url) links.push({ label: isStudent ? 'Materials' : 'Material', url: session.material_url, icon: FileText });
            const sessionDate = isoDate(session.session_date);
            const completedSession = isComplete(session);
            const linkList = (
              <div className={`session-links${isStudent ? ' student-session-links' : ''}`}>
                {links.map((link) => (
                  <a key={link.label} className="resource-link" href={link.url} target="_blank" rel="noreferrer" aria-label={isStudent ? `${link.label}; opens in a new tab` : undefined}>
                    <link.icon size={14} strokeWidth={1.8} aria-hidden="true" />
                    {link.label}
                    {isStudent && <ArrowUpRight className="resource-link-external" size={14} strokeWidth={1.8} aria-hidden="true" />}
                  </a>
                ))}
              </div>
            );
            return (
              <article key={session.id} className={`card session-card${isStudent ? ' student-session-card' : ''}${session.id === nextSessionId ? ' session-card-next' : ''}`}>
                <div>
                  {isStudent ? (
                    <div className="student-session-meta">
                      {session.id === nextSessionId && <span className="session-status session-status-next">Next up</span>}
                      {completedSession ? (
                        <span className="session-status session-status-completed">Completed</span>
                      ) : session.id !== nextSessionId && sessionDate < today ? (
                        <span className="session-status">Past session</span>
                      ) : null}
                      <time className="session-date" dateTime={sessionDate}>{fmtDate(session.session_date)}</time>
                    </div>
                  ) : <p className="session-number">Session {session.session_number} · {trackLabel(session.track)}</p>}
                  <h2 className="session-title wrap-anywhere">{session.title}</h2>
                  {session.description && <p className="session-description">{session.description}</p>}
                  {!isStudent && (
                    <p className="session-date">
                      <Calendar size={13} strokeWidth={1.8} className="inline -mt-px mr-1" aria-hidden="true" />
                      <time dateTime={sessionDate}>{fmtDate(session.session_date)}</time>
                    </p>
                  )}
                </div>
                {isStudent ? (
                  <div className="student-session-footer">
                    <div className="session-completion">
                      {!completedSession && (
                        <span className="completion-locked">{`Available from ${fmtDate(session.session_date)}`}</span>
                      )}
                    </div>
                    {links.length > 0 ? linkList : <p className="session-no-resources">Materials haven’t been added yet.</p>}
                  </div>
                ) : links.length > 0 ? linkList : null}
              </article>
            );
          })}
        </SessionGrid>
      )}
    </div>
  );
}

function ProgressBar({
  label,
  completed,
  total,
  text,
}: {
  label: string;
  completed: number;
  total: number;
  text: string;
}) {
  const percent = total > 0 ? Math.round(completed / total * 100) : 0;
  return (
    <>
      <div className="session-progress-head">
        <span>{text}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div
        className="session-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
      >
        <span className="session-progress-fill" style={{ width: `${percent}%` }} />
      </div>
    </>
  );
}


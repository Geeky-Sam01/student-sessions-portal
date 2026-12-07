import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, BookOpen, Calendar, FileText, Video } from 'lucide-react';
import { fmtDate, isoDate } from '@/lib/validate';
import { SessionGrid } from './session-grid';

type Audience = 'admin' | 'student';

export function SessionListView({
  sessions,
  audience,
  bookingUrl,
}: {
  sessions: any[];
  audience: Audience;
  bookingUrl?: string;
}) {
  const isStudent = audience === 'student';
  const today = new Date().toISOString().slice(0, 10);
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
    ? orderedSessions.find((session) => isoDate(session.session_date) >= today)?.id
    : undefined;

  return (
    <div>
      <header className="page-header session-page-header">
        <div>
          {isStudent && <Link href="/sessions" className="back-link"><ArrowLeft size={15} aria-hidden="true" /> All tracks</Link>}
          <h1 className="page-title">{isStudent ? 'Basic track' : 'Sessions'}</h1>
          <p className="page-subtitle">
            {isStudent ? 'Your sessions and the materials shared for each one.' : 'Browse the class schedule and shared resources.'}
          </p>
        </div>
        {isStudent && (
          bookingUrl ? (
            <a className="book-next-button" href={bookingUrl} target="_blank" rel="noreferrer">
              <span>Book next session</span> <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          ) : (
            <span className="book-next-button book-next-disabled" aria-disabled="true" title="Your instructor has not added a booking link yet.">
              Book next session
            </span>
          )
        )}
      </header>

      {sessions.length === 0 ? (
        <div className="session-empty">
          <BookOpen className="session-empty-icon" strokeWidth={1.5} aria-hidden="true" />
          <h2>No sessions yet</h2>
          <p>{isStudent ? 'Sessions will appear here once your instructor shares them with you.' : 'Create a session to start sharing it with students.'}</p>
        </div>
      ) : (
        <SessionGrid>
          {orderedSessions.map((session) => {
            const links: { label: string; url: string; icon: typeof FileText; accent?: boolean }[] = [];
            if (session.presentation_url) links.push({ label: 'Presentation', url: session.presentation_url, icon: Video });
            if (session.material_url) links.push({ label: isStudent ? 'Materials' : 'Material', url: session.material_url, icon: FileText });
            if (!isStudent && session.booking_url) links.push({ label: 'Book appointment', url: session.booking_url, icon: Calendar, accent: true });

            return (
              <article key={session.id} className={`card session-card${isStudent ? ' student-session-card' : ''}${session.id === nextSessionId ? ' session-card-next' : ''}`}>
                <div>
                  {isStudent ? (
                    <div className="student-session-meta">
                      {session.id === nextSessionId && <span className="session-status session-status-next">Next up</span>}
                      {session.id !== nextSessionId && isoDate(session.session_date) < today && <span className="session-status">Past session</span>}
                      <time className="session-date" dateTime={isoDate(session.session_date)}>{fmtDate(session.session_date)}</time>
                    </div>
                  ) : <p className="session-number">Session {session.session_number}</p>}
                  <h2 className="session-title wrap-anywhere">{session.title}</h2>
                  {session.description && <p className="session-description">{session.description}</p>}
                  {!isStudent && (
                    <p className="session-date">
                      <Calendar size={13} strokeWidth={1.8} className="inline -mt-px mr-1" aria-hidden="true" />
                      <time dateTime={isoDate(session.session_date)}>{fmtDate(session.session_date)}</time>
                    </p>
                  )}
                </div>
                {links.length > 0 && (
                  <div className={`session-links${isStudent ? ' student-session-links' : ''}`}>
                    {links.map((link) => (
                      <a key={link.label} className={`resource-link${link.accent ? ' resource-link-accent' : ''}`} href={link.url} target="_blank" rel="noreferrer" aria-label={isStudent ? `${link.label}; opens in a new tab` : undefined}>
                        <link.icon size={14} strokeWidth={1.8} aria-hidden="true" />
                        {link.label}
                        {isStudent && <ArrowUpRight className="resource-link-external" size={14} strokeWidth={1.8} aria-hidden="true" />}
                      </a>
                    ))}
                  </div>
                )}
                {isStudent && links.length === 0 && <p className="session-no-resources">Materials haven’t been added yet.</p>}
              </article>
            );
          })}
        </SessionGrid>
      )}
    </div>
  );
}

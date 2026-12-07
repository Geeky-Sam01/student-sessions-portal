import Link from 'next/link';
import { ArrowRight, BookOpen, LockKeyhole } from 'lucide-react';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from './session-list-view';

export const dynamic = 'force-dynamic';

export default async function SessionsPage() {
  const user = await need();

  if (user.role === 'student') {
    return (
      <div>
        <header className="page-header">
          <div>
            <p className="eyebrow">SAM'S CLASSROOM</p>
            <h1 className="page-title">Choose your track</h1>
            <p className="page-subtitle">Pick up where you are and explore your learning materials.</p>
          </div>
        </header>

        <section className="track-grid" aria-label="Available learning tracks">
          <Link className="track-card track-card-available" href="/sessions/basic">
            <span className="track-icon"><BookOpen size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">YOUR CURRENT TRACK</span>
              <span className="track-title">Basic track</span>
              <span className="track-description">View your sessions, presentations, and class materials.</span>
            </span>
            <ArrowRight className="track-arrow" size={19} aria-hidden="true" />
          </Link>

          <article className="track-card track-card-upcoming" aria-disabled="true">
            <span className="track-icon"><LockKeyhole size={19} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="track-copy">
              <span className="track-kicker">MORE TO COME</span>
              <span className="track-title">Advance track</span>
              <span className="track-description">A deeper learning path will be available here soon.</span>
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

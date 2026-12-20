import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '@/app/student-access-status';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL } from '@/lib/tracks';
import { SessionListView } from '../session-list-view';

export const dynamic = 'force-dynamic';

export default async function AdvanceTrackPage() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');

  const progressRow = (await sql`select progress from track_progress where track_key='advance'`)[0];
  if (Number(progressRow?.progress ?? 0) < 100) redirect('/sessions');

  const rows = await sql`
    select s.id,s.session_number,s.title,s.description,s.session_date,s.presentation_url,s.material_url,
           case when c.session_id is null then 0 else 1 end as completed
    from sessions s
    join session_access a on a.session_id=s.id and a.user_id=${user.id}
    left join session_completions c on c.session_id=s.id and c.user_id=${user.id}
    where s.track='advance'
    order by s.session_number
  `;
  const sessions = rows.map((row) => ({ ...row, completed: Boolean(Number(row.completed)) }));
  const courseProgressRow = (await sql`
    select count(*) as completed
    from session_access a
    join sessions s on s.id=a.session_id
    join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    where a.user_id=${user.id}
  `)[0];
  const courseCompleted = Math.min(BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL, Number(courseProgressRow?.completed ?? 0));
  const courseTotal = BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL;

  if (!studentAccessIsActive(user.access_until)) {
    return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} completed={courseCompleted} total={courseTotal} />;
  }
  return <SessionListView
    sessions={sessions}
    audience="student"
    courseCompleted={courseCompleted}
    courseTotal={courseTotal}
    studentTrackLabel="Advance track"
    bookingLink="samannway-sil-ai-learning-session/advance-ai-learning-sessions"
  />;
}

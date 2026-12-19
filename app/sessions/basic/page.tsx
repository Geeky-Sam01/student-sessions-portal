import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from '../session-list-view';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../../student-access-status';
import { BASIC_TRACK_TOTAL, ADVANCE_TRACK_TOTAL } from '@/lib/tracks';

export const dynamic = 'force-dynamic';

export default async function BasicTrackPage() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');

  const rows = await sql`
    select s.id,s.session_number,s.title,s.description,s.session_date,s.presentation_url,s.material_url,
           case when c.session_id is null then 0 else 1 end as completed
    from sessions s
    join session_access a on a.session_id=s.id
    left join session_completions c on c.session_id=s.id and c.user_id=${user.id}
    where a.user_id=${user.id} and s.track='basic'
    order by s.session_number
  `;
  const sessions = rows.map((row) => ({ ...row, completed: Boolean(Number(row.completed)) }));
  const progressRow = (await sql`
    select count(*) as completed
    from session_access a
    join sessions s on s.id=a.session_id
    join session_completions c on c.session_id=a.session_id and c.user_id=a.user_id
    where a.user_id=${user.id}
  `)[0];
  const completed = Math.min(BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL, Number(progressRow?.completed ?? 0));
  const courseTotal = BASIC_TRACK_TOTAL + ADVANCE_TRACK_TOTAL;

  if (!studentAccessIsActive(user.access_until)) {
    return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} completed={completed} total={courseTotal} />;
  }
  const basicCompleted = Math.min(BASIC_TRACK_TOTAL, sessions.filter((session) => session.completed).length);
  return (
    <SessionListView
      sessions={sessions}
      audience="student"
      courseCompleted={completed}
      courseTotal={courseTotal}
      trackCompleted={basicCompleted}
      trackTotal={BASIC_TRACK_TOTAL}
    />
  );
}

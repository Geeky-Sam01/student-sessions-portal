import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from '../session-list-view';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../../student-access-status';

export const dynamic = 'force-dynamic';

export default async function BasicTrackPage() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');
  if (!studentAccessIsActive(user.access_until)) return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} />;

  const sessions = await sql`
    select s.id,s.session_number,s.title,s.description,s.session_date,s.presentation_url,s.material_url
    from sessions s
    join session_access a on a.session_id=s.id
    where a.user_id=${user.id}
    order by s.session_number
  `;
  return <SessionListView sessions={sessions} audience="student" />;
}

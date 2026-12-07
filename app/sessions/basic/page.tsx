import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { SessionListView } from '../session-list-view';

export const dynamic = 'force-dynamic';

export default async function BasicTrackPage() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');

  const sessions = await sql`
    select s.id,s.session_number,s.title,s.description,s.session_date,s.presentation_url,s.material_url
    from sessions s
    join session_access a on a.session_id=s.id
    where a.user_id=${user.id}
    order by s.session_number
  `;
  const booking = await sql`select booking_url from sessions where booking_url is not null and booking_url <> '' order by session_number limit 1`;

  return <SessionListView sessions={sessions} audience="student" bookingUrl={booking[0]?.booking_url} />;
}

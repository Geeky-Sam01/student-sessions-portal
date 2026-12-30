'use server';

import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { isTrackKey, trackLabel, trackTotal } from '@/lib/tracks';
import { studentAccessIsActive } from '@/lib/student-access';

export async function claimProgress(track: string) {
  const user = await need();
  if (user.role !== 'student' || !isTrackKey(track) || !studentAccessIsActive(user.access_until)) return;
  const [row] = await sql`
    select count(*) as total, coalesce(max(p.completed), 0) as seen
    from session_access a
    join sessions s on a.session_id=s.id
    join session_completions c on c.session_id=s.id and c.user_id=a.user_id
    left join student_progress_seen p on p.user_id=a.user_id and p.track=s.track
    where a.user_id=${user.id} and s.track=${track}
      and (s.track='basic' or exists (select 1 from track_progress where track_key='advance' and progress>=100))
  `;
  const total = trackTotal(track);
  const completed = Math.min(total, Number(row.total));
  const seen = Number(row.seen);
  if (completed <= seen) return;
  // A simultaneous visit in another tab or on another device can win this claim.
  const claimed = await sql`
    insert into student_progress_seen(user_id,track,completed) values(${user.id},${track},${completed})
    on conflict(user_id,track) do update set completed=excluded.completed
    where student_progress_seen.completed=${seen} and student_progress_seen.completed<excluded.completed
    returning completed
  `;
  if (!claimed.length) return;
  const name = trackLabel(track);
  const title = completed === total ? `${name} track complete!`
    : track === 'basic' && seen < total / 2 && completed >= total / 2 ? 'Halfway through Core!'
    : seen === 0 ? `First ${name} session complete!` : '';
  return { title, message: `${completed} of ${total} ${name} sessions complete.` };
}

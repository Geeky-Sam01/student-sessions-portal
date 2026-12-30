export const progressTable = `create table if not exists student_progress_seen (
  user_id integer not null references users(id) on delete cascade,
  track text not null, completed integer not null, primary key(user_id, track)
)`;
// Establish a baseline once so students do not replay past milestones.
export const baseline = `insert into student_progress_seen(user_id, track, completed)
  select a.user_id, s.track, count(*) from session_access a
  join sessions s on s.id=a.session_id
  join session_completions c on c.user_id=a.user_id and c.session_id=a.session_id
  group by a.user_id, s.track on conflict(user_id, track) do nothing`;

export const notificationSchema = [
  `create table if not exists notifications (
    slot integer primary key check (slot = 1), version text unique not null,
    message text not null, link text
  )`,
  `create table if not exists notification_dismissals (
    student_id integer primary key references users(id) on delete cascade,
    version text not null
  )`,
];

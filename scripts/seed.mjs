import { progressTable, baseline } from './progress-schema.mjs';
import { notificationSchema } from './notification-schema.mjs';
import { addStudentProfilePostgres, addStudentProfileSqlite } from './student-profile-schema.mjs';
import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local.');

const username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!password || ['change-me', 'password', 'admin'].includes(password.toLowerCase())) throw new Error('Set a strong ADMIN_PASSWORD in .env.local.');

const hash = await bcrypt.hash(password, 10);
const isPostgres = /^postgres(ql)?:\/\//i.test(url);
const portalDateParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
const today = `${portalDateParts.find((part) => part.type === 'year')?.value}-${portalDateParts.find((part) => part.type === 'month')?.value}-${portalDateParts.find((part) => part.type === 'day')?.value}`;
const expiryDate = new Date(`${today}T00:00:00.000Z`);
expiryDate.setUTCDate(expiryDate.getUTCDate() + 45);
const defaultAccessUntil = expiryDate.toISOString().slice(0, 10);

if (isPostgres) {
  const sql = neon(url);
  await sql.query(
    `create table if not exists users(id serial primary key, username text unique not null, name text not null, password_hash text not null, role text not null default 'student', email text unique, token_version int not null default 0, onboarded_at text, access_until text, advance_waitlist integer not null default 0, advance_preview_dismissed integer not null default 0, advance_preview_price integer, ai_interview_enabled integer not null default 0, interview_level text not null default 'early_career', interview_attempt_reset_at bigint, interview_attempt_bonus_granted integer not null default 0)`,
  );
  await addStudentProfilePostgres(sql);
  for (const statement of notificationSchema) await sql.query(statement);
  try { await sql.query(`alter table users add column email text unique`); } catch { /* already exists */ }
  try { await sql.query(`alter table users add column token_version int not null default 0`); } catch { /* already exists */ }
  await sql.query(`create table if not exists password_setup_tokens(token_hash text primary key, user_id int not null references users(id) on delete cascade, expires_at bigint not null, used_at bigint, revoked_at bigint, token_ciphertext text)`);
  try { await sql.query(`alter table password_setup_tokens add column revoked_at bigint`); } catch { /* already exists */ }
  try { await sql.query(`alter table password_setup_tokens add column token_ciphertext text`); } catch { /* already exists */ }
  try { await sql.query(`alter table users add column onboarded_at text`); } catch { /* already exists */ }
  try { await sql.query(`alter table users add column access_until text`); } catch { /* already exists */ }
  await sql.query(`alter table users add column if not exists last_login_at bigint`);
  try { await sql.query(`alter table users add column advance_waitlist integer not null default 0`); } catch { /* already exists */ }
  await sql.query(`alter table users add column if not exists advance_preview_dismissed integer not null default 0, add column if not exists advance_preview_price integer`);
  try { await sql.query(`alter table users add column ai_interview_enabled integer not null default 0`); } catch { /* already exists */ }
  try { await sql.query(`alter table users add column interview_level text not null default 'early_career'`); } catch { /* already exists */ }
  await sql.query(`alter table users add column if not exists interview_attempt_reset_at bigint`);
  await sql.query(`alter table users add column if not exists interview_attempt_bonus_granted integer not null default 0`);
  await sql.query(`update users set onboarded_at=$1 where role='student' and onboarded_at is null and not exists (select 1 from password_setup_tokens t where t.user_id=users.id and t.used_at is null)`, [today]);
  await sql.query(`update users set access_until=$1 where role='student' and access_until is null and not exists (select 1 from password_setup_tokens t where t.user_id=users.id and t.used_at is null)`, [defaultAccessUntil]);
  await sql.query(
    `create table if not exists sessions(id serial primary key, session_number int unique not null, track text not null default 'basic', title text not null, description text, session_date date not null, presentation_url text, material_url text)`,
  );
  try { await sql.query(`alter table sessions add column description text`); } catch { /* already exists */ }
  try { await sql.query(`alter table sessions add column track text not null default 'basic'`); } catch { /* already exists */ }
  await sql.query(`create index if not exists sessions_track_idx on sessions(track)`);
  await sql.query(`create table if not exists resources(id serial primary key, title text not null, category text, description text, url text, blob_path text, file_type text, sort_order integer not null default 0, created_at bigint)`);
  await sql.query(`alter table resources add column if not exists created_at bigint`);
  await sql.query(`create table if not exists track_progress(track_key text primary key, progress integer not null default 0, promo_active integer not null default 1)`);
  try { await sql.query(`alter table track_progress add column promo_active integer not null default 1`); } catch { /* already exists */ }
  await sql.query(`insert into track_progress(track_key,progress) values ('advance',0) on conflict (track_key) do nothing`);
  try { await sql.query(`alter table resources add column blob_path text`); } catch { /* already exists */ }
  try { await sql.query(`alter table resources add column file_type text`); } catch { /* already exists */ }
  try { await sql.query(`alter table resources add column sort_order integer not null default 0`); } catch { /* already exists */ }
  await sql.query(`update resources set sort_order=id where sort_order=0`);
  await sql.query(
    `create table if not exists session_access(session_id int references sessions(id) on delete cascade, user_id int references users(id) on delete cascade, primary key(session_id,user_id))`,
  );
  await sql.query(
    `create table if not exists session_completions(user_id int not null references users(id) on delete cascade, session_id int not null references sessions(id) on delete cascade, completed_at bigint not null, primary key(user_id,session_id))`,
  );
  await sql.query(`create index if not exists session_completions_session_idx on session_completions(session_id)`);
  await sql.query(progressTable);
  await sql.query(baseline);
  // Student pages filter session_access by user_id; the (session_id,user_id) PK cannot serve that.
  await sql.query(`create index if not exists session_access_user_idx on session_access(user_id, session_id)`);
  await sql.query(
    `create table if not exists login_rate_limits(bucket_key text primary key, window_started_at bigint not null, attempts int not null, blocked_until bigint not null, updated_at bigint not null)`,
  );
  await sql.query(`create index if not exists login_rate_limits_updated_at_idx on login_rate_limits(updated_at)`);
  await sql.query(`create table if not exists interview_attempts(id serial primary key, student_id int not null references users(id) on delete cascade, level text not null default 'early_career', room_name text unique not null, started_at bigint not null, ended_at bigint, end_reason text, duration_seconds integer not null default 0, stt_seconds integer not null default 0, llm_input_tokens integer not null default 0, llm_output_tokens integer not null default 0, tts_characters integer not null default 0, est_cost_usd real not null default 0, models_used text, grade_json text, graded_at bigint, bonus_credit_used integer not null default 0)`);
  await sql.query(`alter table interview_attempts add column if not exists bonus_credit_used integer not null default 0`);
  await sql.query(`alter table interview_attempts add column if not exists grade_json text`);
  await sql.query(`alter table interview_attempts add column if not exists graded_at bigint`);
  await sql.query(`create index if not exists interview_attempts_student_started_idx on interview_attempts(student_id, started_at)`);
  await sql.query(`alter table interview_attempts add column if not exists is_trial integer not null default 0`);
  await sql.query(`create unique index if not exists interview_trial_once on interview_attempts(student_id) where is_trial=1 and (end_reason is null or end_reason <> 'error')`);
  await sql.query(`create unique index if not exists interview_attempts_active_idx on interview_attempts(student_id) where ended_at is null`);
  await sql.query(`alter table interview_attempts add column if not exists plan_json text`);
  await sql.query(`alter table interview_attempts add column if not exists worker_claimed_at bigint`);
  await sql.query(`create table if not exists interview_worker_status(agent_name text primary key, heartbeat_at bigint not null)`);
  await sql.query(
    `create table if not exists interview_questions(id serial primary key, level text not null default 'early_career', phase text not null default 'behavioral', question text not null, follow_ups text, required integer not null default 1, active integer not null default 1, sort_order integer not null default 0)`,
  );
  await sql.query(`create index if not exists interview_questions_level_idx on interview_questions(level, active, sort_order)`);
  await sql.query(
    `create table if not exists interview_attempt_checkpoints(attempt_id int not null references interview_attempts(id) on delete cascade, question_id int not null, status text not null default 'asked', updated_at bigint not null, primary key(attempt_id, question_id))`,
  );
  await sql.query(`create table if not exists interview_messages(attempt_id int not null references interview_attempts(id) on delete cascade, seq int not null, role text not null, text text not null, created_at bigint not null, primary key(attempt_id, seq))`);
  await sql.query('alter table interview_messages add column if not exists question_id integer');
  const seededAdmin = await sql.query(
    `insert into users(username,name,password_hash,role) values ($1,'Admin',$2,'admin') on conflict (username) do update set name='Admin', password_hash=$2, token_version=users.token_version+1 where users.role='admin' returning id`,
    [username, hash],
  );
  if (!seededAdmin.length) throw new Error('ADMIN_USERNAME belongs to a non-admin account. Choose a different username.');
} else {
  let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
  if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const builtin = process.getBuiltinModule;
  const sqlite = builtin?.('node:sqlite');
  if (!sqlite?.DatabaseSync) {
    throw new Error('The SQLite backend requires Node.js 22.5+ with node:sqlite available.');
  }

  const db = new sqlite.DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(
    `create table if not exists users(id integer primary key autoincrement, username text unique not null, name text not null, password_hash text not null, role text not null default 'student', email text unique, token_version integer not null default 0, onboarded_at text, access_until text, advance_waitlist integer not null default 0, advance_preview_dismissed integer not null default 0, advance_preview_price integer, ai_interview_enabled integer not null default 0, interview_level text not null default 'early_career', interview_attempt_reset_at integer, interview_attempt_bonus_granted integer not null default 0)`,
  );
  addStudentProfileSqlite(db);
  for (const statement of notificationSchema) db.exec(statement);
  try { db.exec(`alter table users add column email text`); } catch { /* already exists */ }
  db.exec(`create unique index if not exists users_email_idx on users(email)`);
  try { db.exec(`alter table users add column token_version integer not null default 0`); } catch { /* already exists */ }
  db.exec(`create table if not exists password_setup_tokens(token_hash text primary key, user_id integer not null references users(id) on delete cascade, expires_at integer not null, used_at integer, revoked_at integer, token_ciphertext text)`);
  try { db.exec(`alter table password_setup_tokens add column revoked_at integer`); } catch { /* already exists */ }
  try { db.exec(`alter table password_setup_tokens add column token_ciphertext text`); } catch { /* already exists */ }
  try { db.exec(`alter table users add column onboarded_at text`); } catch { /* already exists */ }
  try { db.exec(`alter table users add column access_until text`); } catch { /* already exists */ }
  if (!db.prepare(`pragma table_info(users)`).all().some((column) => column.name === 'last_login_at')) {
    db.exec(`alter table users add column last_login_at integer`);
  }
  try { db.exec(`alter table users add column advance_waitlist integer not null default 0`); } catch { /* already exists */ }
  if (!db.prepare(`pragma table_info(users)`).all().some((column) => column.name === 'advance_preview_dismissed')) {
    db.exec(`alter table users add column advance_preview_dismissed integer not null default 0`);
  }
  if (!db.prepare(`pragma table_info(users)`).all().some((column) => column.name === 'advance_preview_price')) {
    db.exec(`alter table users add column advance_preview_price integer`);
  }
  try { db.exec(`alter table users add column ai_interview_enabled integer not null default 0`); } catch { /* already exists */ }
  try { db.exec(`alter table users add column interview_level text not null default 'early_career'`); } catch { /* already exists */ }
  if (!db.prepare(`pragma table_info(users)`).all().some((column) => column.name === 'interview_attempt_reset_at')) {
    db.exec(`alter table users add column interview_attempt_reset_at integer`);
  }
  if (!db.prepare(`pragma table_info(users)`).all().some((column) => column.name === 'interview_attempt_bonus_granted')) {
    db.exec(`alter table users add column interview_attempt_bonus_granted integer not null default 0`);
  }
  db.prepare(`update users set onboarded_at=? where role='student' and onboarded_at is null and not exists (select 1 from password_setup_tokens t where t.user_id=users.id and t.used_at is null)`).run(today);
  db.prepare(`update users set access_until=? where role='student' and access_until is null and not exists (select 1 from password_setup_tokens t where t.user_id=users.id and t.used_at is null)`).run(defaultAccessUntil);
  db.exec(
    `create table if not exists sessions(id integer primary key autoincrement, session_number integer unique not null, track text not null default 'basic', title text not null, description text, session_date text not null, presentation_url text, material_url text)`,
  );
  try { db.exec(`alter table sessions add column description text`); } catch { /* already exists */ }
  try { db.exec(`alter table sessions add column track text not null default 'basic'`); } catch { /* already exists */ }
  db.exec(`create index if not exists sessions_track_idx on sessions(track)`);
  db.exec(`create table if not exists resources(id integer primary key autoincrement, title text not null, category text, description text, url text, blob_path text, file_type text, sort_order integer not null default 0, created_at integer)`);
  if (!db.prepare('pragma table_info(resources)').all().some((column) => column.name === 'created_at')) {
    db.exec('alter table resources add column created_at integer');
  }
  db.exec(`create table if not exists track_progress(track_key text primary key, progress integer not null default 0, promo_active integer not null default 1)`);
  try { db.exec(`alter table track_progress add column promo_active integer not null default 1`); } catch { /* already exists */ }
  db.prepare(`insert into track_progress(track_key,progress) values ('advance',0) on conflict (track_key) do nothing`).run();
  try { db.exec(`alter table resources add column blob_path text`); } catch { /* already exists */ }
  try { db.exec(`alter table resources add column file_type text`); } catch { /* already exists */ }
  try { db.exec(`alter table resources add column sort_order integer not null default 0`); } catch { /* already exists */ }
  db.prepare(`update resources set sort_order=id where sort_order=0`).run();
  db.exec(
    `create table if not exists session_access(session_id integer not null references sessions(id) on delete cascade, user_id integer not null references users(id) on delete cascade, primary key(session_id,user_id))`,
  );
  db.exec(
    `create table if not exists session_completions(user_id integer not null references users(id) on delete cascade, session_id integer not null references sessions(id) on delete cascade, completed_at integer not null, primary key(user_id,session_id))`,
  );
  db.exec(`create index if not exists session_completions_session_idx on session_completions(session_id)`);
  db.exec(progressTable);
  db.exec(baseline);
  // Student pages filter session_access by user_id; the (session_id,user_id) PK cannot serve that.
  db.exec(`create index if not exists session_access_user_idx on session_access(user_id, session_id)`);
  db.exec(
    `create table if not exists login_rate_limits(bucket_key text primary key, window_started_at integer not null, attempts integer not null, blocked_until integer not null, updated_at integer not null)`,
  );
  db.exec(`create index if not exists login_rate_limits_updated_at_idx on login_rate_limits(updated_at)`);
  db.exec(`create table if not exists interview_attempts(id integer primary key autoincrement, student_id integer not null references users(id) on delete cascade, level text not null default 'early_career', room_name text unique not null, started_at integer not null, ended_at integer, end_reason text, duration_seconds integer not null default 0, stt_seconds integer not null default 0, llm_input_tokens integer not null default 0, llm_output_tokens integer not null default 0, tts_characters integer not null default 0, est_cost_usd real not null default 0, models_used text, grade_json text, graded_at integer, bonus_credit_used integer not null default 0)`);
  if (!db.prepare(`pragma table_info(interview_attempts)`).all().some((column) => column.name === 'bonus_credit_used')) {
    db.exec(`alter table interview_attempts add column bonus_credit_used integer not null default 0`);
  }
  try { db.exec(`alter table interview_attempts add column grade_json text`); } catch { /* already exists */ }
  try { db.exec(`alter table interview_attempts add column graded_at integer`); } catch { /* already exists */ }
  db.exec(`create index if not exists interview_attempts_student_started_idx on interview_attempts(student_id, started_at)`);
  if (!db.prepare(`pragma table_info(interview_attempts)`).all().some((column) => column.name === 'is_trial')) {
    db.exec(`alter table interview_attempts add column is_trial integer not null default 0`);
  }
  db.exec(`create unique index if not exists interview_trial_once on interview_attempts(student_id) where is_trial=1 and (end_reason is null or end_reason <> 'error')`);
  db.exec(`create unique index if not exists interview_attempts_active_idx on interview_attempts(student_id) where ended_at is null`);
  try { db.exec(`alter table interview_attempts add column plan_json text`); } catch { /* already exists */ }
  try { db.exec(`alter table interview_attempts add column worker_claimed_at integer`); } catch { /* already exists */ }
  db.exec(`create table if not exists interview_worker_status(agent_name text primary key, heartbeat_at integer not null)`);
  db.exec(
    `create table if not exists interview_questions(id integer primary key autoincrement, level text not null default 'early_career', phase text not null default 'behavioral', question text not null, follow_ups text, required integer not null default 1, active integer not null default 1, sort_order integer not null default 0)`,
  );
  db.exec(`create index if not exists interview_questions_level_idx on interview_questions(level, active, sort_order)`);
  db.exec(
    `create table if not exists interview_attempt_checkpoints(attempt_id integer not null references interview_attempts(id) on delete cascade, question_id integer not null, status text not null default 'asked', updated_at integer not null, primary key(attempt_id, question_id))`,
  );
  db.exec(`create table if not exists interview_messages(attempt_id integer not null references interview_attempts(id) on delete cascade, seq integer not null, role text not null, text text not null, created_at integer not null, primary key(attempt_id, seq))`);
  if (!db.prepare('pragma table_info(interview_messages)').all().some(column => column.name === 'question_id')) {
    db.exec('alter table interview_messages add column question_id integer');
  }
  const seededAdmin = db.prepare(
    `insert into users(username,name,password_hash,role) values (?,?,?, 'admin')
     on conflict (username) do update set name=excluded.name, password_hash=excluded.password_hash, token_version=users.token_version+1 where users.role='admin' returning id`,
  ).get(username, 'Admin', hash);
  if (!seededAdmin) throw new Error('ADMIN_USERNAME belongs to a non-admin account. Choose a different username.');
  db.close();
}

console.log(`Tables ready (${isPostgres ? 'postgres' : 'sqlite'}). Admin: ${username}`);

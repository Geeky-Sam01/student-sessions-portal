import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local.');

const username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!password) throw new Error('Set ADMIN_PASSWORD in .env.local.');

const hash = await bcrypt.hash(password, 10);
const isPostgres = /^postgres(ql)?:\/\//i.test(url);

if (isPostgres) {
  const sql = neon(url);
  await sql.query(
    `create table if not exists users(id serial primary key, username text unique not null, name text not null, password_hash text not null, role text not null default 'student', email text unique, token_version int not null default 0)`,
  );
  try { await sql.query(`alter table users add column email text unique`); } catch { /* already exists */ }
  try { await sql.query(`alter table users add column token_version int not null default 0`); } catch { /* already exists */ }
  await sql.query(`create table if not exists password_setup_tokens(token_hash text primary key, user_id int not null references users(id) on delete cascade, expires_at bigint not null, used_at bigint)`);
  await sql.query(
    `create table if not exists sessions(id serial primary key, session_number int unique not null, title text not null, description text, session_date date not null, presentation_url text, material_url text, booking_url text)`,
  );
  try { await sql.query(`alter table sessions add column booking_url text`); } catch { /* already exists */ }
  try { await sql.query(`alter table sessions add column description text`); } catch { /* already exists */ }
  await sql.query(`create table if not exists portal_settings(id int primary key check (id=1), booking_url text)`);
  await sql.query(`insert into portal_settings(id,booking_url) select 1,booking_url from sessions where booking_url is not null and trim(booking_url) <> '' order by session_number limit 1 on conflict (id) do nothing`);
  await sql.query(
    `create table if not exists session_access(session_id int references sessions(id) on delete cascade, user_id int references users(id) on delete cascade, primary key(session_id,user_id))`,
  );
  await sql.query(
    `create table if not exists login_rate_limits(bucket_key text primary key, window_started_at bigint not null, attempts int not null, blocked_until bigint not null, updated_at bigint not null)`,
  );
  await sql.query(`create index if not exists login_rate_limits_updated_at_idx on login_rate_limits(updated_at)`);
  await sql.query(
    `insert into users(username,name,password_hash,role) values ($1,'Admin',$2,'admin') on conflict (username) do update set name='Admin', password_hash=$2, role='admin'`,
    [username, hash],
  );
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
    `create table if not exists users(id integer primary key autoincrement, username text unique not null, name text not null, password_hash text not null, role text not null default 'student', email text unique, token_version integer not null default 0)`,
  );
  try { db.exec(`alter table users add column email text`); } catch { /* already exists */ }
  db.exec(`create unique index if not exists users_email_idx on users(email)`);
  try { db.exec(`alter table users add column token_version integer not null default 0`); } catch { /* already exists */ }
  db.exec(`create table if not exists password_setup_tokens(token_hash text primary key, user_id integer not null references users(id) on delete cascade, expires_at integer not null, used_at integer)`);
  db.exec(
    `create table if not exists sessions(id integer primary key autoincrement, session_number integer unique not null, title text not null, description text, session_date text not null, presentation_url text, material_url text, booking_url text)`,
  );
  try { db.exec(`alter table sessions add column booking_url text`); } catch { /* already exists */ }
  try { db.exec(`alter table sessions add column description text`); } catch { /* already exists */ }
  db.exec(`create table if not exists portal_settings(id integer primary key check (id=1), booking_url text)`);
  db.exec(`insert into portal_settings(id,booking_url) select 1,booking_url from sessions where booking_url is not null and trim(booking_url) <> '' order by session_number limit 1 on conflict (id) do nothing`);
  db.exec(
    `create table if not exists session_access(session_id integer not null references sessions(id) on delete cascade, user_id integer not null references users(id) on delete cascade, primary key(session_id,user_id))`,
  );
  db.exec(
    `create table if not exists login_rate_limits(bucket_key text primary key, window_started_at integer not null, attempts integer not null, blocked_until integer not null, updated_at integer not null)`,
  );
  db.exec(`create index if not exists login_rate_limits_updated_at_idx on login_rate_limits(updated_at)`);
  db.prepare(
    `insert into users(username,name,password_hash,role) values (?,?,?, 'admin')
     on conflict (username) do update set name=excluded.name, password_hash=excluded.password_hash, role='admin'`,
  ).run(username, 'Admin', hash);
  db.close();
}

console.log(`Tables ready (${isPostgres ? 'postgres' : 'sqlite'}). Admin: ${username}`);

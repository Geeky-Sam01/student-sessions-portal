// Additive schema migration for worker readiness. Safe to run against local SQLite or Neon;
// unlike `seed`, this script does not update user accounts or reset the admin password.
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  const sql = neon(url);
  await sql.query(`alter table interview_attempts add column if not exists worker_claimed_at bigint`);
  await sql.query(`create table if not exists interview_worker_status(agent_name text primary key, heartbeat_at bigint not null)`);
  console.log('Interview worker readiness schema migrated on Postgres.');
} else {
  let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
  if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`alter table interview_attempts add column worker_claimed_at integer`);
  } catch (error) {
    if (!String(error?.message ?? error).includes('duplicate column name')) throw error;
  }
  db.exec(`create table if not exists interview_worker_status(agent_name text primary key, heartbeat_at integer not null)`);
  db.close();
  console.log('Interview worker readiness schema migrated on SQLite.');
}

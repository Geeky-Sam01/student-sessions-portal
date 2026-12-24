// Additive schema migration for one lifetime AI Interview trial.
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to the intended database environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  const sql = neon(url);
  await sql.query(`alter table interview_attempts add column if not exists is_trial integer not null default 0`);
  await sql.query(`create unique index if not exists interview_trial_once on interview_attempts(student_id) where is_trial=1 and (end_reason is null or end_reason <> 'error')`);
  console.log('Interview trial schema migrated on Postgres.');
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    if (!db.prepare(`pragma table_info(interview_attempts)`).all().some((column) => column.name === 'is_trial')) {
      db.exec(`alter table interview_attempts add column is_trial integer not null default 0`);
    }
    db.exec(`create unique index if not exists interview_trial_once on interview_attempts(student_id) where is_trial=1 and (end_reason is null or end_reason <> 'error')`);
  } finally {
    db.close();
  }
  console.log('Interview trial schema migrated on SQLite.');
}

// Additive schema migration for one-time extra AI Interview attempts.
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to the intended database environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  const sql = neon(url);
  await sql.query(`alter table users add column if not exists interview_attempt_bonus_granted integer not null default 0`);
  await sql.query(`alter table interview_attempts add column if not exists bonus_credit_used integer not null default 0`);
  console.log('Interview attempt bonus schema migrated on Postgres.');
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    const userColumns = db.prepare(`pragma table_info(users)`).all();
    if (!userColumns.some((column) => column.name === 'interview_attempt_bonus_granted')) {
      db.exec(`alter table users add column interview_attempt_bonus_granted integer not null default 0`);
    }
    const attemptColumns = db.prepare(`pragma table_info(interview_attempts)`).all();
    if (!attemptColumns.some((column) => column.name === 'bonus_credit_used')) {
      db.exec(`alter table interview_attempts add column bonus_credit_used integer not null default 0`);
    }
  } finally {
    db.close();
  }
  console.log('Interview attempt bonus schema migrated on SQLite.');
}

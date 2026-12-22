import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  await neon(url).query(`alter table users add column if not exists interview_attempt_reset_at bigint`);
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    const columns = db.prepare(`pragma table_info(users)`).all();
    if (!columns.some((column) => column.name === 'interview_attempt_reset_at')) {
      db.exec(`alter table users add column interview_attempt_reset_at integer`);
    }
  } finally {
    db.close();
  }
}

console.log('Interview attempt reset schema migrated.');

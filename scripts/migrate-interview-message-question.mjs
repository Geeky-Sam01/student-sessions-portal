import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  const sql = neon(url);
  await sql.query(`alter table interview_messages add column if not exists question_id integer`);
  console.log('Interview message ownership schema migrated on Postgres.');
} else {
  let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
  if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`alter table interview_messages add column question_id integer`);
  } catch (error) {
    if (!String(error?.message ?? error).includes('duplicate column name')) throw error;
  }
  db.close();
  console.log('Interview message ownership schema migrated on SQLite.');
}

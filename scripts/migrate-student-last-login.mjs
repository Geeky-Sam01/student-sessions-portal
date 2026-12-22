import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  await neon(url).query(`alter table users add column if not exists last_login_at bigint`);
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`alter table users add column last_login_at integer`);
  } catch (error) {
    if (!String(error?.message ?? error).includes('duplicate column name: last_login_at')) throw error;
  } finally {
    db.close();
  }
}

console.log('Student last login schema migrated.');

import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  await neon(url).query(`alter table users
    add column if not exists advance_preview_dismissed integer not null default 0,
    add column if not exists advance_preview_price integer`);
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error('SQLite database not found.');
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    const columns = db.prepare('pragma table_info(users)').all();
    if (!columns.some((column) => column.name === 'advance_preview_dismissed')) {
      db.exec('alter table users add column advance_preview_dismissed integer not null default 0');
    }
    if (!columns.some((column) => column.name === 'advance_preview_price')) {
      db.exec('alter table users add column advance_preview_price integer');
    }
  } finally {
    db.close();
  }
}

console.log('Advance Track preview schema migrated.');

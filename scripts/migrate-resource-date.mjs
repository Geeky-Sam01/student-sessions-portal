import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Add it to .env.local or the process environment.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  await neon(url).query('alter table resources add column if not exists created_at bigint');
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice('file:'.length) : url);
  if (!fs.existsSync(file)) throw new Error('SQLite database not found.');
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try {
    if (!db.prepare('pragma table_info(resources)').all().some((column) => column.name === 'created_at')) {
      db.exec('alter table resources add column created_at integer');
    }
  } finally {
    db.close();
  }
}

console.log('Resource creation date schema migrated.');

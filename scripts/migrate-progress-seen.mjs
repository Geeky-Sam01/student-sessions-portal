import { existsSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { progressTable, baseline } from './progress-schema.mjs';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('Set DATABASE_URL to the intended database.');
if (/^postgres(ql)?:\/\//i.test(url)) {
  const db = neon(url);
  await db.query(progressTable);
  await db.query(baseline);
} else {
  const path = url.replace(/^file:/, '');
  if (!existsSync(path)) throw new Error('SQLite database not found.');
  const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(path);
  try { db.exec(progressTable); db.exec(baseline); } finally { db.close(); }
}

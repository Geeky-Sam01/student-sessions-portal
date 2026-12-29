import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { addStudentProfilePostgres, addStudentProfileSqlite } from './student-profile-schema.mjs';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is not set. Set it to the intended database.');

if (/^postgres(ql)?:\/\//i.test(url)) {
  await addStudentProfilePostgres(neon(url));
} else {
  const file = path.resolve(url.startsWith('file:') ? url.slice(5) : url);
  if (!fs.existsSync(file)) throw new Error(`SQLite database not found: ${file}`);
  const sqlite = process.getBuiltinModule('node:sqlite');
  if (!sqlite?.DatabaseSync) throw new Error('SQLite migration requires Node.js 22.5+ with node:sqlite.');
  const db = new sqlite.DatabaseSync(file);
  try { addStudentProfileSqlite(db); } finally { db.close(); }
}
console.log('Student learning profile schema migrated.');

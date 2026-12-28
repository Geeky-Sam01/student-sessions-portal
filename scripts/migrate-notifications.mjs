import { neon } from '@neondatabase/serverless';
import { existsSync } from 'node:fs';
import { notificationSchema } from './notification-schema.mjs';

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is required');
if (/^postgres(ql)?:\/\//i.test(url)) {
  const sql = neon(url);
  for (const statement of notificationSchema) await sql.query(statement);
} else {
  const file = url.replace(/^file:/, '');
  if (!existsSync(file)) throw new Error('SQLite database not found');
  const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(file);
  try {
    for (const statement of notificationSchema) db.exec(statement);
  } finally {
    db.close();
  }
}

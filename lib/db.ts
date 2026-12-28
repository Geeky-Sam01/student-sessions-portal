import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';
import path from 'node:path';

export type Row = Record<string, any>;
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Row[]>;

const globalForDb = globalThis as typeof globalThis & { __portalSql?: Promise<Sql> };

function sqliteFile(url: string) {
  let file = url.startsWith('file:') ? url.slice('file:'.length) : url;
  // file:./x.db and file:%2F... both end up here; only the relative case matters in practice.
  if (!file) throw new Error('DATABASE_URL points to an empty SQLite path.');
  if (!path.isAbsolute(file)) file = path.join(process.cwd(), file);
  return file;
}

async function createSql(): Promise<Sql> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env.local for local SQLite, or set a Neon Postgres URL.',
    );
  }

  if (/^postgres(ql)?:\/\//i.test(url)) {
    // Production path (Vercel + Neon). Kept lazy so local SQLite needs no Postgres server.
    const pg = neon(url) as unknown as Sql;
    return async (strings, ...values) => (await pg(strings, ...values)) as Row[];
  }

  if (!url.startsWith('file:') && !/\.(db|sqlite|sqlite3)$/i.test(url) && !path.isAbsolute(url)) {
    throw new Error('DATABASE_URL must be a SQLite file (file:./data/app.db) or a postgres:// URL.');
  }

  const file = sqliteFile(url);
  const builtin = (process as unknown as { getBuiltinModule?: (id: string) => any }).getBuiltinModule;
  const sqlite = builtin?.('node:sqlite');
  if (!sqlite?.DatabaseSync) {
    throw new Error('The SQLite backend requires Node.js 22.5+ with node:sqlite available.');
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite.DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  return async (strings, ...values) => {
    let text = strings[0] ?? '';
    for (let i = 0; i < values.length; i++) text += `?${strings[i + 1] ?? ''}`;
    const params = values.map((v) => {
      if (v === undefined) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (v instanceof Date) return v.toISOString();
      return v;
    });
    const rows = db.prepare(text).all(...(params as any[])) as Row[];
    return rows.map((row) => ({ ...row }));
  };
}

function getSql(): Promise<Sql> {
  return (globalForDb.__portalSql ??= createSql());
}

// Same tagged-template API as the Neon driver, but backed by SQLite locally.
export const sql: Sql = ((strings, ...values) =>
  getSql().then((run) => run(strings, ...values))) as Sql;

// The token claim and password update must commit or roll back together.
export async function consumePasswordInvite(hash: string, passwordHash: string, now: number, onboardedAt: string, accessUntil: string): Promise<boolean> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is not set.');
  if (/^postgres(ql)?:\/\//i.test(url)) {
    const pg = neon(url);
    const rows = await pg`with claimed as (
      update password_setup_tokens set used_at=${now}, token_ciphertext=null
      where token_hash=${hash} and used_at is null and revoked_at is null and expires_at>${now}
        and exists (select 1 from users where users.id=password_setup_tokens.user_id and users.role='student')
      returning user_id
    ) update users set password_hash=${passwordHash}, token_version=token_version+1,
      onboarded_at=${onboardedAt}, access_until=${accessUntil}
      where id in (select user_id from claimed) and role='student' returning id`;
    return rows.length > 0;
  }
  const sqlite = (process as any).getBuiltinModule('node:sqlite');
  const db = new sqlite.DatabaseSync(sqliteFile(url));
  db.exec('PRAGMA busy_timeout = 5000');
  try {
    db.exec('BEGIN IMMEDIATE');
    const claim = db.prepare(`update password_setup_tokens set used_at=?, token_ciphertext=null
      where token_hash=? and used_at is null and revoked_at is null and expires_at>?
      and exists (select 1 from users where users.id=password_setup_tokens.user_id and users.role='student') returning user_id`).get(now, hash, now);
    if (!claim) { db.exec('ROLLBACK'); return false; }
    const result = db.prepare(`update users set password_hash=?,token_version=token_version+1,onboarded_at=?,access_until=? where id=? and role='student'`).run(passwordHash, onboardedAt, accessUntil, claim.user_id);
    if (result.changes !== 1) throw new Error('Invite student no longer exists.');
    db.exec('COMMIT');
    return true;
  } catch (error) { try { db.exec('ROLLBACK'); } catch {} throw error; }
  finally { db.close(); }
}

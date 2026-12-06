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

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { consumePasswordInvite } from '../lib/db';

test('invite update rolls back on failure and cannot be consumed twice', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-auth-test-'));
  const file = path.join(dir, 'test.db');
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `file:${file}`;
  const sqlite = (process as any).getBuiltinModule('node:sqlite');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`create table users(id integer primary key, role text, password_hash text, token_version integer, onboarded_at text, access_until text);
      create table password_setup_tokens(token_hash text primary key, user_id integer, expires_at integer, used_at integer, revoked_at integer, token_ciphertext text);
      insert into users values(1, 'student', 'old', 0, null, null);
      insert into password_setup_tokens values('token', 1, 9999999999999, null, null, 'cipher');
      create trigger fail_password before update on users begin select raise(abort, 'simulated failure'); end;`);
    await assert.rejects(consumePasswordInvite('token', 'new', 123, '2026-01-01', '2026-02-01'));
    assert.deepEqual({ ...db.prepare('select used_at,token_ciphertext from password_setup_tokens').get() }, { used_at: null, token_ciphertext: 'cipher' });
    db.exec('drop trigger fail_password');
    assert.equal(await consumePasswordInvite('token', 'new', 123, '2026-01-01', '2026-02-01'), true);
    assert.equal(await consumePasswordInvite('token', 'other', 123, '2026-01-01', '2026-02-01'), false);
    assert.equal(db.prepare('select password_hash from users').get().password_hash, 'new');
  } finally { db.close(); if (previous === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previous; rmSync(dir, { recursive: true, force: true }); }
});

test('seed rejects an existing student with the admin username', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-seed-test-'));
  const file = path.join(dir, 'test.db');
  const sqlite = (process as any).getBuiltinModule('node:sqlite');
  const db = new sqlite.DatabaseSync(file);
  try {
    db.exec(`create table users(id integer primary key, username text unique not null, name text not null, password_hash text not null, role text not null default 'student', email text, token_version integer not null default 0);
      insert into users(username,name,password_hash,role) values('admin','Student','old','student')`);
    db.close();
    const result = spawnSync(process.execPath, ['scripts/seed.mjs'], { env: { ...process.env, DATABASE_URL: `file:${file}`, ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'synthetic-test-password' }, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /belongs to a non-admin account/);
    const check = new sqlite.DatabaseSync(file);
    try { assert.equal(check.prepare('select role from users where username=?').get('admin').role, 'student'); } finally { check.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

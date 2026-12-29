import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLearningProfile } from '../lib/student-profile-validation';
import { addStudentProfilePostgres, addStudentProfileSqlite } from '../scripts/student-profile-schema.mjs';

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

test('learning fields are optional and trimmed', () => {
  assert.deepEqual(validateLearningProfile(form({})), { ok: true, profile: { level: '', goals: '', topics: '' } });
  assert.deepEqual(validateLearningProfile(form({ level: 'Beginner', goals: ' Practice ', topics: ' SQL ' })),
    { ok: true, profile: { level: 'Beginner', goals: 'Practice', topics: 'SQL' } });
});

test('rejects invalid levels and oversized text', () => {
  assert.equal(validateLearningProfile(form({ level: 'Administrator' })).ok, false);
  assert.equal(validateLearningProfile(form({ goals: 'x'.repeat(1001) })).ok, false);
  assert.equal(validateLearningProfile(form({ topics: 'x'.repeat(1001) })).ok, false);
});

test('SQLite migration preserves existing users and is repeatable', () => {
  const sqlite = process.getBuiltinModule('node:sqlite') as any;
  const db = new sqlite.DatabaseSync(':memory:');
  try {
    db.exec("create table users(id integer primary key, role text, onboarded_at text); insert into users values (1,'student','2026-01-01')");
    addStudentProfileSqlite(db);
    addStudentProfileSqlite(db);
    const row = db.prepare('select * from users where id=1').get();
    assert.equal(row.student_onboarding_pending, 0);
    assert.equal(row.onboarded_at, '2026-01-01');
    assert.equal(row.learning_level, null);
  } finally { db.close(); }
});

test('Postgres migration adds the same columns without updating accounts', async () => {
  const statements: string[] = [];
  await addStudentProfilePostgres({ query: async (statement: string) => { statements.push(statement); } });
  assert.equal(statements.length, 4);
  assert.ok(statements.every((statement) => statement.startsWith('alter table users add column if not exists')));
});

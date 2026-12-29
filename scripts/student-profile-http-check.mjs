// Used by the CI security check against its disposable SQLite fixture.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export async function checkStudentProfile({ base, origin, cookie, userId, openDb, check }) {
  const { encodeReply } = require('next/dist/compiled/react-server-dom-webpack/client.node');
  const manifest = JSON.parse(readFileSync('.next/server/server-reference-manifest.json', 'utf8'));
  const action = (name) => Object.entries(manifest.node).find(([, entry]) =>
    entry.filename === 'app/student-profile-actions.ts' && entry.exportedName === name)?.[0];
  const save = action('saveLearningProfile');
  const skip = action('skipLearningProfile');
  if (!save || !skip) throw new Error('Student profile actions missing from the production build.');

  async function post(id, values) {
    const form = new FormData();
    for (const [key, value] of Object.entries(values)) form.set(key, String(value));
    const body = await encodeReply(id === save ? [form] : []);
    return fetch(`${base}/profile`, {
      method: 'POST', headers: { cookie, origin, 'Next-Action': id }, body, redirect: 'manual',
    });
  }

  const db = openDb();
  try {
    const select = db.prepare('select learning_level,learning_goals,learning_topics,student_onboarding_pending from users where id=?');
    const original = select.get(userId);
    const other = db.prepare("select id from users where role='student' and id<>? limit 1").get(userId);
    if (!original || !other) throw new Error('Student profile fixtures missing.');
    const otherBefore = select.get(other.id);
    try {
      db.prepare('update users set student_onboarding_pending=1 where id=?').run(userId);
      await post(save, { level: 'Invalid', goals: 'Rejected' });
      check('invalid learning profile is rejected', select.get(userId).learning_goals === original.learning_goals);
      const response = await post(save, { level: 'Beginner', goals: 'Practice SQL', topics: 'Databases', id: other.id });
      const saved = select.get(userId);
      check('student saves own profile and acknowledges onboarding', response.status === 200 &&
        saved.learning_goals === 'Practice SQL' && saved.student_onboarding_pending === 0);
      check('submitted student ID cannot change another profile',
        JSON.stringify(select.get(other.id)) === JSON.stringify(otherBefore));
      db.prepare('update users set student_onboarding_pending=1 where id=?').run(userId);
      await post(skip, {});
      const skipped = select.get(userId);
      check('skip preserves saved profile and acknowledges onboarding',
        skipped.learning_goals === 'Practice SQL' && skipped.student_onboarding_pending === 0);
    } finally {
      db.prepare(`update users set learning_level=?,learning_goals=?,learning_topics=?,student_onboarding_pending=? where id=?`)
        .run(original.learning_level, original.learning_goals, original.learning_topics, original.student_onboarding_pending, userId);
    }
  } finally { db.close(); }
}

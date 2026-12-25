import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInterviewPlan } from '../lib/interview-questions';
import { parseInterviewPlan } from '../lib/interview';

function row(id: number, followUps: string[] = []) {
  return {
    id, level: 'mid', phase: 'technical', question: `Question ${id}?`,
    follow_ups: JSON.stringify(followUps), required: 1, active: 1, sort_order: id,
  };
}

test('planning fits the remaining active window and reserves time for configured follow-ups', async () => {
  const db = globalThis as typeof globalThis & { __portalSql?: Promise<unknown> };
  const previous = db.__portalSql;
  db.__portalSql = Promise.resolve(async () => [row(1, ['Why?', 'How?']), row(2), row(3)]);
  try {
    const short = await buildInterviewPlan('mid', 300);
    assert.deepEqual(short?.checkpoints.map((q) => q.id), [1]);
    const longer = await buildInterviewPlan('mid', 500);
    assert.deepEqual(longer?.checkpoints.map((q) => q.id), [1, 2, 3]);
    assert.equal(await buildInterviewPlan('mid', 10), null);
    assert.equal(await buildInterviewPlan('mid', Number.NaN), null);
  } finally {
    db.__portalSql = previous;
  }
});

test('planning uses the available time rather than imposing a fixed question count', async () => {
  const db = globalThis as typeof globalThis & { __portalSql?: Promise<unknown> };
  const previous = db.__portalSql;
  db.__portalSql = Promise.resolve(async () => Array.from({ length: 20 }, (_, i) => row(i + 1)));
  try {
    const plan = await buildInterviewPlan('mid', 1800);
    assert.ok(plan);
    assert.ok(plan.checkpoints.length > 12);
    assert.ok(plan.checkpoints.length < 20);
    assert.equal(parseInterviewPlan(JSON.stringify(plan))?.checkpoints.length, plan.checkpoints.length);
  } finally {
    db.__portalSql = previous;
  }
});

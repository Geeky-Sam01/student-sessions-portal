import assert from 'node:assert/strict';
import test from 'node:test';
import { CheckpointTracker } from '../lib/interview-checkpoints';
import { buildInterviewPlan } from '../lib/interview-questions';
import { buildInterviewSystemPrompt } from '../lib/interview-prompt';
import { interviewWrapupReason, type InterviewPlanCheckpoint } from '../lib/interview';

const questions: InterviewPlanCheckpoint[] = [
  { id: 41, phase: 'behavioral', question: 'Describe a project.', followUps: [], required: true },
  { id: 98, phase: 'closing', question: 'Anything else?', followUps: [], required: false },
];

test('checkpoint progress requires an interviewer turn and a fresh candidate turn for each decision', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (id, status) => { writes.push(`${id}:${status}`); });
  tracker.candidateSpoke('Before the question.');
  assert.equal(await tracker.record(1, true), 'no_answer');
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I built a project.');
  assert.equal(await tracker.record(1, false), 'saved');
  assert.equal(await tracker.record(1, true), 'no_answer');
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I improved deployment.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.equal(tracker.position, 2);
  assert.deepEqual(writes, ['41:asked:1', '41:covered']);
});

test('a premature goodbye does not discard the answer to the final feedback checkpoint', async () => {
  const writes: string[] = [];
  const feedback = { ...questions[1], question: 'What suggestions do you have for our interview platform?', required: true };
  const tracker = new CheckpointTracker([questions[0], feedback], { 41: 'covered' }, async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  tracker.interviewerSpoke();
  tracker.candidateSpoke('The question quality and latency were both good.');
  assert.deepEqual(tracker.requiredRemaining, [feedback]);
  tracker.interviewerSpoke();

  assert.equal(await tracker.record(2, true), 'saved');
  assert.equal(tracker.current, null);
  assert.deepEqual(tracker.requiredRemaining, []);
  assert.deepEqual(writes, ['98:covered']);
});

test('failed and concurrent saves cannot advance a checkpoint', async () => {
  let release!: () => void;
  let fail = true;
  const tracker = new CheckpointTracker(questions, {}, async () => {
    if (fail) throw new Error('database unavailable');
    await new Promise<void>((resolve) => { release = resolve; });
  });
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I built a project.');
  assert.equal(await tracker.record(1, true), 'failed');
  assert.equal(tracker.position, 1);
  assert.equal(tracker.requiredRemaining.length, 1);
  fail = false;
  const pending = tracker.record(1, true);
  assert.equal(tracker.isWriting, true);
  assert.equal(await tracker.record(1, true), 'busy');
  assert.equal(tracker.position, 1);
  release();
  await pending;
  assert.equal(tracker.position, 2);
  assert.equal(tracker.requiredRemaining.length, 0);
});

test('only optional checkpoints can be skipped and skips are saved', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (id, status) => { writes.push(`${id}:${status}`); });
  assert.equal(await tracker.skip(1), 'required');
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I built a project.');
  await tracker.record(1, true);
  assert.equal(await tracker.skip(2), 'no_answer');
  tracker.interviewerSpoke();
  tracker.candidateSpoke('Please skip this question.');
  assert.equal(await tracker.skip(2), 'saved');
  assert.deepEqual(writes, ['41:covered', '98:skipped']);
});

test('a bare acknowledgement does not count as covered, but a concise answer can', async () => {
  const tracker = new CheckpointTracker(questions, {}, async () => {});
  tracker.interviewerSpoke();
  tracker.candidateSpoke('Yes.');
  assert.equal(await tracker.record(1, true), 'acknowledgement');
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I led the deployment.');
  assert.equal(await tracker.record(1, true), 'saved');
});

test('timed wrap-up is incomplete while required coverage or a save remains', () => {
  assert.equal(interviewWrapupReason(1), 'incomplete');
  assert.equal(interviewWrapupReason(0, true), 'incomplete');
  assert.equal(interviewWrapupReason(0), 'completed');
});

test('planning prefers unused questions in configured order and reuses the bank when exhausted', async () => {
  const rows = [
    { id: 41, level: 'mid', phase: 'behavioral', question: 'First?', follow_ups: '[]', required: 0, active: 1, sort_order: 1 },
    { id: 98, level: 'mid', phase: 'technical', question: 'Second?', follow_ups: '[]', required: 1, active: 1, sort_order: 2 },
    { id: 103, level: 'mid', phase: 'closing', question: 'Third?', follow_ups: '[]', required: 0, active: 1, sort_order: 3 },
  ];
  const db = globalThis as typeof globalThis & { __portalSql?: Promise<unknown> };
  const previous = db.__portalSql;
  db.__portalSql = Promise.resolve(async () => rows);
  try {
    assert.deepEqual((await buildInterviewPlan('mid', 1800, [41]))?.checkpoints.map((q) => q.id), [98, 103]);
    assert.deepEqual((await buildInterviewPlan('mid', 1800, [41, 98, 103]))?.checkpoints.map((q) => q.id), [41, 98, 103]);
  } finally {
    db.__portalSql = previous;
  }
});

test('prompt labels optional checkpoints and uses list positions rather than database ids', () => {
  const prompt = buildInterviewSystemPrompt({ level: 'mid', plan: { version: 1, level: 'mid', checkpoints: questions } });
  assert.match(prompt, /1\. \[behavioral\] Describe a project\. \(required\)/);
  assert.match(prompt, /2\. \[closing\] Anything else\? \(optional\)/);
  assert.match(prompt, /skip_checkpoint/);
});

test('a required checkpoint becomes assessed but not demonstrated after bounded probes', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (id, status) => { writes.push(`${id}:${status}`); });
  for (const reply of ['I do not know.', 'I cannot explain it.', 'I still do not know.']) {
    tracker.interviewerSpoke();
    tracker.candidateSpoke(reply);
    assert.equal(await tracker.record(1, false), 'saved');
  }
  assert.deepEqual(writes, ['41:asked:1', '41:asked:2', '41:not_demonstrated']);
  assert.equal(tracker.position, 2);
  assert.equal(tracker.requiredRemaining.length, 0);
  assert.equal(tracker.progress.completed, 1);
});

test('a resumed checkpoint preserves its bounded probe count', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, { 41: 'asked:2' }, async (id, status) => { writes.push(`${id}:${status}`); });
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I do not know.');
  assert.equal(await tracker.record(1, false), 'saved');
  assert.deepEqual(writes, ['41:not_demonstrated']);
  const resumed = new CheckpointTracker(questions, { 41: 'not_demonstrated' }, async () => {});
  assert.equal(resumed.position, 2);
  assert.equal(resumed.requiredRemaining.length, 0);
});

test('an explicitly not-demonstrated assessment is saved before advancing and survives restart', async () => {
  const statuses: Record<number, string> = {};
  let fail = true;
  const tracker = new CheckpointTracker(questions, statuses, async (id, status) => {
    if (fail) throw new Error('storage unavailable');
    statuses[id] = status;
  });
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I do not know how to answer that.');
  assert.equal(await tracker.record(1, false, true), 'failed');
  assert.equal(tracker.position, 1);
  fail = false;
  assert.equal(await tracker.record(1, false, true), 'saved');
  assert.equal(statuses[41], 'not_demonstrated');
  assert.equal(new CheckpointTracker(questions, statuses, async () => {}).position, 2);
});

test('acknowledgements cannot consume probes or mark a required checkpoint not demonstrated', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, { 41: 'asked:2' }, async (id, status) => { writes.push(`${id}:${status}`); });
  tracker.interviewerSpoke();
  tracker.candidateSpoke('Yes.');
  assert.equal(await tracker.record(1, false, true), 'acknowledgement');
  assert.equal(await tracker.record(1, false), 'acknowledgement');
  assert.equal(tracker.position, 1);
  assert.deepEqual(tracker.requiredRemaining, [questions[0]]);
  assert.deepEqual(writes, []);
});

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
  assert.match(await tracker.record(1, true), /Wait for a new candidate answer/);
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I built a project.');
  assert.match(await tracker.record(1, false), /follow-up/);
  assert.match(await tracker.record(1, true), /Wait for a new candidate answer/);
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I improved deployment.');
  assert.match(await tracker.record(1, true), /Checkpoint 1 recorded/);
  assert.equal(tracker.position, 2);
  assert.deepEqual(writes, ['41:asked', '41:covered']);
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

  assert.match(await tracker.record(2, true), /All checkpoints are covered/);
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
  assert.match(await tracker.record(1, true), /could not be saved/);
  assert.equal(tracker.position, 1);
  assert.equal(tracker.requiredRemaining.length, 1);
  fail = false;
  const pending = tracker.record(1, true);
  assert.equal(tracker.isWriting, true);
  assert.match(await tracker.record(1, true), /being saved/);
  assert.equal(tracker.position, 1);
  release();
  await pending;
  assert.equal(tracker.position, 2);
  assert.equal(tracker.requiredRemaining.length, 0);
});

test('only optional checkpoints can be skipped and skips are saved', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (id, status) => { writes.push(`${id}:${status}`); });
  assert.match(await tracker.skip(1), /required/);
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I built a project.');
  await tracker.record(1, true);
  assert.match(await tracker.skip(2), /No checkpoints remain/);
  assert.deepEqual(writes, ['41:covered', '98:skipped']);
});

test('a bare acknowledgement does not count as covered, but a concise answer can', async () => {
  const tracker = new CheckpointTracker(questions, {}, async () => {});
  tracker.interviewerSpoke();
  tracker.candidateSpoke('Yes.');
  assert.match(await tracker.record(1, true), /acknowledgement/);
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I led the deployment.');
  assert.match(await tracker.record(1, true), /Checkpoint 1 recorded/);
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

import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolResult, type RunContext } from '@livekit/agents';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import { createReferenceInterviewTools } from './reference-interview';

const checkpoints: InterviewPlanCheckpoint[] = [
  { id: 41, phase: 'technical', question: 'How did you verify the fix?', required: true, followUps: [] },
  { id: 67, phase: 'behavioral', question: 'What support would you have liked?', required: false, followUps: [] },
];

test('reference tools wait for a durable checkpoint write and protect required questions', async () => {
  let finishSave!: () => void;
  const saveGate = new Promise<void>((resolve) => { finishSave = resolve; });
  const writes: string[] = [];
  const events: string[] = [];
  const tracker = new CheckpointTracker(checkpoints, {}, async (id, status) => {
    await saveGate;
    writes.push(`${id}:${status}`);
  });
  const context = { ctx: {} as RunContext } as Parameters<ReturnType<typeof createReferenceInterviewTools>[0]['execute']>[1];
  const [end, record, skip] = createReferenceInterviewTools({
    tracker,
    checkpoints,
    isClosing: () => false,
    onSave: () => {},
    onProgress: async () => { events.push(`progress:${tracker.position}`); },
    onFinish: (reason) => { events.push(reason); },
  });

  assert.match(String(await end.execute({ outcome: 'completed' }, context)), /Checkpoint 1 is still open/);
  assert.match(String(await skip.execute({ checkpointIndex: 1 }, context)), /required/);
  assert.match(String(await record.execute({ checkpointIndex: 1, covered: true }, context)), /new candidate answer/);
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I replayed the failing request against a clean database.');
  const reply = record.execute({ checkpointIndex: 1, covered: true }, context);
  assert.deepEqual(events, []);
  assert.equal(tracker.position, 1);
  finishSave();
  assert.match(String(await reply), /Continue with checkpoint 2/);
  assert.deepEqual(writes, ['41:covered']);
  assert.deepEqual(events, ['progress:2']);

  tracker.interviewerSpoke();
  tracker.candidateSpoke('Please skip this question.');
  const result = await skip.execute({ checkpointIndex: 2 }, context);
  assert.ok(result instanceof ToolResult);
  assert.equal(result.replyRequired, false);
  assert.deepEqual(writes, ['41:covered', '67:skipped']);
  assert.deepEqual(events, ['progress:2', 'completed']);
});

test('last answer and a racing end request leave one goodbye to the worker', async () => {
  const plan = checkpoints.slice(0, 1);
  const tracker = new CheckpointTracker(plan, {}, async () => {});
  const finishes: string[] = [];
  const [end, record] = createReferenceInterviewTools({
    tracker, checkpoints: plan,
    isClosing: () => finishes.length > 0,
    onSave: () => {},
    onProgress: async () => assert.fail('Unexpected next question'),
    onFinish: reason => { finishes.push(reason); },
  });
  const context = { ctx: {} as RunContext } as Parameters<typeof record.execute>[1];
  tracker.interviewerSpoke();
  tracker.candidateSpoke('I ran the regression suite twice.');
  const saved = await record.execute({ checkpointIndex: 1, covered: true }, context);
  const repeated = await end.execute({ outcome: 'completed' }, context);
  for (const result of [saved, repeated]) {
    assert.ok(result instanceof ToolResult);
    assert.equal(result.replyRequired, false);
  }
  assert.deepEqual(finishes, ['completed']);
});

test('reference flow advances after two follow-up probes without claiming an answer was correct', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(checkpoints, {}, async (id, status) => { writes.push(`${id}:${status}`); });
  const [, record] = createReferenceInterviewTools({
    tracker, checkpoints,
    isClosing: () => false,
    onSave: () => {},
    onProgress: async () => {},
    onFinish: () => {},
  });
  const context = { ctx: {} as RunContext } as Parameters<typeof record.execute>[1];
  for (let i = 0; i < 3; i++) {
    tracker.interviewerSpoke();
    tracker.candidateSpoke('I cannot explain that.');
    const result = await record.execute({ checkpointIndex: 1, covered: false }, context);
    if (i < 2) assert.match(String(result), /focused follow-up/);
    else assert.match(String(result), /Continue with checkpoint 2/);
  }
  assert.deepEqual(writes, ['41:asked:1', '41:asked:2', '41:not_demonstrated']);
});

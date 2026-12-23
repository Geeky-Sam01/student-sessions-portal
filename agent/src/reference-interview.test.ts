import assert from 'node:assert/strict';
import test from 'node:test';
import { StopResponse, type RunContext } from '@livekit/agents';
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
    onFinish: (reason) => { events.push(reason); throw new StopResponse(); },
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

  await assert.rejects(skip.execute({ checkpointIndex: 2 }, context), StopResponse);
  assert.deepEqual(writes, ['41:covered', '67:skipped']);
  assert.deepEqual(events, ['progress:2', 'completed']);
});

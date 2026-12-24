import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolResult, type RunContext } from '@livekit/agents';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import { createReferenceInterviewTools } from './reference-interview';
import { createGoodbyeScheduler } from './goodbye';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function interview(delay = 0) {
  const checkpoints = [
    { id: 1, phase: 'technical' as const, question: 'How did you verify the fix?', required: true, followUps: [] },
    { id: 2, phase: 'behavioral' as const, question: 'How did you coordinate the release?', required: true, followUps: [] },
  ];
  const history: string[] = [];
  const tracker = new CheckpointTracker(checkpoints, {}, async (id, status) => {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    history.push(`save ${id} ${status}`);
  });
  let closing = false;
  let speechDone!: () => void;
  const playback = deferred();
  const closed = deferred();
  const ctx = {
    speechHandle: { addDoneCallback(callback: () => void) { speechDone = callback; } },
    session: {
      input: { setAudioEnabled(enabled: boolean) { history.push('audio ' + enabled); } },
      say(text: string) {
        history.push(text);
        return { id: 'closing', waitForPlayout: () => playback.promise };
      },
    },
  } as unknown as RunContext;
  const [end, record] = createReferenceInterviewTools({
    tracker, checkpoints, isClosing: () => closing, onSave: () => {},
    onProgress: async () => { history.push('advance ' + tracker.position); },
    onFinish: createGoodbyeScheduler({
      isClosing: () => closing, beginClosing: () => { closing = true; },
      hasFinished: () => false, labelGoodbye: () => {},
      waitForGoodbye: async work => { await work; },
      onError: error => closed.reject(error),
      finish: async reason => { history.push(reason); closed.resolve(); },
    }),
  });
  const context = { ctx } as Parameters<typeof record.execute>[1];
  function ask(question: string) {
    history.push(question);
    assert.ok(question.trim(), JSON.stringify(history));
    tracker.interviewerSpoke();
  }
  ask(checkpoints[0].question);
  const fragments: string[] = [];
  function partialTranscript(fragment: string) {
    fragments.push(fragment);
  }
  async function answer(fragment: string) {
    fragments.push(fragment);
    const text = fragments.join(' ');
    fragments.length = 0;
    history.push(text);
    tracker.candidateSpoke(text);
    const result = await record.execute({ checkpointIndex: tracker.position, covered: true }, context);
    if (result instanceof ToolResult) {
      assert.equal(result.replyRequired, false, JSON.stringify(history));
      return;
    }
    assert.match(String(result), /Continue with checkpoint 2: /, JSON.stringify(history));
    ask(String(result).split('Continue with checkpoint 2: ')[1] ?? '');
  }
  return { history, tracker, partialTranscript, answer, playback, closed, speechDone: () => speechDone(),
    end: () => end.execute({outcome:'completed'}, context) };
}

const first = 'I replayed the failing request and verified the corrected output.';
const second = 'I coordinated the release with the on-call engineer.';
const next = 'How did you coordinate the release?';

test('ask the next question once after a three-second save', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const run = interview(3000);
  const pending = run.answer(first);
  t.mock.timers.tick(2999);
  assert.deepEqual(run.history.slice(1), [first]);
  assert.equal(run.tracker.position, 1);
  t.mock.timers.tick(1);
  await pending;
  assert.deepEqual(run.history.slice(1), [first, 'save 1 covered', 'advance 2', next]);
  assert.equal(run.tracker.hasFreshAnswer, false);
});

test('one goodbye plays before closure even with a second end request', async () => {
  const run = interview();
  await run.answer(first);
  await run.answer(second);
  run.speechDone();
  const repeated = await run.end();
  assert.ok(repeated instanceof ToolResult);
  assert.equal(repeated.replyRequired, false);
  const expected = [second, 'save 2 covered', 'audio false', 'Thank you for your time. That concludes the interview.'];
  assert.deepEqual(run.history.slice(5), expected);
  run.playback.resolve();
  await run.closed.promise;
  assert.deepEqual(run.history.slice(5), [...expected, 'completed']);
});

test('a two-second pause before a committed answer keeps the checkpoint open', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const run = interview();
  const partial = 'I replayed the failing request';
  run.partialTranscript(partial);
  t.mock.timers.tick(2000);
  assert.equal(run.tracker.hasFreshAnswer, false);
  assert.equal(run.history.length, 1);
  await run.answer('and verified the corrected output.');
  assert.deepEqual(run.history.slice(1), [first, 'save 1 covered', 'advance 2', next]);
});

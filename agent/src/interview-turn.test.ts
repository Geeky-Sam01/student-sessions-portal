import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  AgentSession,
  AgentSessionEventTypes,
  ChatContext,
  ChatMessage,
  FunctionCall,
  LLM,
  LLMStream,
  ToolResult,
  initializeLogger,
  tool,
  type ChatChunk,
} from '@livekit/agents';
import { z } from 'zod';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { checkpointStatuses, markCheckpoint } from '../../lib/interview-questions';
import type { Sql } from '../../lib/db';
import { FINISH_INTERVIEW_TOOL, InterviewTurnAgent } from './interview-turn';

initializeLogger({ pretty: false, level: 'error' });

const questions: InterviewPlanCheckpoint[] = [
  { id: 1, phase: 'behavioral', question: 'How did you lead the project?', followUps: [{ text: 'What did you own?', required: false }], required: true },
  { id: 2, phase: 'technical', question: 'How did you test the release?', followUps: [], required: true },
];
const nextQuestion = questions[1].question;
const answer = 'I led the migration and coordinated the rollout across two teams.';

function decision(args: string): ChatChunk {
  return {
    id: 'script',
    delta: {
      role: 'assistant',
      toolCalls: [FunctionCall.create({ name: 'decide_checkpoint', callId: 'decision', args })],
    },
  };
}

const covered = decision('{"action":"covered"}');
const prose: ChatChunk = { id: 'script', delta: { role: 'assistant', content: nextQuestion } };
type ScriptedReply = ChatChunk | (() => Promise<ChatChunk>);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

class ScriptedModel extends LLM {
  calls = 0;

  constructor(private readonly replies: ScriptedReply[]) { super(); }

  label() { return 'scripted'; }

  chat(options: Parameters<LLM['chat']>[0]): LLMStream {
    assert.equal(options.toolChoice, 'required');
    const reply = this.replies[this.calls++];
    assert.ok(reply, 'unexpected model request');
    return new class extends LLMStream {
      constructor(model: ScriptedModel) {
        super(model, { ...options, connOptions: options.connOptions! });
      }
      protected async run() {
        const chunk = typeof reply === 'function' ? await reply() : reply;
        if (!this.abortController.signal.aborted) this.queue.put(chunk);
      }
    }(this);
  }
}

async function setup(
  t: TestContext,
  replies: ScriptedReply[],
  persist: ConstructorParameters<typeof CheckpointTracker>[2],
  decisionDeadlineMs?: number,
  plan = questions,
) {
  const tracker = new CheckpointTracker(plan, {}, persist);
  const model = new ScriptedModel(replies);
  const spoken: string[] = [];
  const misses: number[] = [];
  const missReasons: string[] = [];
  const endings: Array<{ reason: string; covered: number }> = [];
  const session = new AgentSession({ llm: model });
  const agent = new InterviewTurnAgent({
    instructions: 'Run a mock interview.',
    tools: [tool({
      name: FINISH_INTERVIEW_TOOL,
      description: 'Capture the worker completion decision.',
      parameters: z.object({ reason: z.enum(['completed', 'student_left']), turnId: z.string() }),
      execute: async ({ reason, turnId }) => {
        assert.equal(agent.takeFinishDecision(turnId, reason), true);
        assert.equal(agent.takeFinishDecision(turnId, reason), false);
        endings.push({ reason, covered: tracker.progress.completed });
        return new ToolResult(undefined, { replyRequired: false });
      },
    })],
    tracker,
    model,
    decisionDeadlineMs,
    isCue: () => false,
    isActive: () => true,
    onSave: () => undefined,
    onProgress: () => undefined,
    onDecisionMiss: (_position, attempt, reason) => { misses.push(attempt); missReasons.push(reason); },
  });
  session.on(AgentSessionEventTypes.ConversationItemAdded, ({ item }) => {
    if (item.type === 'message' && item.role === 'assistant') {
      spoken.push(item.textContent ?? '');
      agent.interviewerSpoke(item);
    }
  });
  await session.start({ agent });
  t.after(() => session.close());
  await session.say(agent.nextQuestion(), { addToChatCtx: true }).waitForPlayout();
  return { session, agent, tracker, model, spoken, misses, missReasons, endings };
}

test('eight checkpoints advance in order and the last answer ends the call without another user turn', { timeout: 15_000 }, async (t) => {
  const plan = Array.from({ length: 8 }, (_, index) => ({
    ...questions[0], id: index + 1, question: `How did you test release ${index + 1}?`,
  }));
  const saved: number[] = [];
  const { session, spoken, tracker, endings } = await setup(t, plan.map(() => covered), async (id, status) => {
    assert.equal(status, 'covered');
    saved.push(id);
  }, undefined, plan);

  for (const question of plan) {
    assert.equal(tracker.progress.current, question.id);
    assert.equal(spoken.at(-1), question.question);
    assert.deepEqual(endings, []);
    await session.run({ userInput: `I tested release ${question.id} against a staging copy.` }).wait();
    assert.equal(tracker.progress.completed, question.id);
  }
  assert.deepEqual(saved, plan.map(item => item.id));
  assert.equal(tracker.progress.current, null);
  assert.deepEqual(endings, [{ reason: 'completed', covered: 8 }]);
  assert.equal(spoken.length, 8);
});

test('retries a missing decision and waits for the checkpoint write before speaking', { timeout: 10_000 }, async (t) => {
  const writes: string[] = [];
  let signalStarted!: () => void;
  let allowSave!: () => void;
  const started = new Promise<void>((resolve) => { signalStarted = resolve; });
  const saved = new Promise<void>((resolve) => { allowSave = resolve; });
  const { session, tracker, model, spoken, misses } = await setup(t, [prose, covered], async (id, status) => {
    signalStarted();
    await saved;
    writes.push(`${id}:${status}`);
  });
  const run = session.run({ userInput: answer });
  try {
    await started;
    assert.equal(model.calls, 2);
    assert.deepEqual(misses, [1]);
    assert.equal(tracker.position, 1);
    assert.deepEqual(spoken, [questions[0].question]);
  } finally {
    allowSave();
  }
  await run.wait();
  assert.deepEqual(writes, ['1:covered']);
  assert.equal(tracker.position, 2);
  assert.deepEqual(spoken, [questions[0].question, nextQuestion]);
});

test('stays on the current question if both model decisions are missing or invalid', { timeout: 10_000 }, async (t) => {
  let writes = 0;
  const { session, tracker, spoken, misses } = await setup(t, [prose, decision('{')], async () => { writes++; });
  await session.run({ userInput: answer }).wait();
  assert.deepEqual(misses, [1, 2]);
  assert.equal(writes, 0);
  assert.equal(tracker.position, 1);
  assert.deepEqual(spoken, [questions[0].question, questions[0].question]);
});

test('a failed save keeps the current question and a later turn can save it', { timeout: 10_000 }, async (t) => {
  let writes = 0;
  const { session, tracker, spoken } = await setup(t, [covered, covered], async () => {
    if (++writes === 1) throw new Error('database unavailable');
  });
  await session.run({ userInput: answer }).wait();
  assert.equal(tracker.position, 1);
  assert.deepEqual(spoken, [questions[0].question, questions[0].question]);
  await session.run({ userInput: answer }).wait();
  assert.equal(writes, 2);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), nextQuestion);
});

test('saves the follow-up decision and keeps the same checkpoint', { timeout: 10_000 }, async (t) => {
  const writes: string[] = [];
  const { session, tracker, spoken } = await setup(t, [decision('{"action":"follow_up"}')], async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  await session.run({ userInput: 'I was part of the project.' }).wait();
  assert.deepEqual(writes, ['1:asked:1']);
  assert.equal(tracker.position, 1);
  assert.equal(spoken.at(-1), questions[0].followUps[0].text);
});

test('persists both decisions to SQLite before closing on the final answer', { timeout: 10_000 }, async (t) => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')!;
  const db = new DatabaseSync(':memory:');
  db.exec(`create table interview_attempt_checkpoints (
    attempt_id integer not null, question_id integer not null, status text not null,
    updated_at integer not null, primary key (attempt_id, question_id)
  )`);
  const globals = globalThis as typeof globalThis & { __portalSql?: Promise<Sql> };
  const previous = globals.__portalSql;
  const sqlite: Sql = async (parts, ...values) => db.prepare(parts.join('?')).all(...values as Array<string | number>);
  globals.__portalSql = Promise.resolve(sqlite);
  t.after(() => {
    globals.__portalSql = previous;
    db.close();
  });

  const { session, spoken, endings } = await setup(t, [covered, covered], (id, status) => markCheckpoint(42, id, status));
  await session.run({ userInput: answer }).wait();
  assert.deepEqual(await checkpointStatuses(42), { 1: 'covered' });
  assert.equal(spoken.at(-1), nextQuestion);
  assert.deepEqual(endings, []);

  await session.run({ userInput: 'We tested the migration against a staging copy.' }).wait();
  assert.deepEqual(await checkpointStatuses(42), { 1: 'covered', 2: 'covered' });
  assert.deepEqual(endings, [{ reason: 'completed', covered: 2 }]);
  assert.deepEqual(spoken, [questions[0].question, nextQuestion]);
});

test('a resumed turn invalidates the provider response before any checkpoint side effect', { timeout: 10_000 }, async (t) => {
  const request = deferred<void>();
  const provider = deferred<ChatChunk>();
  const writes: string[] = [];
  const { session, agent, tracker, spoken, endings } = await setup(t, [
    () => { request.resolve(); return provider.promise; },
    covered,
  ], async (id, status) => { writes.push(`${id}:${status}`); });
  const run = session.run({ userInput: answer });
  await request.promise;
  agent.invalidateDecision();
  provider.resolve(covered);
  await run.wait();
  assert.equal(tracker.position, 1);
  assert.deepEqual(writes, []);
  assert.deepEqual(spoken, [questions[0].question]);
  assert.deepEqual(endings, []);

  await session.run({ userInput: 'We migrated the rollout across two teams.' }).wait();
  assert.deepEqual(writes, ['1:covered']);
  assert.deepEqual(spoken, [questions[0].question, nextQuestion]);
});

test('a pending checkpoint write finishes durably and suppresses a stale reply', { timeout: 10_000 }, async (t) => {
  const request = deferred<void>();
  const save = deferred<void>();
  const writes: string[] = [];
  const { session, agent, tracker, spoken, endings } = await setup(t, [covered], async (id, status) => {
    request.resolve();
    await save.promise;
    writes.push(`${id}:${status}`);
  });
  const run = session.run({ userInput: answer });
  await request.promise;
  agent.invalidateDecision();
  assert.deepEqual(writes, []);
  assert.equal(tracker.position, 1);
  save.resolve();
  await run.wait();
  assert.deepEqual(writes, ['1:covered']);
  assert.equal(tracker.position, 2);
  assert.deepEqual(spoken, [questions[0].question]);
  assert.deepEqual(endings, []);
});

test('a blocked provider consumes one overall deadline and leaves the current question open', { timeout: 10_000 }, async (t) => {
  const provider = deferred<ChatChunk>();
  let writes = 0;
  const { session, model, tracker, missReasons, spoken } = await setup(t, [
    () => provider.promise,
  ], async () => { writes++; }, 100);
  try {
    await session.run({ userInput: answer }).wait();
    assert.equal(model.calls, 1);
    assert.deepEqual(missReasons, ['timeout']);
    assert.equal(writes, 0);
    assert.equal(tracker.position, 1);
    assert.deepEqual(spoken, [questions[0].question, questions[0].question]);
  } finally {
    provider.resolve(covered);
  }
});

test('quoted stop and a required skip cannot advance or close the interview', { timeout: 10_000 }, async (t) => {
  const end = decision('{"action":"end"}');
  const skip = decision('{"action":"skip"}');
  let writes = 0;
  const { session, tracker, endings } = await setup(t, [end, end, skip, skip, end], async () => { writes++; });
  await session.run({ userInput: 'I told them to “stop” until we fixed the rollout.' }).wait();
  await session.run({ userInput: 'Can we skip this question?' }).wait();
  assert.equal(writes, 0);
  assert.equal(tracker.position, 1);
  assert.deepEqual(endings, []);

  await session.run({ userInput: 'Can we stop the interview now?' }).wait();
  assert.deepEqual(endings, [{ reason: 'student_left', covered: 0 }]);
});

test('an explicit unknown response is saved as not demonstrated before advancing', { timeout: 10_000 }, async (t) => {
  const writes: string[] = [];
  const { session, tracker, spoken } = await setup(t, [decision('{"action":"not_demonstrated"}')], async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  await session.run({ userInput: 'I do not know how to answer that.' }).wait();
  assert.deepEqual(writes, ['1:not_demonstrated']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), questions[1].question);
});

test('a covered primary answer still asks configured mandatory follow-ups before advancing', { timeout: 10_000 }, async (t) => {
  const plan: InterviewPlanCheckpoint[] = [
    {
      id: 11,
      phase: 'behavioral',
      question: 'How did you lead the release?',
      followUps: [{ text: 'What did you own?', required: true }],
      required: true,
    },
    { id: 12, phase: 'technical', question: 'How did you test it?', followUps: [], required: true },
  ];
  const writes: string[] = [];
  const { session, tracker, spoken } = await setup(t, [covered, covered, covered], async (id, status) => {
    writes.push(`${id}:${status}`);
  }, undefined, plan);

  await session.run({ userInput: answer }).wait();
  assert.deepEqual(writes, ['11:followup:0']);
  assert.equal(tracker.position, 1);
  assert.equal(tracker.currentPrompt, 'What did you own?');
  assert.equal(spoken.at(-1), 'What did you own?');

  await session.run({ userInput: 'I owned the rollout and the rollback plan.' }).wait();
  assert.deepEqual(writes, ['11:followup:0', '11:covered']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), plan[1].question);

  await session.run({ userInput: 'I tested the release against a staging copy.' }).wait();
  assert.deepEqual(writes, ['11:followup:0', '11:covered', '12:covered']);
  assert.equal(tracker.progress.current, null);
});

test('a declined decision is terminal, distinct from inability, and satisfies required coverage', { timeout: 10_000 }, async (t) => {
  const plan: InterviewPlanCheckpoint[] = [
    {
      id: 21,
      phase: 'behavioral',
      question: 'Describe a conflict.',
      followUps: [{ text: 'What did you do?', required: true }],
      required: true,
    },
    { id: 22, phase: 'closing', question: 'Any questions for us?', followUps: [], required: true },
  ];
  const writes: string[] = [];
  const { session, tracker, spoken, endings } = await setup(
    t,
    [decision('{"action":"declined"}'), covered],
    async (id, status) => { writes.push(`${id}:${status}`); },
    undefined,
    plan,
  );

  await session.run({ userInput: 'I would rather not answer that.' }).wait();
  assert.deepEqual(writes, ['21:declined']);
  assert.equal(tracker.position, 2);
  assert.equal(tracker.progress.completed, 1);
  assert.deepEqual(tracker.requiredRemaining.map((item) => item.id), [22]);
  assert.equal(spoken.at(-1), plan[1].question);

  await session.run({ userInput: 'No questions.' }).wait();
  assert.deepEqual(writes, ['21:declined', '22:covered']);
  assert.deepEqual(endings, [{ reason: 'completed', covered: 2 }]);
});

test('a substantive but incorrect answer is assessed as covered without extra mandatory probes', { timeout: 10_000 }, async (t) => {
  const writes: string[] = [];
  const { session, tracker, spoken } = await setup(t, [covered, covered], async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  await session.run({ userInput: 'I think the migration failed because DNS was not configured.' }).wait();
  assert.deepEqual(writes, ['1:covered']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), nextQuestion);
});

test('an interrupted, partial, or paraphrased question does not unlock an answer', () => {
  const tracker = new CheckpointTracker(questions, {}, async () => {});
  const agent = new InterviewTurnAgent({
    instructions: 'Run a mock interview.',
    tracker,
    model: new ScriptedModel([]),
    isCue: () => false,
    isActive: () => true,
    onSave: () => undefined,
    onProgress: () => undefined,
    onDecisionMiss: () => undefined,
  });
  const question = agent.nextQuestion();
  assert.equal(question, questions[0].question);
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: question, interrupted: true }));
  assert.equal(tracker.awaitingAnswer, false);
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: question.slice(0, 18) }));
  assert.equal(tracker.awaitingAnswer, false);
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: `Sure. ${question}` }));
  assert.equal(tracker.awaitingAnswer, true);
});

test('a duplicate delivery of the same user turn has no second side effect', async () => {
  const writes: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  const agent = new InterviewTurnAgent({
    instructions: 'Run a mock interview.',
    tracker,
    model: new ScriptedModel([covered]),
    isCue: () => false,
    isActive: () => true,
    onSave: () => undefined,
    onProgress: () => undefined,
    onDecisionMiss: () => undefined,
  });
  agent.nextQuestion();
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: questions[0].question }));
  const context = ChatContext.empty();
  context.addMessage({ role: 'user', content: answer, id: 'duplicate-turn' });
  await agent.llmNode(context, {} as never, {} as never);
  await agent.llmNode(context, {} as never, {} as never);
  assert.deepEqual(writes, ['1:covered']);
  assert.equal(tracker.position, 2);
});

test('a stale primary cannot replace an interrupted mandatory prompt', async () => {
  const plan: InterviewPlanCheckpoint[] = [{ id: 91, phase: 'technical', question: 'Primary?', followUps: [{ text: 'Required follow-up?', required: true }], required: true }];
  const tracker = new CheckpointTracker(plan, {}, async () => {});
  const agent = new InterviewTurnAgent({ instructions: 'Interview.', tracker, model: new ScriptedModel([]), isCue: () => false, isActive: () => true, onSave: () => {}, onProgress: () => {}, onDecisionMiss: () => {} });
  agent.nextQuestion();
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: 'Primary?' }));
  tracker.candidateSpoke('A meaningful answer.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.equal(agent.nextQuestion('Primary?'), 'Required follow-up?');
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: 'Required follow-up?', interrupted: true }));
  assert.equal(tracker.awaitingAnswer, false);
  assert.equal(agent.nextQuestion('Primary?'), 'Required follow-up?');
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: 'Required follow-up?' }));
  assert.equal(tracker.awaitingAnswer, true);
});

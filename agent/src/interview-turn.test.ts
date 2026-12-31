import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSession, APIStatusError, AgentSessionEventTypes, ChatContext, ChatMessage, type ChatChunk } from '@livekit/agents';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { checkpointStatuses, markCheckpoint } from '../../lib/interview-questions';
import type { Sql } from '../../lib/db';
import { InterviewTurnAgent } from './interview-turn';
import { answer, covered, decision, deferred, nextQuestion, prose, questions, ScriptedModel, setup } from './interview-test-harness';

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
  assert.deepEqual(spoken, [questions[0].question, "I couldn't process that turn. Could you try again?"]);
});

test('a failed save keeps the current question and a later turn can save it', { timeout: 10_000 }, async (t) => {
  let writes = 0;
  const { session, tracker, spoken } = await setup(t, [covered, covered], async () => {
    if (++writes === 1) throw new Error('database unavailable');
  });
  await session.run({ userInput: answer }).wait();
  assert.equal(tracker.position, 1);
  assert.deepEqual(spoken, [questions[0].question, 'I could not save your progress. Please try again.']);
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
    assert.deepEqual(spoken, [questions[0].question, "I couldn't process that turn. Could you try again?"]);
  } finally {
    provider.resolve(covered);
  }
});

test('quoted stop is ignored while an explicit required skip advances', { timeout: 10_000 }, async (t) => {
  const end = decision('{"action":"end"}');
  const skip = decision('{"action":"skip"}');
  let writes = 0;
  const { session, tracker, endings } = await setup(t, [end, end, skip, skip, end], async () => { writes++; });
  await session.run({ userInput: 'I told them to “stop” until we fixed the rollout.' }).wait();
  await session.run({ userInput: 'Can we skip this question?' }).wait();
  assert.equal(writes, 1);
  assert.equal(tracker.position, 2);
  assert.deepEqual(endings, []);

  await session.run({ userInput: 'Can we stop the interview now?' }).wait();
  assert.deepEqual(endings, [{ reason: 'student_left', covered: 1 }]);
});

test('an explicit unknown response is saved as not demonstrated before advancing', { timeout: 10_000 }, async (t) => {
  const writes: string[] = [];
  const { session, tracker, spoken } = await setup(t, [decision('{"action":"not_demonstrated"}')], async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  await session.run({ userInput: 'I do not know how to answer that.' }).wait();
  assert.deepEqual(writes, ['1:not_demonstrated']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), "That's okay. " + questions[1].question);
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
  assert.deepEqual(writes, ['11:followup_covered:0']);
  assert.equal(tracker.position, 1);
  assert.equal(tracker.currentPrompt, 'What did you own?');
  assert.equal(spoken.at(-1), 'What did you own?');

  await session.run({ userInput: 'I owned the rollout and the rollback plan.' }).wait();
  assert.deepEqual(writes, ['11:followup_covered:0', '11:covered']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), plan[1].question);

  await session.run({ userInput: 'I tested the release against a staging copy.' }).wait();
  assert.deepEqual(writes, ['11:followup_covered:0', '11:covered', '12:covered']);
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
    onDecisionFailure: () => assert.fail('unexpected provider failure'), onDecisionMiss: () => undefined,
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
    onDecisionFailure: () => assert.fail('unexpected provider failure'), onDecisionMiss: () => undefined,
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

test('move-on saves partial progress after an answer and bypasses mandatory follow-ups', async (t) => {
  const plan = [{ ...questions[0], followUps: [{ text: 'What did you own?', required: true }] }, questions[1]];
  const writes: string[] = [];
  const { session, spoken, model, tracker } = await setup(t, [covered], async (id, status) => { writes.push(`${id}:${status}`); }, undefined, plan);
  await session.run({ userInput: answer }).wait();
  assert.equal(spoken.at(-1), 'What did you own?');
  await session.run({ userInput: 'Next question' }).wait();
  assert.deepEqual(writes, ['1:followup_covered:0', '1:primary_only']);
  assert.equal(model.calls, 1);
  assert.equal(spoken.at(-1), questions[1].question);
  assert.equal(tracker.progress.checkpoints[0], 'partial');
});

test('move-on failure holds the checkpoint and retry saves before advancing', async (t) => {
  let calls = 0;
  const { session, tracker, spoken } = await setup(t, [], async () => { if (++calls === 1) throw new Error('offline'); });
  await session.run({ userInput: 'Move on' }).wait();
  assert.equal(tracker.position, 1);
  assert.match(spoken.at(-1) ?? '', /could not save/i);
  await session.run({ userInput: 'Move on' }).wait();
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), questions[1].question);
});

test('probe reserve keeps thirty seconds beyond mandatory questions', async () => {
  const { hasProbeTime } = await import('./interview-turn');
  assert.equal(hasProbeTime(150, 115), true);
  assert.equal(hasProbeTime(145, 115), true);
  assert.equal(hasProbeTime(140, 115), false);
});

test('the last move-on saves once and ends without a model request', async (t) => {
  const writes: string[] = [];
  const { session, model, endings } = await setup(t, [], async (id, status) => { writes.push(`${id}:${status}`); }, undefined, [questions[0]]);
  await session.run({ userInput: 'Skip this one' }).wait();
  assert.deepEqual(writes, ['1:declined']);
  assert.equal(model.calls, 0);
  assert.deepEqual(endings, [{ reason: 'completed', covered: 1 }]);
});

test('contextual clarification preserves the probe topic, then asks permission to move on after one clarification and rephrase', async (t) => {
  const plan: InterviewPlanCheckpoint[] = [
    { id: 1, phase: 'technical', question: 'How did you build the architecture?', required: true, followUps: [] }, questions[1],
  ];
  const writes: string[] = [];
  const follow = decision(JSON.stringify({ action: 'follow_up', speech: 'Which step of the agent workflow was hardest to build?' }));
  const clarify = decision(JSON.stringify({ action: 'clarify', speech: 'Which part of the agent workflow was hardest to build?' }));
  const rephrase = decision(JSON.stringify({ action: 'rephrase', speech: 'What was the hardest step in the agent workflow?' }));
  const { session, spoken, tracker } = await setup(t, [follow, clarify, rephrase, clarify], async (id, status) => { writes.push(`${id}:${status}`); }, undefined, plan);
  await session.run({ userInput: 'The architecture uses an agent workflow with a coordinator and a queue.' }).wait();
  assert.equal(spoken.at(-1), 'Which step of the agent workflow was hardest to build?');
  await session.run({ userInput: 'About what?' }).wait();
  assert.equal(spoken.at(-1), 'Which part of the agent workflow was hardest to build?');
  await session.run({ userInput: 'I still do not understand.' }).wait();
  assert.equal(spoken.at(-1), 'What was the hardest step in the agent workflow?');
  await session.run({ userInput: 'I am still confused.' }).wait();
  assert.match(spoken.at(-1)!, /move on/);
  assert.deepEqual(writes, ['1:asked:1']);
  await session.run({ userInput: 'Yes.' }).wait();
  assert.deepEqual(writes, ['1:asked:1', '1:partial']);
  assert.equal(tracker.position, 2);
  assert.equal(spoken.at(-1), questions[1].question);
});

test('repeated confusion keeps the primary open and a subsequent answer still requires the mandatory follow-up', async (t) => {
  const plan: InterviewPlanCheckpoint[] = [
    { id: 1, phase: 'technical', question: 'Describe the architecture.', required: true, followUps: [{ text: 'How did you test it?', required: true }] }, questions[1],
  ];
  const confuse = decision('{"action":"clarify"}');
  const writes: string[] = [];
  const { session, spoken, tracker } = await setup(t, [confuse, confuse, confuse, covered, covered], async (id, status) => { writes.push(`${id}:${status}`); }, undefined, plan);
  await session.run({ userInput: 'What does that mean?' }).wait();
  await session.run({ userInput: 'Still confused.' }).wait();
  await session.run({ userInput: 'I do not understand.' }).wait();
  assert.deepEqual(writes, []);
  assert.match(spoken.at(-1)!, /move on/);
  await session.run({ userInput: 'The architecture used two worker queues.' }).wait();
  assert.deepEqual(writes, ['1:followup_covered:0']);
  assert.equal(spoken.at(-1), 'How did you test it?');
  await session.run({ userInput: 'I ran integration tests in staging.' }).wait();
  assert.deepEqual(writes, ['1:followup_covered:0', '1:covered']);
  assert.equal(tracker.position, 2);
});

test('consecutive answer segments survive an interrupted interviewer response', async () => {
  const tracker = new CheckpointTracker(questions, {}, async () => {});
  const model = new ScriptedModel([covered]);
  const agent = new InterviewTurnAgent({ instructions: 'Interview.', tracker, model, isCue: () => false, isActive: () => true,
    onSave: () => {}, onProgress: () => {}, onDecisionFailure: () => assert.fail('unexpected provider failure'), onDecisionMiss: () => {} });
  agent.nextQuestion();
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: questions[0].question }));
  const ctx = ChatContext.empty();
  ctx.addMessage({ role: 'assistant', content: questions[0].question });
  ctx.addMessage({ role: 'user', content: 'The architecture used a queue.', id: 'first-segment' });
  ctx.items.push(new ChatMessage({ role: 'assistant', content: 'What about', interrupted: true }));
  ctx.addMessage({ role: 'user', content: 'The worker consumed jobs from it.', id: 'second-segment' });
  await agent.llmNode(ctx, {} as never, {} as never);
  const request = model.contexts[0].items.find((item) => item.type === 'message' && item.role === 'user');
  assert.ok(request && request.type === 'message');
  const data = JSON.parse(request.textContent ?? '{}');
  assert.equal(data.candidateAnswer, 'The architecture used a queue. The worker consumed jobs from it.');
});

test('move-on during an in-flight answer save waits, then exits the same checkpoint', async () => {
  const plan = [{ ...questions[0], followUps: [{ text: 'What did you own?', required: true }] }, questions[1]];
  const started = deferred<void>();
  const release = deferred<void>();
  const writes: string[] = [];
  const tracker = new CheckpointTracker(plan, {}, async (id, status) => {
    if (status === 'followup_covered:0') { started.resolve(); await release.promise; }
    writes.push(`${id}:${status}`);
  });
  const agent = new InterviewTurnAgent({ instructions: 'Interview.', tracker, model: new ScriptedModel([covered]),
    isCue: () => false, isActive: () => true, onSave: () => {}, onProgress: () => {}, onDecisionFailure: () => assert.fail('unexpected provider failure'), onDecisionMiss: () => {} });
  agent.nextQuestion();
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: plan[0].question }));
  const first = ChatContext.empty();
  first.addMessage({ role: 'user', content: answer, id: 'answer-before-save' });
  const pending = agent.llmNode(first, {} as never, {} as never);
  await started.promise;
  const second = ChatContext.empty();
  second.addMessage({ role: 'user', content: 'Next question', id: 'move-during-save' });
  const moving = agent.llmNode(second, {} as never, {} as never);
  release.resolve();
  await pending;
  const stream = await moving;
  const result = await stream?.getReader().read();
  assert.deepEqual(writes, ['1:followup_covered:0', '1:primary_only']);
  assert.equal(tracker.position, 2);
  assert.equal(result?.value, questions[1].question);
});

test('an explicit repeat plays the last clarification without resetting its limits', async (t) => {
  const clarify = decision('{"action":"clarify"}');
  const writes: string[] = [];
  const { session, spoken } = await setup(t, [clarify, clarify, clarify], async (id, status) => { writes.push(`${id}:${status}`); });
  await session.run({ userInput: 'What do you mean?' }).wait();
  const last = spoken.at(-1);
  await session.run({ userInput: 'Please repeat that.' }).wait();
  assert.equal(spoken.at(-1), last);
  await session.run({ userInput: 'Still unclear.' }).wait();
  await session.run({ userInput: 'I still do not follow.' }).wait();
  assert.deepEqual(writes, []);
  assert.match(spoken.at(-1)!, /move on/);
  await session.run({ userInput: 'No.' }).wait();
  assert.doesNotMatch(spoken.at(-1)!, /move on/);
  assert.deepEqual(writes, []);
});

test('the worker applies the required-question reserve at the probe boundary', async (t) => {
  const plan: InterviewPlanCheckpoint[] = [
    { id: 1, phase: 'technical', question: 'How did you design it?', required: true, followUps: [] },
    { id: 2, phase: 'technical', question: 'How did you test it?', required: true, followUps: [{ text: 'What was measured?', required: true }] },
    { id: 3, phase: 'closing', question: 'What would you change?', required: true, followUps: [] },
  ];
  for (const [remaining, expectedStatus, expectedPosition] of [[150, 'asked:1', 1], [140, 'partial', 2]] as const) {
    const writes: string[] = [];
    const { session, tracker } = await setup(t, [decision('{"action":"follow_up"}')], async (id, status) => { writes.push(`${id}:${status}`); }, undefined, plan, () => remaining);
    assert.equal(tracker.requiredPromptReserveSeconds, 115);
    await session.run({ userInput: 'I designed the service around a queue.' }).wait();
    assert.deepEqual(writes, [`1:${expectedStatus}`]);
    assert.equal(tracker.position, expectedPosition);
  }
});

test('an interrupted clarification does not spend its allowance', async () => {
  const tracker = new CheckpointTracker(questions, {}, async () => {});
  const events: string[] = [];
  const model = new ScriptedModel([decision('{"action":"clarify"}')]);
  const agent = new InterviewTurnAgent({ instructions: 'Interview.', tracker, model, isCue: () => false, isActive: () => true,
    onSave: () => {}, onProgress: () => {}, onDecisionFailure: () => assert.fail('unexpected provider failure'), onDecisionMiss: () => {}, onPromptEvent: (_position, action) => events.push(action) });
  agent.nextQuestion();
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: questions[0].question }));
  const ctx = ChatContext.empty();
  ctx.addMessage({ role: 'user', content: 'What do you mean?', id: 'confused' });
  const stream = await agent.llmNode(ctx, {} as never, {} as never);
  const response = await stream!.getReader().read();
  assert.equal(typeof response.value, 'string');
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: response.value as string, interrupted: true }));
  assert.deepEqual(events, []);
  agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: response.value as string }));
  assert.deepEqual(events, ['clarify']);
});

test('a cancelled architecture answer survives either move-on wording without a stale reply', async t => {
  for (const command of ['Next question', 'Can we move on to the next question?']) {
    const started = deferred<void>();
    const response = deferred<ChatChunk>();
    const writes: string[] = [];
    const { agent, model } = await setup(t, [() => { started.resolve(); return response.promise; }],
      async (_, status) => { writes.push(status); });
    const turn = (content: string) => {
      const ctx = ChatContext.empty();
      ctx.addMessage({ role: 'user', content });
      return agent.llmNode(ctx, {} as never, {} as never);
    };
    const pending = turn('I built the architecture around an agent workflow.');
    await started.promise;
    const next = turn(command);
    response.resolve(decision(JSON.stringify({ action: command.startsWith('Next') ? 'repeat' : 'skip' })));
    assert.equal((await (await pending)!.getReader().read()).done, true);
    assert.equal((await (await next)!.getReader().read()).value, nextQuestion);
    assert.deepEqual(writes, ['partial']);
    assert.equal(model.calls, 1);
  }
});

test('acknowledgements after two probes cannot obtain a third probe', async t => {
  const follow = decision('{"action":"follow_up"}');
  const { session, spoken, model, tracker } = await setup(t, [follow, follow], async () => {});
  await session.run({ userInput: answer }).wait();
  await session.run({ userInput: 'I coordinated the release.' }).wait();
  await session.run({ userInput: 'Okay.' }).wait();
  assert.equal(tracker.progress.checkpoints[0], 'current');
  assert.match(spoken.at(-1)!, /move on/);
  await session.run({ userInput: 'Yes.' }).wait();
  assert.equal(tracker.progress.checkpoints[0], 'partial');
  assert.equal(spoken.at(-1), nextQuestion);
  assert.equal(model.calls, 2);
  assert.equal(spoken.length, 5);
});

test('stop and skip take precedence over a failed mandatory follow-up write', async t => {
  for (const command of ['Stop', 'Skip this one']) {
    const writes: string[] = [];
    const { session, endings, spoken } = await setup(t, [covered], async (_, status) => {
      writes.push(status);
      if (status === 'followup_covered:0') throw new Error('offline');
    }, undefined, [{ ...questions[0], followUps: [{ text: 'Who helped?', required: true }] }, questions[1]]);
    await session.run({ userInput: answer }).wait();
    await session.run({ userInput: command }).wait();
    if (command === 'Stop') {
      assert.equal(endings[0].reason, 'student_left');
      assert.deepEqual(writes, ['followup_covered:0']);
    } else {
      assert.deepEqual(writes, ['followup_covered:0', 'partial']);
      assert.equal(spoken.at(-1), nextQuestion);
    }
  }
});

test('repeated invalid decisions never consume the candidate’s checkpoint or clarification', async t => {
  const { session, spoken, tracker } = await setup(t, [prose, prose, prose, prose], async () => {});
  await session.run({ userInput: 'Unclear.' }).wait();
  await session.run({ userInput: 'Still unclear.' }).wait();
  assert.equal(tracker.progress.checkpoints[0], 'current');
  assert.deepEqual(spoken.slice(1), Array(2).fill("I couldn't process that turn. Could you try again?"));
});

test('split answer, topic clarification, exact repeat and immediate pass stay on one checkpoint', async t => {
  const writes: string[] = [];
  const { agent, session, model, spoken } = await setup(t, [
    decision('{"action":"follow_up","speech":"Which step of the agent workflow was hardest to build?"}'),
    decision('{"action":"repeat","speech":"How did you test the release?"}'),
  ], async (_, status) => { writes.push(status); });
  agent.candidateSegment(new ChatMessage({ role: 'user', content: 'I built the architecture around an agent workflow.' }));
  await session.run({ userInput: 'The coordinator used a queue.' }).wait();
  await session.run({ userInput: 'About what?' }).wait();
  const clarification = spoken.at(-1)!;
  assert.match(clarification, /agent workflow/i);
  const request = model.contexts[1].items.findLast(item => item.type === 'message' && item.role === 'user');
  assert.ok(request?.type === 'message');
  const data = JSON.parse(request.textContent!);
  assert.match(data.earlierAnswers[0], /architecture.*queue/);
  assert.equal(data.limits.probes, 1);
  await session.run({ userInput: 'Please repeat that.' }).wait();
  assert.equal(spoken.at(-1), clarification);
  await session.run({ userInput: 'Next question.' }).wait();
  assert.deepEqual(writes, ['asked:1', 'partial']);
  assert.deepEqual(spoken.slice(-2), [clarification, nextQuestion]);
  assert.equal(model.calls, 2);
});

test('model speech cannot bring a later admin question forward', async t => {
  const { session, spoken } = await setup(t, [decision(JSON.stringify({ action: 'follow_up', speech: nextQuestion }))], async () => {});
  await session.run({ userInput: 'I coordinated the release.' }).wait();
  assert.deepEqual(spoken, [questions[0].question, questions[0].followUps[0].text]);
});

test('a quoted next question inside an answer stays in the classification input', async t => {
  const { session, model, tracker } = await setup(t, [decision('{"action":"follow_up"}')], async () => {});
  await session.run({ userInput: 'I wrote a button labelled “next question” for the project.' }).wait();
  assert.equal(model.calls, 1);
  assert.equal(tracker.position, 1);
});

// Attempt 14, de-identified. Preserve the spoken order and command wording,
// with synthetic technical answers and scripted provider responses.
const providerError = (statusCode: number) => async (): Promise<ChatChunk> => {
  throw new APIStatusError({ message: 'scripted failure', options: { statusCode } });
};

test('attempt 14: expired credentials stop on the first request, without retiring or repeating', async t => {
  const writes: string[] = [];
  const { session, model, failures, spoken, endings, tracker, missReasons } = await setup(t,
    [providerError(401), covered], async (_, status) => { writes.push(status); });
  await session.run({ userInput: 'I recently worked on a voice agent for AI interviews.' }).wait();
  await session.run({ userInput: 'About what?' }).wait();
  assert.deepEqual(failures, [401]);
  assert.deepEqual(missReasons, ['provider']);
  assert.equal(model.calls, 1);
  assert.deepEqual(writes, []);
  assert.equal(tracker.position, 1);
  assert.deepEqual(spoken, [questions[0].question]);
  assert.deepEqual(endings, []);
});

test('transient provider errors retry once and recover without prompting the candidate', async t => {
  const { session, failures, spoken, model } = await setup(t, [providerError(503), covered], async () => {});
  await session.run({ userInput: answer }).wait();
  assert.deepEqual(failures, []);
  assert.equal(model.calls, 2);
  assert.deepEqual(spoken, [questions[0].question, nextQuestion]);
});

test('persistent provider errors end as technical failures after the retry', async t => {
  const { session, failures, spoken, model } = await setup(t, [providerError(503), providerError(503)], async () => {});
  await session.run({ userInput: answer }).wait();
  assert.deepEqual(failures, [503]);
  assert.equal(model.calls, 2);
  assert.deepEqual(spoken, [questions[0].question]);
});

test('attempt 14: healthy decisions follow authored order and both qualified skips bypass classification', async t => {
  const rows = [
    [1, "Tell me about the project you're most proud about and something you've worked on recently", 'I built an AI voice interviewer.', 'Which part was the most difficult/challenging and what new technologies did you learn?', 'Reducing speech latency was hardest. I learned LiveKit.'],
    [4, 'What is chain-of-thought prompting, how does it help on complex tasks?', 'It breaks a task into reasoning steps.', "Real world example/analogy where you'd use CoT technique?", 'I split a scheduling task into constraints and choices.'],
    [3, 'What are embeddings and how are they used?', 'They represent documents as vectors for similarity search.', 'What decides the dimensions of a embedding?', 'The embedding model determines the output dimension.'],
    [2, "What's hallucination, and how do you deal with it?", "Can we skip this? I'm not sure."],
    [5, 'How do you decide a problem needs a RAG or fine-tuning?', 'I use retrieval for frequently changing documents.'],
    [6, 'What is a Re-ranker and where exactly in your RAG pipeline does it fit in?', 'It scores retrieved passages after retrieval.', 'What does a re-ranker output?', 'A relevance score per passage.', 'What trade-offs to consider when using a re-ranker?', 'Latency versus ranking accuracy.'],
    [8, 'What is open-source vs proprietory model?', "Can we skip this question? I'm not sure.", 'Do closed source models train on enterprise data?', 'Unreachable'],
    [9, 'How do you prevent stale documents from outranking current ones and enforce document-level permissions?', 'I filter by access rights and version before ranking.'],
  ] as const;
  const plan = rows.map(([id, question, , ...rest]) => ({
    ...questions[1], id, question,
    followUps: rest.filter((_, i) => i % 2 === 0).map(text => ({ text, required: true })),
  }));
  const writes: string[] = [];
  const { session, spoken, model, failures, endings } = await setup(t, Array(11).fill(covered),
    async (id, status) => { writes.push(id + ':' + status); }, undefined, plan);
  const polished: Record<number, string[]> = {
    1: ["Tell me about the project you're most proud of and something you've worked on recently", 'Which part was the most challenging and what new technologies did you learn?'],
    4: [rows[1][1], 'Where might you use chain-of-thought prompting in practice?'],
    3: [rows[2][1], 'What determines the number of dimensions in an embedding?'],
    8: ['How do open-source and proprietary models differ?'],
  };
  for (const [id, ...turns] of rows) {
    for (let i = 0; i < turns.length; i += 2) {
      assert.equal(spoken.at(-1), polished[id]?.[i / 2] ?? turns[i]);
      await session.run({ userInput: turns[i + 1] }).wait();
      if (id === 2 || id === 8) break;
    }
  }
  assert.equal(model.calls, 11);
  assert.equal(spoken.length, 13);
  assert.deepEqual(failures, []);
  assert.deepEqual(writes.filter(w => !w.includes('followup')), ['1:covered','4:covered','3:covered','2:declined','5:covered','6:covered','8:declined','9:covered']);
  assert.deepEqual(endings.map(e => e.reason), ['completed']);
});

test('attempt 14: a mid-interview 401 preserves the last durable checkpoint', async t => {
  const writes: string[] = [];
  const { session, spoken, failures, endings, tracker } = await setup(t, [covered, providerError(401)],
    async (id, status) => { writes.push(id + ':' + status); });
  await session.run({ userInput: answer }).wait();
  await session.run({ userInput: 'I tested the release with a mock database.' }).wait();
  assert.deepEqual(writes, ['1:covered']);
  assert.deepEqual(failures, [401]);
  assert.equal(tracker.position, 2);
  assert.deepEqual(spoken, [questions[0].question, nextQuestion]);
  assert.deepEqual(endings, []);
});

test('quoting the qualified skip at the end of an answer still requires assessment', async t => {
  const { session, tracker, model } = await setup(t, [covered], async () => {});
  await session.run({ userInput: "I tested how our bot handles the phrase Can we skip this? I'm not sure." }).wait();
  assert.equal(model.calls, 1);
  assert.equal(tracker.progress.checkpoints[0], 'covered');
});
import OpenAI from 'openai';
import { createInterviewModel } from './interview-model';

test('real LiveKit provider client converts an expired credential response and stops the interview', async t => {
  let requests = 0;
  const client = new OpenAI({
    apiKey: 'fixture', baseURL: 'https://provider.invalid/v1', maxRetries: 0,
    fetch: async (input) => {
      if (String(input).endsWith("/chat/completions")) requests++;
      return new Response(JSON.stringify({ error: { message: 'API key expired.', type: 'authentication_error' } }), {
        status: 401, headers: { 'content-type': 'application/json' },
      });
    },
  });
  const model = createInterviewModel({ openrouterApiKey: 'fixture', openrouterBaseUrl: 'https://provider.invalid/v1',
    openrouterModel: 'fixture/model', maxOutputTokens: 150 }, { client });
  const writes: string[] = [];
  const failures: number[] = [];
  const spoken: string[] = [];
  const tracker = new CheckpointTracker(questions, {}, async (_id, status) => { writes.push(status); });
  const session = new AgentSession({ llm: model });
  const agent = new InterviewTurnAgent({
    instructions: 'Run a mock interview.', tracker, model,
    isCue: () => false, isActive: () => true,
    onSave: () => {}, onProgress: () => {}, onDecisionMiss: () => {},
    onDecisionFailure: (_position, _attempt, status) => { failures.push(status ?? 0); },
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
  await session.run({ userInput: 'I built a voice interviewer and tested its response time.' }).wait();
  await session.run({ userInput: 'About what?' }).wait();
  assert.equal(requests, 1);
  assert.deepEqual(failures, [401]);
  assert.deepEqual(writes, []);
  assert.deepEqual(spoken, [questions[0].question]);
});

test('grounded acknowledgements preserve mandatory order, exact repeats and coverage', async t => {
  const plan = [{ ...questions[0], followUps: [{ text: 'What did you learn?', required: true }] }, questions[1]];
  const writes: string[] = [];
  const { session, spoken, model } = await setup(t, [
    decision('{"action":"covered","topic":"speech latency","speech":"How did you measure latency?"}'), covered,
  ], async (_, status) => { writes.push(status); }, undefined, plan);
  await session.run({ userInput: 'I worked on reducing speech latency.' }).wait();
  assert.equal(spoken.at(-1), 'You mentioned speech latency. What did you learn?');
  await session.run({ userInput: 'Please repeat that.' }).wait();
  assert.equal(spoken.at(-1), 'What did you learn?');
  await session.run({ userInput: 'I learned to measure each component independently.' }).wait();
  assert.deepEqual(writes, ['followup_covered:0', 'covered']);
  assert.equal(model.calls, 2);
  assert.equal(spoken.at(-1), nextQuestion);
});

test('uncertain preface keeps the answer, standalone uncertainty preserves partial evidence', async t => {
  const writes: string[] = [];
  const follow = 'Can you walk me through what you did with text-to-speech in that pipeline?';
  const { session, spoken, model } = await setup(t, [
    decision(JSON.stringify({ action: 'follow_up', speech: follow })),
    decision('{"action":"clarify","speech":"How did you measure latency in that pipeline?"}'),
  ], async (_, status) => { writes.push(status); });
  await session.run({ userInput: 'Not sure, but I worked on text-to-speech latency in the pipeline.' }).wait();
  assert.equal(spoken.at(-1), follow);
  await session.run({ userInput: 'About what?' }).wait();
  assert.equal(spoken.at(-1), 'How did you measure latency in that pipeline?');
  await session.run({ userInput: 'Not sure.' }).wait();
  assert.deepEqual(writes, ['asked:1', 'partial']);
  assert.equal(model.calls, 2);
  assert.equal(spoken.at(-1), "That's okay. " + nextQuestion);
});

test('voice controls work on the first turn with ASR commas, hesitations and polite requests', async t => {
  for (const [command, stop] of [
    ['Can you skip this?', false], ['Can we move to the next question?', false],
    ['I think, can we end the interview now?', true], ['Can we, end the interview now?', true],
  ] as const) {
    const writes: string[] = [];
    const plan = [{ ...questions[0], followUps: [{ text: 'Who helped?', required: true }] }, questions[1]];
    const x = await setup(t, [], async (_, status) => { writes.push(status); }, undefined, plan);
    await x.session.run({ userInput: command }).wait();
    assert.deepEqual(x.endings.map(e => e.reason), stop ? ['student_left'] : [], command);
    assert.deepEqual(writes, stop ? [] : ['declined']);
    assert.deepEqual(x.spoken.slice(1), stop ? [] : [nextQuestion]);
    assert.equal(x.model.calls, 0);
  }
});

test('Maya can ask about the candidate’s own terminology across several turns', async t => {
  const first = 'You mentioned VAD and barge-in detection — which part of that was the most challenging to get working?';
  const second = 'How did you decide when an answer was complete versus the user still thinking?';
  const x = await setup(t, [first, second].map(speech => decision(JSON.stringify({ action: 'follow_up', speech }))), async () => {});
  await x.session.run({ userInput: 'I learned about VAD, barge in detection, and stuff like that.' }).wait();
  await x.session.run({ userInput: 'I used states like answer complete and thinking based on the user response.' }).wait();
  assert.deepEqual(x.spoken.slice(1), [first, second]);
});

test('a brief speech signal holds a decision until silence, then saves and speaks exactly once', async t => {
  const ready = deferred<void>();
  const result = deferred<ChatChunk>();
  const writes: string[] = [];
  const x = await setup(t, [async () => { ready.resolve(); return result.promise; }],
    async (_, status) => { writes.push(status); });
  const run = x.session.run({ userInput: answer });
  await ready.promise;
  x.agent.speechStarted();
  result.resolve(covered);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(writes, []);
  assert.equal(x.spoken.length, 1);
  x.agent.speechStopped();
  await run.wait();
  assert.deepEqual(writes, ['covered']);
  assert.deepEqual(x.spoken.slice(1), [nextQuestion]);
  assert.equal(x.model.calls, 1);
});

test('new committed speech cancels the held decision without stale speech or duplicate writes', async t => {
  const ready = deferred<void>();
  const result = deferred<ChatChunk>();
  const writes: string[] = [];
  const x = await setup(t, [async () => { ready.resolve(); return result.promise; }, covered],
    async (_, status) => { writes.push(status); });
  const run = x.session.run({ userInput: answer });
  await ready.promise;
  x.agent.speechStarted();
  x.agent.speechTranscribed();
  result.resolve(covered);
  x.agent.speechStopped();
  const extra = new ChatMessage({ role: 'user', content: 'And we reduced latency by half.' });
  await x.agent.onUserTurnCompleted(ChatContext.empty(), extra);
  await run.wait();
  assert.deepEqual(writes, []);
  assert.equal(x.spoken.length, 1);
  await x.session.run({ userInput: extra.textContent! }).wait();
  assert.deepEqual(writes, ['covered']);
  assert.equal(x.spoken.at(-1), nextQuestion);
});

test('a presence check preserves the question and the clarification allowance', async t => {
  const plan = [{ ...questions[0], question: 'Where might you use chain-of-thought prompting in practice?' }, questions[1]];
  const speech = "No problem — I meant: can you name a real situation or task where you'd reach for chain-of-thought prompting?";
  const x = await setup(t, [
    decision(JSON.stringify({ action: 'clarify', speech })),
    decision('{"action":"clarify","speech":"Sure — use a math problem. How would it work?"}'),
    decision('{"action":"clarify"}'),
  ], async () => assert.fail('unexpected save'), undefined, plan);
  for (const userInput of ["I'm not quite sure about that.", 'Hello? You there?', 'Which complex task?', 'What kind of task?']) {
    await x.session.run({ userInput }).wait();
  }
  assert.equal(x.spoken[1], speech);
  assert.equal(x.spoken[2], "I'm here. " + speech);
  assert.doesNotMatch(x.spoken[3], /math|own words/i);
  assert.match(x.spoken[4], /move on/);
  assert.equal(x.tracker.position, 1);
  const last = x.model.contexts.at(-1)!.items.at(-1) as ChatMessage;
  assert.equal(JSON.parse(last.textContent!).originalPrompt, plan[0].question);
  assert.equal(x.model.calls, 3);
});

test('model-only controls ask once and apply only after a fresh confirmation', async t => {
  for (const action of ['skip', 'move_on', 'end', 'confirm_end']) {
    const stop = action.endsWith('end');
    const x = await setup(t, [decision(JSON.stringify({ action }))], async () => {});
    await x.session.run({ userInput: stop ? 'Shall we call it a day?' : 'Could we leave this one behind?' }).wait();
    assert.equal(x.tracker.position, 1);
    assert.equal(x.endings.length, 0);
    assert.match(x.spoken.at(-1)!, stop ? /end the interview/ : /move on/);
    await x.session.run({ userInput: 'Yes.' }).wait();
    assert.equal(x.model.calls, 1);
    assert.equal(x.misses.length, 0);
    assert.equal(x.tracker.position, stop ? 1 : 2);
    assert.deepEqual(x.endings.map(e => e.reason), stop ? ['student_left'] : []);
  }
});

test('negated, quoted and hypothetical commands cannot directly terminate or advance', async t => {
  for (const userInput of ['Do not end the interview.', 'What if we skip this?', 'The user said “end the interview now”.']) {
    const x = await setup(t, [decision('{"action":"end"}')], async () => assert.fail('unexpected write'));
    await x.session.run({ userInput }).wait();
    await x.session.run({ userInput: 'No.' }).wait();
    assert.deepEqual(x.endings, []);
    assert.equal(x.tracker.position, 1);
    assert.equal(x.spoken.at(-1), questions[0].question);
  }
});

test('an interrupted confirmation never authorizes an exit', async t => {
  const x = await setup(t, [decision('{"action":"confirm_end"}')], async () => assert.fail('unexpected save'));
  const turn = async (content: string) => {
    const ctx = ChatContext.empty();
    ctx.addMessage({ role: 'user', content });
    const stream = await x.agent.llmNode(ctx, {} as never, {} as never);
    return (await stream!.getReader().read()).value;
  };
  const prompt = await turn('Are we done here?');
  assert.equal(typeof prompt, 'string');
  x.agent.interviewerSpoke(new ChatMessage({ role: 'assistant', content: prompt as string, interrupted: true }));
  const next = await turn('Yes.');
  assert.equal(next, prompt, 'replay the interrupted confirmation before accepting a yes');
  assert.equal(x.tracker.position, 1);
});

test('a conversational introduction cannot disclose a future question', async t => {
  const speech = 'You mentioned the release — ' + nextQuestion;
  const x = await setup(t, [decision(JSON.stringify({ action: 'follow_up', speech }))], async () => {});
  await x.session.run({ userInput: 'I coordinated the release.' }).wait();
  assert.equal(x.spoken.at(-1), questions[0].followUps[0].text);
  assert.equal(x.tracker.position, 1);
});

test('a resumed primary answer remains available for review after a passed follow-up', async () => {
  const plan = [{ ...questions[0], followUps: [{ text: 'Who helped?', required: true }] }, questions[1]];
  for (const saved of ['followup_covered:0', 'probe_covered:1', 'followup_partial_covered:0']) {
    const statuses: Record<number, string> = { 1: saved };
    const tracker = new CheckpointTracker(plan, statuses, async () => {});
    assert.equal(tracker.currentPrompt, saved.startsWith('probe') ? null : 'Who helped?');
    assert.equal(tracker.hasRecordedEvidence, true);
    tracker.interviewerSpoke();
    assert.equal(await tracker.moveOn(1, true), 'saved');
    assert.equal(statuses[1], 'primary_only');
    const resumed = new CheckpointTracker(plan, statuses, async () => {});
    assert.equal(resumed.position, 2);
    assert.equal(resumed.progress.checkpoints[0], 'partial');
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatContext, type ChatChunk } from '@livekit/agents';
import type { InterviewTurnAgent } from './interview-turn';
import { InterviewResponseStyle } from './response-style';
import { answer, covered, decision, deferred, nextQuestion, prose, questions, setup } from './interview-test-harness';

const project = questions[0];
const mandatory = 'How did you measure the result?';
const plan = [{ ...project, followUps: [{ text: mandatory, required: true }] }, questions[1]];
const choose = (action: string, speech?: string) => decision(JSON.stringify({ action, speech }));

// 1. Wording in isolation. Acknowledgements must be grounded in what was said.
for (const [label, speech, valid] of [
  ['a natural acknowledgement', 'You mentioned latency — how did you measure it?', true],
  ['a connective absent from the answer', 'How did you distinguish average latency versus peak latency?', true],
  ['a fabricated acknowledgement', 'You mentioned a database — how did you measure latency?', false],
  ['an unsolicited solution', 'Could you use caching to reduce latency?', false],
  ['a new acronym as a hint', 'How would Redis and CDN reduce latency?', false],
  ['a grading instruction', 'How would you score your latency answer?', false],
  ['two questions', 'How did you measure latency? Why did it rise?', false],
  ['an unrelated question', 'What is the capital of France?', false],
] as const) {
  test('Maya 1 / ' + label, () => {
    const style = new InterviewResponseStyle();
    style.questionPlayed(project, project.question);
    assert.equal(style.generatedQuestion(project, speech, 'I measured average and peak latency.'), valid ? speech : undefined);
  });
}

// 2. A single turn. Each case has a mandatory follow-up pending.
for (const [command, effect] of [
  ['Can we, end the interview now?', 'end'],
  ['Well, Maya, could you please stop here?', 'end'],
  ["I'd like to finish the interview please.", 'end'],
  ['Can we move to the next question?', 'pass'],
  ['Could you please skip this one?', 'pass'],
  ['May I pass on this question?', 'pass'],
  ['Please repeat that.', 'repeat'],
  ['Hello? You there?', 'presence'],
  ['Can you hear me?', 'presence'],
] as const) {
  test('Maya 2 / ' + command, async t => {
    const writes: string[] = [];
    const x = await setup(t, [], async (_, status) => { writes.push(status); }, undefined, plan);
    await x.session.run({ userInput: command }).wait();
    assert.deepEqual(x.endings.map(e => e.reason), effect === 'end' ? ['student_left'] : []);
    assert.deepEqual(writes, effect === 'pass' ? ['declined'] : []);
    assert.deepEqual(x.spoken.slice(1), effect === 'end' ? [] : [
      effect === 'pass' ? nextQuestion : effect === 'presence' ? "I'm here. " + project.question : project.question,
    ]);
    assert.equal(x.model.calls, 0);
    assert.deepEqual(x.failures, []);
  });
}

for (const statement of [
  'I think we should not end the interview now.',
  'I used a feature called “skip this one” to test the assistant.',
  'Can we move to the next question if we run out of time?',
]) {
  test('Maya 2 / keep the answer intact / ' + statement, async t => {
    const x = await setup(t, [choose('clarify')], async () => assert.fail('no save expected'), undefined, plan);
    await x.session.run({ userInput: statement }).wait();
    assert.equal(x.model.calls, 1);
    assert.equal(x.tracker.position, 1);
    assert.deepEqual(x.endings, []);
    assert.deepEqual(x.failures, []);
  });
}

// 3. Preserve the outstanding question across conversational detours.
for (const [action, detour, reply] of [
  ['end', 'Please repeat that.', 'Yes, please.'],
  ['move_on', 'Can you say that again?', 'Yes.'],
  ['confirm_end', 'Hello? You there?', 'No.'],
  ['skip', 'Can you hear me?', 'No thanks.'],
] as const) {
  test('Maya 3 / ' + [action, detour, reply].join(' / '), async t => {
    const writes: string[] = [];
    const x = await setup(t, [choose(action)], async (_, status) => { writes.push(status); }, undefined, plan);
    const stop = action.endsWith('end');
    await x.session.run({ userInput: stop ? 'Maybe we should call it a day.' : 'Could we leave this behind?' }).wait();
    const prompt = x.spoken.at(-1)!;
    assert.match(prompt, stop ? /end the interview/ : /move on/);
    await x.session.run({ userInput: detour }).wait();
    assert.ok(x.spoken.at(-1)!.endsWith(prompt), 'the last thing heard was the confirmation');
    assert.deepEqual(writes, []);
    assert.deepEqual(x.endings, []);
    await x.session.run({ userInput: reply }).wait();
    const yes = reply.startsWith('Yes');
    assert.deepEqual(x.endings.map(e => e.reason), yes && stop ? ['student_left'] : []);
    assert.deepEqual(writes, yes && !stop ? ['declined'] : []);
    if (!yes) assert.equal(x.spoken.at(-1), project.question);
    assert.equal(x.model.calls, 1);
  });
}

test('Maya 3 / a new explicit request replaces the pending confirmation', async t => {
  const x = await setup(t, [choose('confirm_end')], async () => {}, undefined, plan);
  await x.session.run({ userInput: 'Should we wrap up?' }).wait();
  await x.session.run({ userInput: 'Can you skip this?' }).wait();
  await x.session.run({ userInput: 'Yes.' }).wait();
  assert.deepEqual(x.endings, []);
  assert.equal(x.tracker.position, 2);
  assert.equal(x.model.calls, 1);
});

test('Maya 3 / mandatory wording survives a retry, presence check and exact repeat', async t => {
  const writes: string[] = [];
  const x = await setup(t, [covered, prose, prose, covered], async (_, status) => { writes.push(status); }, undefined, plan);
  for (const userInput of [answer, 'We measured latency.', 'Are you there?', 'Please repeat that.']) {
    await x.session.run({ userInput }).wait();
  }
  assert.deepEqual(writes, ['followup_covered:0']);
  assert.equal(x.spoken.at(-1), mandatory);
  await x.session.run({ userInput: 'I compared median latency with the old system.' }).wait();
  assert.deepEqual(writes, ['followup_covered:0', 'covered']);
  assert.equal(x.spoken.at(-1), nextQuestion);
  assert.deepEqual(x.misses, [1, 2]);
});

// 4. Use the node directly for races that the serialized text session cannot deliver.
async function send(agent: InterviewTurnAgent, id: string, content: string) {
  const ctx = ChatContext.empty();
  ctx.addMessage({ id, role: 'user', content });
  const stream = await agent.llmNode(ctx, {} as never, {} as never);
  return (await stream!.getReader().read()).value;
}

for (const last of [false, true]) {
  test('Maya 4 / stop while saving ' + (last ? 'the final answer' : 'a middle answer'), { timeout: 5000 }, async t => {
    const saving = deferred<void>();
    const release = deferred<void>();
    const writes: string[] = [];
    const x = await setup(t, [covered], async (_, status) => {
      saving.resolve();
      await release.promise;
      writes.push(status);
    }, undefined, last ? [project] : questions);
    const original = send(x.agent, 'answer', answer);
    await saving.promise;
    const stop = send(x.agent, 'stop', 'Can we, end the interview now?');
    release.resolve();
    assert.equal(await original, undefined);
    const reply = await stop as ChatChunk;
    assert.deepEqual(writes, ['covered']);
    assert.equal(reply.delta?.toolCalls?.length, 1);
    assert.equal(x.agent.takeFinishDecision('stop', 'student_left'), true);
    assert.equal(x.agent.takeFinishDecision('stop', 'student_left'), false);
    assert.equal(await send(x.agent, 'stop', 'Can we, end the interview now?'), undefined);
  });
}

test('Maya 4 / two noise pulses neither replay the model nor duplicate a write', { timeout: 5000 }, async t => {
  const started = deferred<void>();
  const result = deferred<ChatChunk>();
  const writes: string[] = [];
  const x = await setup(t, [async () => { started.resolve(); return result.promise; }],
    async (_, status) => { writes.push(status); });
  const pending = send(x.agent, 'held', answer);
  await started.promise;
  x.agent.speechStarted();
  x.agent.speechStopped();
  x.agent.speechStarted();
  result.resolve(covered);
  await new Promise(resolve => setTimeout(resolve, 750));
  assert.deepEqual(writes, []);
  x.agent.speechStopped();
  assert.equal(await pending, nextQuestion);
  assert.deepEqual(writes, ['covered']);
  assert.equal(x.model.calls, 1);
});

test('Maya 4 / failed pass after primary coverage retries the same durable outcome', async t => {
  let fail = true;
  const writes: string[] = [];
  const x = await setup(t, [covered], async (_, status) => {
    if (status === 'primary_only' && fail) { fail = false; throw new Error('synthetic write failure'); }
    writes.push(status);
  }, undefined, plan);
  await x.session.run({ userInput: answer }).wait();
  await x.session.run({ userInput: 'Can we move to the next question?' }).wait();
  assert.match(x.spoken.at(-1)!, /could not save/);
  assert.equal(x.tracker.position, 1);
  await x.session.run({ userInput: 'Please try again.' }).wait();
  assert.deepEqual(writes, ['followup_covered:0', 'primary_only']);
  assert.equal(x.spoken.at(-1), nextQuestion);
  assert.equal(x.model.calls, 1);
});

// 5. Synthetic reconstruction of the difficult sequence from attempt 16.
// The script supplies decisions only. Maya's worker must select the speech,
// save the right checkpoint and authorize the close.
for (const stop of ['I think, can we end the interview now?', 'Can we, end the interview now?']) {
  test('Maya 5 / contextual probes through early exit / ' + stop, { timeout: 10000 }, async t => {
    const interview = [
      ['Describe a voice project.', 'Which parts were challenging and what did you learn?'],
      ['What is chain-of-thought prompting?', 'Where might you use chain-of-thought prompting in practice?'],
      ['What are embeddings?', 'How many dimensions does the model use?'],
      ['How do you handle hallucinations?', 'What would you do in a real situation?'],
      ['How do you choose between RAG and fine-tuning?'],
      ['Where would a reranker fit?'],
    ].map(([question, follow], index) => ({
      id: index + 1, phase: 'technical' as const, question, required: true,
      followUps: follow ? [{ text: follow, required: true }] : [],
    }));
    const vad = 'You mentioned VAD and barge-in detection — which part of that was the most challenging to get working?';
    const thinking = 'How did you decide when an answer was complete versus the user still thinking?';
    const clarify = "No problem — I meant: can you name a real situation or task where you'd reach for chain-of-thought prompting?";
    const writes: string[] = [];
    const x = await setup(t, [
      choose('follow_up'), choose('follow_up', vad), choose('follow_up', thinking), choose('follow_up'),
      choose('follow_up'), choose('clarify', clarify),
      choose('clarify', 'Sure — use a multi-step math problem. How would you solve it?'),
      async () => {
        x.agent.speechStarted();
        await new Promise(resolve => setTimeout(resolve, 187));
        x.agent.speechStopped();
        return choose('clarify');
      },
      covered,
    ], async (id, status) => { writes.push(id + '/' + status); }, undefined, interview);
    async function say(userInput: string, expected: string | RegExp) {
      const before = x.spoken.length;
      await x.session.run({ userInput }).wait();
      assert.equal(x.spoken.length, before + 1, userInput);
      if (typeof expected === 'string') assert.equal(x.spoken.at(-1), expected);
      else assert.match(x.spoken.at(-1)!, expected);
      assert.deepEqual(x.endings, []);
    }
    await say('I built a voice assistant.', interview[0].followUps[0].text);
    await say('I learned about VAD, barge in detection and audio.', vad);
    await say('I classified the user as thinking or marked their answer complete.', thinking);
    await say('I am still refining the response timing.', interview[1].question);
    await say('It describes the intermediate steps.', interview[1].followUps[0].text);
    await say("I'm not quite sure about that.", clarify);
    await say('Which complex task?', /choose the situation/);
    await say('Which task are you asking about?', /move on/);
    await say('Hello? You there?', /here.*move on/i);
    assert.equal(x.tracker.position, 2);
    await say('Yes.', interview[2].question);
    await say('Can you skip this?', interview[3].question);
    await say('I check responses against retrieved sources.', interview[3].followUps[0].text);
    await say('Can we move to the next question?', interview[4].question);
    const beforeStop = x.spoken.length;
    await x.session.run({ userInput: stop }).wait();
    assert.equal(x.spoken.length, beforeStop);
    assert.deepEqual(x.endings.map(e => e.reason), ['student_left']);
    assert.deepEqual(writes, [
      '1/followup:0', '1/probe:1', '1/probe:2', '1/partial', '2/followup:0', '2/partial',
      '3/declined', '4/followup_covered:0', '4/primary_only',
    ]);
    assert.equal(x.model.calls, 9);
    assert.deepEqual(x.misses, []);
    assert.deepEqual(x.failures, []);
  });
}

test('Maya 5 / a recovery, declined exit and corrected answer can still finish normally', async t => {
  const writes: string[] = [];
  const x = await setup(t, [prose, prose, covered, choose('confirm_end'), covered, covered],
    async (id, status) => { writes.push(id + '/' + status); }, undefined, plan);
  for (const userInput of [
    answer, 'I planned the rollout and tested a small batch.', 'Shall we finish?',
    'No.', 'I compared completion time across cohorts.', 'We tested the release with a staging replay.',
  ]) await x.session.run({ userInput }).wait();
  assert.deepEqual(x.endings.map(e => e.reason), ['completed']);
  assert.deepEqual(x.misses, [1, 2]);
  assert.deepEqual(x.failures, []);
  assert.deepEqual(writes, ['1/followup_covered:0', '1/covered', '2/covered']);
  assert.equal(x.spoken.filter(s => s === mandatory).length, 2);
  assert.equal(x.spoken.at(-1), nextQuestion);
});

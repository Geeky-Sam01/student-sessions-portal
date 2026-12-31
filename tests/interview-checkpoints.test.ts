import assert from 'node:assert/strict';
import test from 'node:test';
import { CheckpointTracker } from '../lib/interview-checkpoints';
import { buildInterviewPlan } from '../lib/interview-questions';
import { buildInterviewSystemPrompt } from '../lib/interview-prompt';
import { interviewWrapupReason, parseInterviewPlan, type InterviewPlanCheckpoint } from '../lib/interview';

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

test('legacy follow-ups migrate as mandatory and optional prefixes remain adaptive', () => {
  const plan = parseInterviewPlan({
    version: 1,
    level: 'mid',
    checkpoints: [
      { id: 1, phase: 'behavioral', question: 'First?', followUps: ['Legacy probe?'], required: true },
      { id: 2, phase: 'technical', question: 'Second?', required: true, followUps: [
        { text: 'Mandatory?', required: true },
        { text: 'Optional?', required: false },
        'optional: Prefixed?',
        'required: Explicit?',
      ] },
    ],
  });
  assert.deepEqual(plan?.checkpoints[0].followUps, [{ text: 'Legacy probe?', required: true }]);
  assert.deepEqual(plan?.checkpoints[1].followUps, [
    { text: 'Mandatory?', required: true },
    { text: 'Optional?', required: false },
    { text: 'Prefixed?', required: false },
    { text: 'Explicit?', required: true },
  ]);
});

test('covered answers cannot bypass configured mandatory follow-ups and exact prompts unlock answers', async () => {
  const withFollowUps: InterviewPlanCheckpoint = {
    id: 51,
    phase: 'behavioral',
    question: 'Describe the release.',
    followUps: [
      { text: 'What did you own?', required: true },
      { text: 'What changed?', required: true },
      { text: 'Anything else?', required: false },
    ],
    required: true,
  };
  const second: InterviewPlanCheckpoint = {
    id: 52, phase: 'closing', question: 'Anything else?', followUps: [], required: true,
  };
  const writes: string[] = [];
  const tracker = new CheckpointTracker([withFollowUps, second], {}, async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  assert.equal(tracker.currentPrompt, 'Describe the release.');
  tracker.interviewerSpoke('Describe the release.');
  tracker.candidateSpoke('I improved the pipeline and measured faster deploys.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.deepEqual(writes, ['51:followup_covered:0']);
  assert.equal(tracker.position, 1);
  assert.equal(tracker.currentPrompt, 'What did you own?');
  assert.equal(tracker.pendingFollowUp?.prompt, 'What did you own?');
  assert.equal(tracker.requiredRemaining.length, 2, 'the current checkpoint remains required until its mandatory follow-ups are complete');

  tracker.interviewerSpoke('Tell me more.');
  assert.equal(tracker.awaitingAnswer, false, 'a partial or paraphrased prompt does not unlock an answer');
  tracker.candidateSpoke('I owned the rollout.');
  assert.equal(await tracker.record(1, true), 'no_answer');

  tracker.interviewerSpoke('What did you own?');
  tracker.candidateSpoke('I owned the rollout.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.deepEqual(writes, ['51:followup_covered:0', '51:followup_covered:1']);
  assert.equal(tracker.currentPrompt, 'What changed?');

  const resumed = new CheckpointTracker([withFollowUps, second], { 51: 'followup:1' }, async () => {});
  assert.equal(resumed.position, 1);
  assert.equal(resumed.currentPrompt, 'What changed?');
  const legacy = new CheckpointTracker([withFollowUps], { 51: 'asked:1' }, async () => {});
  assert.equal(legacy.currentPrompt, 'What did you own?', 'legacy probe status resumes at the first mandatory follow-up');

  tracker.interviewerSpoke('What changed?');
  tracker.candidateSpoke('Deployment time fell from ten minutes to four.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.deepEqual(writes, ['51:followup_covered:0', '51:followup_covered:1', '51:covered']);
  assert.equal(tracker.position, 2);
  assert.deepEqual(tracker.requiredRemaining, [second]);
});

test('mandatory follow-ups that remain incomplete fall into bounded adaptive probes without restarting', async () => {
  const checkpoint: InterviewPlanCheckpoint = {
    id: 55,
    phase: 'behavioral',
    question: 'Describe the release.',
    followUps: [{ text: 'What did you own?', required: true }],
    required: true,
  };
  const second: InterviewPlanCheckpoint = {
    id: 56, phase: 'closing', question: 'Anything else?', followUps: [], required: true,
  };
  const statuses: Record<number, string> = {};
  const writes: string[] = [];
  const tracker = new CheckpointTracker([checkpoint, second], statuses, async (id, status) => {
    writes.push(`${id}:${status}`);
    statuses[id] = status;
  });
  tracker.interviewerSpoke('Describe the release.');
  tracker.candidateSpoke('It went fine.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.equal(statuses[55], 'followup_covered:0');

  tracker.interviewerSpoke('What did you own?');
  tracker.candidateSpoke('I helped a bit.');
  assert.equal(await tracker.record(1, false), 'saved');
  assert.equal(statuses[55], 'probe_covered:1');
  assert.equal(tracker.currentPrompt, null, 'adaptive probes are not authored prompts');

  tracker.interviewerSpoke();
  tracker.candidateSpoke('I am still not sure.');
  assert.equal(await tracker.record(1, false), 'saved');
  assert.equal(statuses[55], 'probe_covered:2');

  const resumed = new CheckpointTracker([checkpoint, second], statuses, async (id, status) => {
    writes.push(`${id}:${status}`);
    statuses[id] = status;
  });
  assert.equal(resumed.position, 1);
  assert.equal(resumed.currentPrompt, null);
  resumed.interviewerSpoke();
  resumed.candidateSpoke('I cannot add more.');
  assert.equal(await resumed.record(1, false), 'saved');
  assert.equal(statuses[55], 'not_demonstrated');
  assert.equal(resumed.position, 2);
  assert.deepEqual(writes, ['55:followup_covered:0', '55:probe_covered:1', '55:probe_covered:2', '55:not_demonstrated']);
});

test('optional follow-ups remain adaptive and do not block completion', async () => {
  const checkpoint: InterviewPlanCheckpoint = {
    id: 61,
    phase: 'technical',
    question: 'Describe a fix.',
    followUps: [{ text: 'Optional probe?', required: false }],
    required: true,
  };
  const writes: string[] = [];
  const tracker = new CheckpointTracker([checkpoint, questions[1]], {}, async (id, status) => {
    writes.push(`${id}:${status}`);
  });
  tracker.interviewerSpoke('Describe a fix.');
  tracker.candidateSpoke('I fixed the timeout.');
  assert.equal(await tracker.record(1, true), 'saved');
  assert.deepEqual(writes, ['61:covered']);
  assert.equal(tracker.position, 2);
});

test('declined and not-demonstrated assessments are terminal and satisfy required coverage', async () => {
  const withFollowUp: InterviewPlanCheckpoint = {
    id: 71,
    phase: 'behavioral',
    question: 'Describe a conflict.',
    followUps: [{ text: 'What did you do?', required: true }],
    required: true,
  };
  const second: InterviewPlanCheckpoint = {
    id: 72, phase: 'closing', question: 'Any questions?', followUps: [], required: true,
  };
  const statuses: Record<number, string> = {};
  const tracker = new CheckpointTracker([withFollowUp, second], statuses, async (id, status) => {
    statuses[id] = status;
  });
  tracker.interviewerSpoke('Describe a conflict.');
  tracker.candidateSpoke('I would rather not answer that.');
  assert.equal(await tracker.record(1, false, false, true), 'saved');
  assert.equal(statuses[71], 'declined');
  assert.equal(tracker.position, 2);
  assert.deepEqual(tracker.requiredRemaining, [second]);
  assert.equal(tracker.progress.completed, 1);
  assert.equal(tracker.progress.checkpoints[0], 'declined');
  const resumed = new CheckpointTracker([withFollowUp, second], statuses, async () => {});
  assert.equal(resumed.position, 2);

  const unknown = new CheckpointTracker([withFollowUp, second], {}, async (id, status) => {
    statuses[`unknown:${id}`] = status;
  });
  unknown.interviewerSpoke('Describe a conflict.');
  unknown.candidateSpoke('I do not know how to answer that.');
  assert.equal(await unknown.record(1, false, true), 'saved');
  assert.equal(statuses['unknown:71'], 'not_demonstrated');
  assert.equal(unknown.position, 2, 'an explicit inability ends the assessment without forcing follow-ups');
  assert.deepEqual(unknown.requiredRemaining, [second]);
});

test('prompt labels required and optional follow-ups in order', () => {
  const checkpoint: InterviewPlanCheckpoint = {
    id: 81,
    phase: 'technical',
    question: 'How did you test it?',
    followUps: [
      { text: 'What did you measure?', required: true },
      { text: 'What else?', required: false },
    ],
    required: true,
  };
  const prompt = buildInterviewSystemPrompt({
    level: 'mid',
    plan: { version: 1, level: 'mid', checkpoints: [checkpoint] },
  });
  assert.match(prompt, /Follow-ups: required: What did you measure\? \| optional: What else\?/);
  assert.match(prompt, /Ask configured required follow-ups in order/);
});

test('confusion retires only the current prompt and never turns it into refusal or invented evidence', async () => {
  const plan: InterviewPlanCheckpoint[] = [
    { id: 91, phase: 'technical', question: 'Describe the system.', required: true, followUps: [
      { text: 'How was it tested?', required: true }, { text: 'Who reviewed it?', required: true },
    ] },
    { id: 92, phase: 'closing', question: 'Any questions?', required: true, followUps: [] },
  ];
  const statuses: Record<number, string> = {};
  const persist = async (id: number, status: string) => { statuses[id] = status; };
  const tracker = new CheckpointTracker(plan, statuses, persist);
  tracker.interviewerSpoke(plan[0].question);
  assert.equal(await tracker.retirePrompt(1), 'saved');
  assert.equal(statuses[91], 'followup_unassessed:0');
  assert.equal(tracker.currentPrompt, 'How was it tested?');
  assert.equal(tracker.hasRecordedEvidence, false);
  const resumed = new CheckpointTracker(plan, statuses, persist);
  assert.equal(resumed.currentPrompt, 'How was it tested?');
  resumed.interviewerSpoke('How was it tested?');
  resumed.candidateSpoke('I ran integration tests.');
  assert.equal(await resumed.record(1, true), 'saved');
  assert.equal(statuses[91], 'followup_partial:1');
  resumed.interviewerSpoke('Who reviewed it?');
  resumed.candidateSpoke('A teammate reviewed it.');
  assert.equal(await resumed.record(1, true), 'saved');
  assert.equal(statuses[91], 'partial');
  assert.equal(resumed.position, 2);
});

test('retiring an unanswered prompt saves unassessed and failed writes never advance', async () => {
  let fail = true;
  const statuses: Record<number, string> = {};
  const tracker = new CheckpointTracker(questions, statuses, async (id, status) => {
    if (fail) throw new Error('offline');
    statuses[id] = status;
  });
  tracker.interviewerSpoke(questions[0].question);
  assert.equal(await tracker.retirePrompt(1), 'failed');
  assert.equal(tracker.position, 1);
  fail = false;
  assert.equal(await tracker.retirePrompt(1), 'saved');
  assert.equal(statuses[41], 'unassessed');
  assert.equal(tracker.progress.checkpoints[0], 'unassessed');
  assert.equal(await tracker.retirePrompt(1), 'wrong_question');
});

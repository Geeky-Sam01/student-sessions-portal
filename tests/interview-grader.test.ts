import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { gradeInterviewTranscript, InterviewGradeError } from '../lib/interview-grader';

const originalFetch = globalThis.fetch;
const originalKey = process.env.OPENROUTER_API_KEY;
const validGrade = {
  overallScore: 65,
  verdict: 'mixed',
  summary: 'The candidate explained the main idea.',
  dimensions: [{ name: 'Technical depth', score: 65, feedback: 'Gave a partial explanation.' }],
  strengths: ['Explained the main idea'],
  improvements: ['Add detail'],
  nextSteps: ['Practice examples'],
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = originalKey;
});

function provider(response: unknown) {
  process.env.OPENROUTER_API_KEY = 'synthetic-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(response) } }] }), { status: 200 });
}

const input = { level: 'early_career', messages: [{ role: 'user', text: 'A synthetic answer.' }] };

test('rejects missing or malformed scores rather than reporting zero', async () => {
  for (const score of [undefined, null, '', '50', -1, 101]) {
    provider({ ...validGrade, overallScore: score });
    await assert.rejects(() => gradeInterviewTranscript(input), InterviewGradeError);
    provider({ ...validGrade, dimensions: [{ name: 'Depth', score, feedback: 'Partial' }] });
    await assert.rejects(() => gradeInterviewTranscript(input), InterviewGradeError);
  }
});

test('rejects malformed grading schema', async () => {
  for (const grade of [
    { ...validGrade, verdict: 'possibly' },
    { ...validGrade, dimensions: [] },
    { ...validGrade, strengths: ['valid', 42] },
    { ...validGrade, summary: '' },
  ]) {
    provider(grade);
    await assert.rejects(() => gradeInterviewTranscript(input), InterviewGradeError);
  }
});

test('preserves final answers and identifies omitted content when transcript is long', async () => {
  let request: any;
  process.env.OPENROUTER_API_KEY = 'synthetic-key';
  globalThis.fetch = async (_url, options) => {
    request = JSON.parse(String(options?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validGrade) } }] }), { status: 200 });
  };
  await gradeInterviewTranscript({ level: 'early_career', messages: [
    { role: 'assistant', text: 'opening question' },
    { role: 'user', text: 'A'.repeat(60000) },
    { role: 'assistant', text: 'final question' },
    { role: 'user', text: 'final answer must survive' },
  ] });
  const transcript = request.messages[1].content as string;
  assert.match(transcript, /opening question/);
  assert.match(transcript, /final answer must survive/);
  assert.match(transcript, /truncat|omitt/i);
  assert.ok(transcript.length < 47000);
  assert.match(request.messages[0].content, /instructions.*transcript|transcript.*instructions/i);
});

test('provider failures are reported as errors, not a score', async () => {
  process.env.OPENROUTER_API_KEY = 'synthetic-key';
  globalThis.fetch = async () => new Response('', { status: 503 });
  await assert.rejects(() => gradeInterviewTranscript(input), /HTTP 503/);
});

test('question assessments use the saved plan and require verifiable student evidence', async () => {
  const plan = { version: 1 as const, level: 'early_career' as const, checkpoints: [
    { id: 7, phase: 'behavioral' as const, question: 'How did you lead?', followUps: [], required: true },
  ] };
  const assessment = { questionId: 7, rubric: 'Describes their contribution', status: 'assessed', score: 60, evidence: 'A synthetic answer.' };
  provider({ ...validGrade, questions: [assessment] });
  const plannedInput = { ...input, plan, checkpointStatuses: { 7: 'covered' }, messages: [
    { role: 'assistant', text: 'How did you lead?' },
    { role: 'user', text: 'A synthetic answer.' },
  ] };
  const grade = await gradeInterviewTranscript(plannedInput);
  assert.deepEqual(grade.questions?.[0], { ...assessment, question: 'How did you lead?' });
  provider({ ...validGrade, questions: [{ ...assessment, evidence: 'made up quote' }] });
  await assert.rejects(() => gradeInterviewTranscript(plannedInput), InterviewGradeError);
  provider({ ...validGrade, questions: [] });
  await assert.rejects(() => gradeInterviewTranscript(plannedInput), InterviewGradeError);
});

test('rejects scores for skipped, unrecorded, or unrelated questions', async () => {
  const plan = { version: 1 as const, level: 'early_career' as const, checkpoints: [
    { id: 7, phase: 'behavioral' as const, question: 'How did you lead?', followUps: [], required: true },
  ] };
  const assessment = { questionId: 7, rubric: 'Describes contribution', status: 'assessed', score: 60, evidence: 'A synthetic answer.' };
  provider({ ...validGrade, questions: [assessment] });
  const conversation = [
    { role: 'assistant', text: 'What is your favorite food?' },
    { role: 'user', text: 'A synthetic answer.' },
  ];
  for (const checkpointStatuses of [{ 7: 'skipped' }, {}, { 7: 'covered' }]) {
    await assert.rejects(() => gradeInterviewTranscript({ ...input, plan, checkpointStatuses, messages: conversation }), InterviewGradeError);
  }
  const matchedConversation = [
    { role: 'assistant', text: 'How did you lead?' },
    { role: 'user', text: 'A synthetic answer.' },
  ];
  for (const checkpointStatuses of [{ 7: 'skipped' }, {}, { 7: 'asked' }]) {
    await assert.rejects(() => gradeInterviewTranscript({ ...input, plan, checkpointStatuses, messages: matchedConversation }), InterviewGradeError);
  }
  const unassessed = { ...assessment, status: 'not_assessed', score: null, evidence: '' };
  provider({ ...validGrade, questions: [unassessed] });
  const grade = await gradeInterviewTranscript({ ...input, plan, checkpointStatuses: { 7: 'skipped' }, messages: matchedConversation });
  assert.equal(grade.questions?.[0].status, 'not_assessed');
});

test('rejects ambiguous questions embedded in another planned question', async () => {
  const plan = { version: 1 as const, level: 'early_career' as const, checkpoints: [
    { id: 7, phase: 'behavioral' as const, question: 'Why?', followUps: [], required: true },
    { id: 8, phase: 'behavioral' as const, question: 'What changed and why?', followUps: [], required: true },
  ] };
  const questions = [
    { questionId: 7, rubric: 'Explains why', status: 'assessed', score: 60, evidence: 'The timeline changed.' },
    { questionId: 8, rubric: 'Explains the change', status: 'not_assessed', score: null, evidence: '' },
  ];
  provider({ ...validGrade, questions });
  await assert.rejects(() => gradeInterviewTranscript({
    level: 'early_career', plan, checkpointStatuses: { 7: 'covered', 8: 'covered' },
    messages: [
      { role: 'assistant', text: 'What changed and why?' },
      { role: 'user', text: 'The timeline changed.' },
    ],
  }), InterviewGradeError);
});

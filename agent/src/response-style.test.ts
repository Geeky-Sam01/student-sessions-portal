import assert from 'node:assert/strict';
import test from 'node:test';
import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { buildInterviewSystemPrompt } from '../../lib/interview-prompt';
import { buildDecisionOpening, InterviewResponseStyle } from './response-style';

const checkpoint: InterviewPlanCheckpoint = {
  id: 51,
  phase: 'technical',
  question: 'How did you improve the release process?',
  followUps: [
    { text: 'What was your role?', required: false },
    { text: 'What impact did you measure?', required: false },
  ],
  required: true,
};

test('focuses on missing details and plays each follow-up before returning to the approved question', () => {
  const style = new InterviewResponseStyle();
  style.questionPlayed(checkpoint, checkpoint.question);

  const outcome = style.followUp(checkpoint, 'outcome');
  assert.equal(outcome, checkpoint.followUps[1].text);
  assert.equal(style.followUp(checkpoint, 'outcome'), outcome, 'an unplayed prompt remains available');
  style.questionPlayed(checkpoint, outcome);

  const contribution = style.followUp(checkpoint, 'outcome');
  assert.equal(contribution, checkpoint.followUps[0].text);
  style.questionPlayed(checkpoint, contribution);

  const clarification = style.followUp(checkpoint, 'outcome');
  assert.equal(clarification, 'What was one observable result?');
  style.questionPlayed(checkpoint, clarification);
  assert.equal(style.followUp(checkpoint, 'contribution'), checkpoint.question);
  assert.equal(style.followUp({ ...checkpoint, id: 52 }), checkpoint.followUps[0].text);
});

test('deterministic opening retains the student disclosure and the exact approved question suffix', () => {
  const opening = buildDecisionOpening('Júlia Chen', 1800, checkpoint.question);
  assert.match(opening, /^Hi Júlia Chen\. I'm Maya, your AI interviewer\./u);
  assert.match(opening, /about 30 minutes/);
  assert.match(opening, /Your spoken answers will be transcribed and stored so the team can review them\./);
  assert.ok(opening.endsWith(checkpoint.question));
});

test('decision wrap-up prompt follows platform cues without naming reference checkpoint tools', () => {
  const options = { level: 'mid', plan: { version: 1 as const, level: 'mid' as const, checkpoints: [checkpoint] } };
  const reference = buildInterviewSystemPrompt(options);
  assert.match(reference, /record_checkpoint/);
  assert.match(reference, /skip_checkpoint/);
  assert.match(reference, /end_interview/);

  const decision = buildInterviewSystemPrompt({ ...options, flow: 'decision' });
  assert.match(decision, /wrap-up cue, say a short goodbye/);
  assert.doesNotMatch(decision, /record_checkpoint|skip_checkpoint|end_interview|finish_interview|decide_checkpoint/);
});

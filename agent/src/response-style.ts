import type { InterviewPlanCheckpoint } from '../../lib/interview';
import { INTERVIEWER_NAME, sanitizeCandidateName } from '../../lib/interview-prompt';

type MissingDetail = 'contribution' | 'method' | 'reason' | 'outcome' | 'example';

const detailWords: Record<MissingDetail, RegExp> = {
  contribution: /\b(you personally|your role|own(?:ed)?|contribut(?:e|ed|ion))\b/i,
  method: /\b(how|method|steps|process|approach)\b/i,
  reason: /\b(why|reason|trade[- ]?off|decide|choose)\b/i,
  outcome: /\b(result|outcome|impact|measure|changed)\b/i,
  example: /\b(example|instance|specific|concrete)\b/i,
};

const clarifications: Record<MissingDetail, string> = {
  contribution: 'What was one thing you personally did?',
  method: 'What was one specific step you took?',
  reason: 'What was the main reason for that choice?',
  outcome: 'What was one observable result?',
  example: 'Could you give one concrete example?',
};

function spokenLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function buildDecisionOpening(candidateName: string, maxSeconds: number, question: string): string {
  const name = sanitizeCandidateName(candidateName);
  const minutes = Math.max(1, Math.round(maxSeconds / 60));
  return [
    name ? `Hi ${name}.` : 'Hi.',
    `I'm ${INTERVIEWER_NAME}, your AI interviewer.`,
    `This mock interview will take about ${minutes} minutes.`,
    'Your spoken answers will be transcribed and stored so the team can review them.',
    spokenLine(question),
  ].filter(Boolean).join(' ');
}

/** Tracks the fully spoken prompts for the active checkpoint. */
export class InterviewResponseStyle {
  private checkpointId?: number;
  private readonly played = new Set<string>();

  questionPlayed(checkpoint: InterviewPlanCheckpoint, text: string): void {
    this.selectCheckpoint(checkpoint.id);
    this.played.add(spokenLine(text));
  }

  followUp(checkpoint: InterviewPlanCheckpoint, missingDetail?: MissingDetail): string {
    this.selectCheckpoint(checkpoint.id);
    const unused = checkpoint.followUps
      .filter((followUp) => !followUp.required)
      .map((followUp) => spokenLine(followUp.text))
      .filter((text) => text && !this.played.has(text));
    const focused = missingDetail && unused.find((text) => detailWords[missingDetail].test(text));
    if (focused || unused.length) return focused || unused[0];

    const clarification = clarifications[missingDetail ?? 'example'];
    const alreadyClarified = Object.values(clarifications).some((text) => this.played.has(text));
    return alreadyClarified ? spokenLine(checkpoint.question) : clarification;
  }

  private selectCheckpoint(checkpointId: number): void {
    if (this.checkpointId === checkpointId) return;
    this.checkpointId = checkpointId;
    this.played.clear();
  }
}

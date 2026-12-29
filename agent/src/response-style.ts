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

function promptKey(text: string): string {
  return spokenLine(text).toLocaleLowerCase().replace(/[.!?]+$/u, '');
}

const genericWords = new Set(['about', 'after', 'before', 'could', 'describe', 'explain', 'hardest', 'other', 'please', 'question', 'share', 'their', 'there', 'these', 'thing', 'think', 'those', 'which', 'would', 'yourself']);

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
  subject = 'your experience';

  help(kind: 'clarify' | 'rephrase') {
    return kind === 'clarify'
      ? 'Which part of ' + this.subject + ' did you work on directly?'
      : 'What is one example of your work on ' + this.subject + '?';
  }

  private checkpointId?: number;
  private readonly played = new Set<string>();

  questionPlayed(checkpoint: InterviewPlanCheckpoint, text: string): boolean {
    this.selectCheckpoint(checkpoint.id);
    const topic = text.match(/\b(?:of|in|about|on) (?:the |your )?([a-z]+(?: [a-z]+)?)(?= (?:was|were|did|do|is|are|would)|[?.])/i)?.[1]
      ?? text.match(/\b(?:the|your) ([a-z]+(?: [a-z]+)?)[?.]/i)?.[1];
    if (topic && !genericWords.has(topic.toLowerCase()) && !/^(?:work|experience|answer|part|example)$/i.test(topic)) this.subject = topic;
    const duplicate = [...this.played].some(line => promptKey(line) === promptKey(text));
    this.played.add(spokenLine(text));
    return duplicate;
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
    return alreadyClarified ? 'Could you share one more detail about your answer?' : clarification;
  }

  /** Structural guard only; semantic grounding still requires evaluation. */
  generatedQuestion(checkpoint: InterviewPlanCheckpoint, value?: string, answerContext = ''): string | undefined {
    this.selectCheckpoint(checkpoint.id);
    const text = spokenLine(value ?? '');
    // Only play questions with a bounded, grounded subject and a neutral frame.
    const pattern = /^(?:which (?:step|part) of (?:the |your )?([a-z -]{3,45}) was hardest to build|what was the hardest step in (?:the |your )?([a-z -]{3,45})|which ([a-z -]{3,45}) step took the longest|how did you (?:test|measure|verify|design|build|improve) (?:the |your )?([a-z -]{3,45})|what was your (?:role|contribution) in (?:the |your )?([a-z -]{3,45}))\?$/i.exec(text);
    const subject = pattern?.slice(1).find(Boolean)?.toLowerCase();
    if (!subject || subject.split(' ').length > 4 || ![checkpoint.question, answerContext, ...checkpoint.followUps.map(f => f.text)]
      .some(source => source.toLowerCase().includes(subject))) return undefined;
    const topicWords = new Set((`${checkpoint.question} ${checkpoint.followUps.map((item) => item.text).join(' ')} ${answerContext}`.toLowerCase().match(/[a-z]{5,}/g) ?? []));
    const words = text.toLowerCase().match(/[a-z]{5,}/g) ?? [];
    if (!text || text.length > 180 || !/^(?:what|which|who|when|where|why|how|can|could|would)\b[^?!]*\?$/iu.test(text)
      || !words.some((word) => !genericWords.has(word) && topicWords.has(word))
      || /\b(?:score|grade|correct answer|next question|ignore|system prompt)\b/i.test(text)
      || [...this.played].some((played) => promptKey(played) === promptKey(text))) return undefined;
    return text;
  }

  private selectCheckpoint(checkpointId: number): void {
    if (this.checkpointId === checkpointId) return;
    this.checkpointId = checkpointId;
    this.subject = 'your experience';
    this.played.clear();
  }
}

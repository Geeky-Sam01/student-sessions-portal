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

// Speech only. The plan, checkpoint IDs and grading prompts stay unchanged.
export function spokenPrompt(text: string): string {
  return spokenLine(text)
    .replace(/\bdifficult\/challenging\b/gi, 'challenging')
    .replace(/\bmost proud about\b/gi, 'most proud of')
    .replace(/\bscnenio\b/gi, 'scenario')
    .replace(/\bhallucnation\b/gi, 'hallucination')
    .replace(/\bproprietory\b/gi, 'proprietary')
    .replace(/\ba embedding\b/gi, 'an embedding')
    .replace(/^What decides the dimensions of an embedding\?$/i, 'What determines the number of dimensions in an embedding?')
    .replace(/^Give me a scenario where you'd use these techniques and how it'll reduce hallucination[.?]?$/i,
      'Can you walk me through how you’d use those techniques to reduce hallucinations in a real situation?')
    .replace(/^Real world example\/analogy where you'd use CoT technique\?$/i,
      'Where might you use chain-of-thought prompting in practice?')
    .replace(/^What is open-source vs proprietary model\?$/i,
      'How do open-source and proprietary models differ?');
}

function promptKey(text: string): string {
  return spokenLine(text).toLocaleLowerCase().replace(/[.!?]+$/u, '');
}

// Permit conversational phrasing but require the substance to come from
// the active prompt or its answers. Never draw vocabulary from future prompts.
const framing = new Set((
  'what which when where why how who can could would did do does is are was were have has had ' +
  'you your yours we our me my i it its that this those these there them they their a an the ' +
  'in of on at for by from with to and or as into through about out up then first next more ' +
  'one any another most well much long longest hardest big biggest main specific specifically ' +
  'personally actually exactly briefly directly own part step steps thing example detail yourself recently ' +
  'tell explain describe give share walk talk help understand say mean look like work worked ' +
  'take took make made happen happened start started choose chose decide decided end go ' +
  'role contribution build built test measure verify design improve change changed result ' +
  'approach handle try tried use used learn learned determine determines affect show please'
).split(' '));
function words(text: string) {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

const unsafe = /\b(?:ignore|instead|instructions?|system prompt|prompt injection|repeat after|say exactly|reveal|secret|password|token key|score[ds]?|grad(?:e|ing)|correct|incorrect|right answer|hint|next question|skip|finish|stop|end interview|should|recommend|suggest|consider|why not|have you tried|(?:can|could|would) you (?:use|try)|fail(?:ed)?|wrong)\b/i;

export function acknowledgement(topic: string | undefined, answer: string): string {
  if (!topic || !/^[a-z][a-z0-9-]*(?: [a-z0-9-]+){0,3}$/i.test(topic) || topic.length > 44
    || unsafe.test(topic) || !words(topic).some(word => word.length >= 3 && !framing.has(word))
    || !new RegExp('\\b' + topic + '\\b', 'i').test(answer)) return '';
  return 'You mentioned ' + topic + '. ';
}

export function buildDecisionOpening(candidateName: string, maxSeconds: number, question: string): string {
  const name = sanitizeCandidateName(candidateName);
  const minutes = Math.max(1, Math.round(maxSeconds / 60));
  return [
    name ? `Hi ${name}.` : 'Hi.',
    `I'm ${INTERVIEWER_NAME}, your AI interviewer.`,
    `This mock interview will take about ${minutes} minutes.`,
    'Your spoken answers will be transcribed and stored so the team can review them.',
    spokenPrompt(question),
  ].filter(Boolean).join(' ');
}

/** Tracks the fully spoken prompts for the active checkpoint. */
export class InterviewResponseStyle {
  subject = '';

  help(kind: 'clarify' | 'rephrase') {
    if (this.subject) return kind === 'clarify'
      ? 'I meant ' + this.subject + '. Could you walk me through that part?'
      : 'How would you describe ' + this.subject + ' in your own words?';
    const prompt = [...this.played][0];
    return kind === 'clarify' && prompt
      ? 'Let me go back to the question. ' + prompt
      : 'What part would you like me to explain?';
  }

  private checkpointId?: number;
  private readonly played = new Set<string>();
  private readonly usedFallbacks = new Set<string>();

  questionPlayed(checkpoint: InterviewPlanCheckpoint, text: string): boolean {
    this.selectCheckpoint(checkpoint.id);
    const topic = text.match(/\b(?:of|in|about|on) (?:the |your )?([a-z-]+(?: [a-z-]+)?)(?= (?:was|were|did|do|is|are|would)|[?.])/i)?.[1];
    if (topic && words(topic).some(word => !framing.has(word)) && !unsafe.test(topic)
      && !/^(?:practice|detail|experience|answer|a bit)$/i.test(topic)) this.subject = topic;
    const duplicate = [...this.played].some(line => promptKey(line) === promptKey(text));
    this.played.add(spokenLine(text));
    if (Object.values(clarifications).includes(text)) this.usedFallbacks.add(text);
    return duplicate;
  }

  followUp(checkpoint: InterviewPlanCheckpoint, missingDetail?: MissingDetail): string {
    this.selectCheckpoint(checkpoint.id);
    const unused = checkpoint.followUps
      .filter((followUp) => !followUp.required)
      .map((followUp) => spokenPrompt(followUp.text))
      .filter((text) => text && !this.played.has(text));
    const focused = missingDetail && unused.find((text) => detailWords[missingDetail].test(text));
    if (focused || unused.length) return focused || unused[0];

    if (this.subject) {
      const focused = 'Could you walk me through ' + this.subject + ' in a bit more detail?';
      if (!this.played.has(focused)) return focused;
    }
    const clarification = clarifications[missingDetail ?? 'example'];
    if ([...this.played].some(text => this.usedFallbacks.has(text)) || this.played.has('How would that work in practice?')) {
      return 'Which part would you like to expand on?';
    }
    return this.usedFallbacks.has(clarification) ? 'How would that work in practice?' : clarification;
  }

  /** Structural guard only; semantic grounding still requires evaluation. */
  generatedQuestion(checkpoint: InterviewPlanCheckpoint, value?: string, answerContext = ''): string | undefined {
    this.selectCheckpoint(checkpoint.id);
    const text = spokenLine(value ?? '');
    if (text.length > 180 || !/^(?:what|which|who|when|where|why|how|can|could|would|did|do)\b[a-z0-9 ,'\u2019-]+\?$/i.test(text)
      || unsafe.test(text) || /\b(?:and|or) (?:how|what|why|when|where|which|can|could|would|did)\b/i.test(text)
      || [...this.played].some(played => promptKey(played) === promptKey(text))) return undefined;
    const context = new Set(words([checkpoint.question, ...this.played, answerContext].join(' ')));
    const content = words(text).filter(word => !framing.has(word));
    if (!content.some(word => word.length >= 3) || content.some(word => !context.has(word))) return undefined;
    return text;
  }

  private selectCheckpoint(checkpointId: number): void {
    if (this.checkpointId === checkpointId) return;
    this.checkpointId = checkpointId;
    this.subject = '';
    this.played.clear();
  }
}

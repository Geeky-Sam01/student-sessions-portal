import type {
  InterviewCheckpointProgress,
  InterviewCheckpointStatus,
  InterviewPlanCheckpoint,
} from './interview';

export type CheckpointSaveResult = 'saved' | 'busy' | 'wrong_question' | 'no_answer' | 'acknowledgement' | 'required' | 'failed';
type Persist = (id: number, status: InterviewCheckpointStatus) => Promise<void>;

type Stage =
  | { kind: 'primary'; prompt: string }
  | { kind: 'followup'; index: number; prompt: string }
  | { kind: 'probe'; probes: number };

const TERMINAL = new Set<InterviewCheckpointStatus>(['covered', 'not_demonstrated', 'declined', 'skipped']);
const ASSESSED = new Set<InterviewCheckpointStatus>(['covered', 'not_demonstrated', 'declined']);

function requiredFollowUps(checkpoint: InterviewPlanCheckpoint) {
  return checkpoint.followUps.filter((item) => item.required);
}

function stageFor(checkpoint: InterviewPlanCheckpoint, rawStatus: string): Stage {
  const required = requiredFollowUps(checkpoint);
  const match = /^followup:(\d+)$/.exec(rawStatus);
  if (match) {
    const index = Number(match[1]);
    if (index >= 0 && index < required.length) {
      return { kind: 'followup', index, prompt: required[index].text };
    }
    // Legacy or malformed progression: resume from the next outstanding mandatory follow-up.
    if (required.length) return { kind: 'followup', index: 0, prompt: required[0].text };
  }
  const probeMatch = /^probe:([12])$/.exec(rawStatus);
  if (probeMatch) return { kind: 'probe', probes: Number(probeMatch[1]) };
  if (required.length) {
    if (rawStatus === 'asked' || rawStatus === '') return { kind: 'primary', prompt: checkpoint.question };
    // Legacy probe rows predate mandatory follow-ups; require configured probes before advancing.
    return { kind: 'followup', index: 0, prompt: required[0].text };
  }
  if (rawStatus === 'asked:1') return { kind: 'probe', probes: 1 };
  if (rawStatus === 'asked:2') return { kind: 'probe', probes: 2 };
  return { kind: 'primary', prompt: checkpoint.question };
}

/** Tracks committed turns and advances only after checkpoint progress is saved. */
export class CheckpointTracker {
  private index = 0;
  private asked = false;
  private turn = 0;
  private consumedTurn = 0;
  private lastTurn = '';
  private writing = false;

  constructor(
    private readonly checkpoints: InterviewPlanCheckpoint[],
    private readonly statuses: Record<number, string>,
    private readonly persist: Persist,
  ) {}

  get current(): InterviewPlanCheckpoint | null {
    while (this.index < this.checkpoints.length && TERMINAL.has(this.statuses[this.checkpoints[this.index].id] as InterviewCheckpointStatus)) {
      this.index++;
    }
    return this.checkpoints[this.index] ?? null;
  }

  get position(): number {
    this.current;
    return this.index + 1;
  }

  get requiredRemaining(): InterviewPlanCheckpoint[] {
    return this.checkpoints.filter((item) => item.required && !ASSESSED.has(this.statuses[item.id] as InterviewCheckpointStatus));
  }

  get progress(): InterviewCheckpointProgress {
    const current = this.current;
    return {
      total: this.checkpoints.length,
      completed: this.checkpoints.filter((item) => ASSESSED.has(this.statuses[item.id] as InterviewCheckpointStatus)).length,
      current: current ? this.index + 1 : null,
      checkpoints: this.checkpoints.map((item, index) => {
        const status = this.statuses[item.id] as InterviewCheckpointStatus | undefined;
        if (status && ASSESSED.has(status)) return 'covered';
        if (status === 'skipped') return 'skipped';
        return index === this.index ? 'current' : 'upcoming';
      }),
    };
  }

  get isWriting(): boolean { return this.writing; }
  get awaitingAnswer(): boolean { return this.asked; }
  get hasFreshAnswer(): boolean { return this.asked && this.turn > this.consumedTurn; }

  /** The exact prompt the worker must play next when it is authored text; null for adaptive probes. */
  get currentPrompt(): string | null {
    const current = this.current;
    if (!current) return null;
    const stage = stageFor(current, this.statuses[current.id] ?? '');
    return stage.kind === 'probe' ? null : stage.prompt;
  }

  /** Present when the next turn is a configured mandatory follow-up. */
  get pendingFollowUp(): { index: number; total: number; prompt: string } | null {
    const current = this.current;
    if (!current) return null;
    const stage = stageFor(current, this.statuses[current.id] ?? '');
    if (stage.kind !== 'followup') return null;
    return { index: stage.index + 1, total: requiredFollowUps(current).length, prompt: stage.prompt };
  }

  /** True when a configured mandatory follow-up has already consumed at least one previous turn. */
  get awaitingMandatoryFollowUp(): boolean {
    const current = this.current;
    if (!current) return false;
    return /^followup:\d+$/.test(this.statuses[current.id] ?? '');
  }

  /**
   * Marks the current prompt as fully played. When spoken text is supplied for an authored
   * primary or mandatory follow-up prompt, it must contain that exact prompt before answers count.
   */
  interviewerSpoke(spokenText?: string): void {
    const current = this.current;
    if (!current) return;
    if (spokenText !== undefined) {
      const stage = stageFor(current, this.statuses[current.id] ?? '');
      if (stage.kind !== 'probe') {
        const expected = stage.prompt.replace(/\s+/g, ' ').trim().toLowerCase();
        const actual = spokenText.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!expected || !actual.includes(expected)) return;
      }
    }
    this.asked = true;
  }

  candidateSpoke(text: string): void {
    if (this.current && this.asked) {
      this.turn++;
      this.lastTurn = text;
    }
  }

  async record(position: number, covered: boolean, notDemonstrated = false, declined = false): Promise<CheckpointSaveResult> {
    const current = this.current;
    const currentPosition = this.position;
    if (this.writing) return 'busy';
    if (!current || position !== currentPosition) return 'wrong_question';
    if (!this.hasFreshAnswer) return 'no_answer';
    if (/^(?:yes|yeah|yep|no|nope|ok|okay|hmm|hm|uh|um|sure)[.!?,\s]*$/iu.test(this.lastTurn.trim())) {
      return 'acknowledgement';
    }
    const observedTurn = this.turn;
    this.writing = true;
    try {
      const previous = this.statuses[current.id] ?? 'asked';
      const stage = stageFor(current, previous);
      let status: InterviewCheckpointStatus;
      let complete = false;

      if (declined) {
        // An explicit refusal is terminal and must not be extended with configured probes.
        status = 'declined';
        complete = true;
      } else if (notDemonstrated) {
        // Explicit inability is an assessment outcome, distinct from refusal and from a
        // substantive incorrect answer (which is recorded as covered).
        status = 'not_demonstrated';
        complete = true;
      } else if (stage.kind === 'primary') {
        const required = requiredFollowUps(current);
        if (required.length) {
          status = 'followup:0';
        } else if (covered) {
          status = 'covered';
          complete = true;
        } else {
          status = 'asked:1';
        }
      } else if (stage.kind === 'followup') {
        const required = requiredFollowUps(current);
        if (stage.index + 1 < required.length) {
          status = `followup:${stage.index + 1}`;
        } else if (covered) {
          status = 'covered';
          complete = true;
        } else {
          status = 'probe:1';
        }
      } else if (covered) {
        status = 'covered';
        complete = true;
      } else if (stage.probes >= 2) {
        status = 'not_demonstrated';
        complete = true;
      } else if (requiredFollowUps(current).length) {
        status = 'probe:2';
      } else {
        status = 'asked:2';
      }

      await this.persist(current.id, status);
      this.statuses[current.id] = status;
      this.consumedTurn = Math.max(this.consumedTurn, observedTurn);
      if (complete) {
        this.index++;
        this.asked = false;
        this.consumedTurn = this.turn;
      } else {
        this.asked = false;
      }
    } catch {
      return 'failed';
    } finally {
      this.writing = false;
    }
    return 'saved';
  }

  async skip(position: number): Promise<CheckpointSaveResult> {
    const current = this.current;
    if (this.writing) return 'busy';
    if (!current || position !== this.position) return 'wrong_question';
    if (current.required) return 'required';
    if (!this.hasFreshAnswer) return 'no_answer';
    this.writing = true;
    try {
      await this.persist(current.id, 'skipped');
      this.statuses[current.id] = 'skipped';
      this.index++;
      this.asked = false;
      this.consumedTurn = this.turn;
    } catch {
      return 'failed';
    } finally {
      this.writing = false;
    }
    return 'saved';
  }
}

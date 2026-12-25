import type { InterviewCheckpointProgress, InterviewPlanCheckpoint } from './interview';

type Status = 'asked' | 'asked:1' | 'asked:2' | 'covered' | 'not_demonstrated' | 'skipped';
export type CheckpointSaveResult = 'saved' | 'busy' | 'wrong_question' | 'no_answer' | 'acknowledgement' | 'required' | 'failed';
type Persist = (id: number, status: Status) => Promise<void>;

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
    while (this.index < this.checkpoints.length && ['covered', 'not_demonstrated', 'skipped'].includes(this.statuses[this.checkpoints[this.index].id])) {
      this.index++;
    }
    return this.checkpoints[this.index] ?? null;
  }

  get position(): number {
    this.current;
    return this.index + 1;
  }

  get requiredRemaining(): InterviewPlanCheckpoint[] {
    return this.checkpoints.filter((item) => item.required && !['covered', 'not_demonstrated'].includes(this.statuses[item.id]));
  }

  get progress(): InterviewCheckpointProgress {
    const current = this.current;
    return {
      total: this.checkpoints.length,
      completed: this.checkpoints.filter((item) => ['covered', 'not_demonstrated'].includes(this.statuses[item.id])).length,
      current: current ? this.index + 1 : null,
      checkpoints: this.checkpoints.map((item, index) => {
        const status = this.statuses[item.id];
        if (status === 'covered' || status === 'not_demonstrated') return 'covered';
        if (status === 'skipped') return 'skipped';
        return index === this.index ? 'current' : 'upcoming';
      }),
    };
  }

  get isWriting(): boolean { return this.writing; }
  get awaitingAnswer(): boolean { return this.asked; }
  get hasFreshAnswer(): boolean { return this.asked && this.turn > this.consumedTurn; }

  interviewerSpoke(): void {
    if (this.current) {
      this.asked = true;
    }
  }
  candidateSpoke(text: string): void {
    if (this.current && this.asked) {
      this.turn++;
      this.lastTurn = text;
    }
  }

  async record(position: number, covered: boolean, notDemonstrated = false): Promise<CheckpointSaveResult> {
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
      const previous = this.statuses[current.id];
      const probes = previous === 'asked:2' ? 2 : previous === 'asked:1' ? 1 : 0;
      let status: Status;
      if (covered) status = 'covered';
      else if (notDemonstrated || probes >= 2) status = 'not_demonstrated';
      else status = probes === 0 ? 'asked:1' : 'asked:2';
      await this.persist(current.id, status);
      this.statuses[current.id] = status;
      this.consumedTurn = Math.max(this.consumedTurn, observedTurn);
      if (status === 'covered' || status === 'not_demonstrated') {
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

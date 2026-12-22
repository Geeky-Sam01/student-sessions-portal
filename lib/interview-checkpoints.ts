import type { InterviewCheckpointProgress, InterviewPlanCheckpoint } from './interview';

type Status = 'asked' | 'covered' | 'skipped';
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
    while (this.index < this.checkpoints.length && ['covered', 'skipped'].includes(this.statuses[this.checkpoints[this.index].id])) {
      this.index++;
    }
    return this.checkpoints[this.index] ?? null;
  }

  get position(): number {
    this.current;
    return this.index + 1;
  }

  get requiredRemaining(): InterviewPlanCheckpoint[] {
    return this.checkpoints.filter((item) => item.required && this.statuses[item.id] !== 'covered');
  }

  get progress(): InterviewCheckpointProgress {
    const current = this.current;
    return {
      total: this.checkpoints.length,
      completed: this.checkpoints.filter((item) => this.statuses[item.id] === 'covered').length,
      current: current ? this.index + 1 : null,
      checkpoints: this.checkpoints.map((item, index) => {
        const status = this.statuses[item.id];
        if (status === 'covered') return 'covered';
        if (status === 'skipped') return 'skipped';
        return index === this.index ? 'current' : 'upcoming';
      }),
    };
  }

  get isWriting(): boolean { return this.writing; }

  interviewerSpoke(): void {
    if (this.current) {
      this.asked = true;
      this.consumedTurn = this.turn;
    }
  }
  candidateSpoke(text: string): void {
    if (this.current && this.asked) {
      this.turn++;
      this.lastTurn = text;
    }
  }

  async record(position: number, covered: boolean): Promise<string> {
    const current = this.current;
    const currentPosition = this.position;
    if (this.writing) return 'Checkpoint progress is being saved. Wait before recording it again.';
    if (!current || position !== currentPosition) return `That is not the current checkpoint. Stay on checkpoint ${currentPosition}: ${current?.question ?? 'the remaining questions'}.`;
    if (!this.asked || this.turn <= this.consumedTurn) return `Wait for a new candidate answer to checkpoint ${currentPosition} before recording it.`;
    if (covered && /^(?:yes|yeah|yep|no|nope|ok|okay|hmm|hm|uh|um|sure)[.!?,\s]*$/iu.test(this.lastTurn.trim())) {
      return `That acknowledgement alone does not cover checkpoint ${currentPosition}. Ask a focused follow-up.`;
    }
    const observedTurn = this.turn;
    this.writing = true;
    try {
      await this.persist(current.id, covered ? 'covered' : 'asked');
      this.statuses[current.id] = covered ? 'covered' : 'asked';
      this.consumedTurn = Math.max(this.consumedTurn, observedTurn);
      if (covered) {
        this.index++;
        this.asked = false;
        this.consumedTurn = this.turn;
      } else {
        this.asked = false;
      }
    } catch {
      return 'Checkpoint progress could not be saved. Stay on this question and retry recording it.';
    } finally {
      this.writing = false;
    }
    if (!covered) return `Noted. Ask one focused follow-up on checkpoint ${currentPosition}, then record it after the candidate answers.`;
    const next = this.current;
    return next
      ? `Checkpoint ${currentPosition} recorded. Continue with checkpoint ${this.position}: ${next.question}`
      : 'All checkpoints are covered or skipped. If you have not asked your closing question yet, ask it now, then use end_interview with outcome "completed".';
  }

  async skip(position: number): Promise<string> {
    const current = this.current;
    if (this.writing) return 'Checkpoint progress is being saved. Wait before skipping.';
    if (!current || position !== this.position) return 'Only the current checkpoint may be skipped.';
    if (current.required) return 'This checkpoint is required and cannot be skipped.';
    this.writing = true;
    try {
      await this.persist(current.id, 'skipped');
      this.statuses[current.id] = 'skipped';
      this.index++;
      this.asked = false;
      this.consumedTurn = this.turn;
    } catch {
      return 'Checkpoint progress could not be saved. Stay on this question and retry skipping it.';
    } finally {
      this.writing = false;
    }
    const next = this.current;
    return next ? `Optional checkpoint skipped. Continue with checkpoint ${this.position}: ${next.question}` : 'No checkpoints remain. Ask your closing question, then use end_interview with outcome "completed".';
  }
}

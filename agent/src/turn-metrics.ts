import {
  AgentSessionEventTypes,
  type AgentSession,
  type MetricsCollectedEvent,
  type SpeechHandle,
} from '@livekit/agents';

type SpeechKind = 'candidate' | 'greeting' | 'silence_prompt' | 'wrap_up' | 'goodbye' | 'other';
type ReplyOutcome = 'played' | 'interrupted' | 'cancelled' | 'unspoken' | 'error';
type AttemptOutcome = 'valid' | 'invalid' | 'error' | 'cancelled';

type DecisionAttempt = {
  attempt: number;
  startedAt: number;
  firstTokenAt?: number;
  finishedAt?: number;
  outcome?: AttemptOutcome;
};

type RequestSpan = { startedAt: number; firstAt?: number; cancelled: boolean };
type ObservedAnswer = { speechEndAt?: number; transcriptFinalAt?: number; resumedPauses: number };
type Trace = ObservedAnswer & {
  kind: SpeechKind;
  turn?: number;
  speechId?: string;
  confirmedAt?: number;
  candidateSpeechEndSource?: 'sdk_eou' | 'user_state';
  confirmSource?: 'sdk_eou' | 'worker_hook';
  model: RequestSpan[];
  tts: RequestSpan[];
  decision: DecisionAttempt[];
  save?: { startedAt: number; finishedAt?: number; saved?: boolean };
};

export type TurnTiming = {
  kind: SpeechKind;
  turn?: number;
  speechId?: string;
  outcome: ReplyOutcome;
  resumedPauses: number;
  candidateSpeechEndSource?: Trace['candidateSpeechEndSource'];
  confirmSource?: Trace['confirmSource'];
  speechEndToTranscriptFinalMs?: number;
  speechEndToConfirmMs?: number;
  speechEndToWorkerSpeechMs?: number;
  confirmToWorkerSpeechMs?: number;
  confirmToProviderStartMs?: number;
  modelRequests: { firstTokenMs?: number; cancelled: boolean }[];
  decisionAttempts: { attempt: number; firstTokenMs?: number; durationMs?: number; outcome: AttemptOutcome }[];
  confirmToValidatedDecisionMs?: number;
  confirmToSaveStartMs?: number;
  checkpointSaveMs?: number;
  checkpointSaved?: boolean;
  confirmToTtsStartMs?: number;
  ttsFirstAudioMs?: number;
  ttsRequests: number;
  missing: string[];
};

function duration(start?: number, end?: number): number | undefined {
  return start !== undefined && end !== undefined && end >= start
    ? Math.round(end - start)
    : undefined;
}

function emptyTrace(kind: SpeechKind): Trace {
  return { kind, resumedPauses: 0, model: [], tts: [], decision: [] };
}

/** Session-local timing. Never retains message text, audio, or provider request IDs. */
export class TurnMetrics {
  private candidate: ObservedAnswer = { resumedPauses: 0 };
  private pending?: Trace;
  private sequence = 0;
  private closed = false;
  private readonly speeches = new Map<string, Trace>();
  private readonly turns = new Map<string, Trace>();

  constructor(
    private readonly emit: (timing: TurnTiming) => void,
    private readonly now: () => number = Date.now,
  ) {}

  speechStarted(): void {
    if (this.candidate.speechEndAt !== undefined) {
      this.candidate = { resumedPauses: this.candidate.resumedPauses + 1 };
    }
  }

  speechEnded(at = this.now()): void {
    this.candidate.speechEndAt = at;
  }

  transcriptFinal(at = this.now()): void {
    this.candidate.transcriptFinalAt = at;
  }

  /** Called from onUserTurnCompleted for genuine audio turns with SDK preemption off. */
  confirm(turnId: string): void {
    if (this.closed || this.turns.has(turnId)) return;
    // The SDK serializes these hooks and EOU emission. A prior unmatched hook had
    // no reply scheduled. Flush it before a later EOU event can bind to it.
    if (this.pending) this.finish(this.pending, 'unspoken');
    this.pending = {
      ...emptyTrace('candidate'),
      ...this.candidate,
      turn: ++this.sequence,
      confirmedAt: this.now(),
      confirmSource: 'worker_hook',
      candidateSpeechEndSource: this.candidate.speechEndAt === undefined ? undefined : 'user_state',
    };
    this.turns.set(turnId, this.pending);
    this.candidate = { resumedPauses: 0 };
  }

  speechCreated(speechId: string): void {
    if (this.closed || this.speeches.has(speechId)) return;
    this.speeches.set(speechId, { ...emptyTrace('other'), speechId });
  }

  labelSpeech(speechId: string, kind: Exclude<SpeechKind, 'candidate' | 'other'>): void {
    const trace = this.speeches.get(speechId);
    if (trace?.kind === 'other') trace.kind = kind;
  }

  observeProvider(metrics: MetricsCollectedEvent['metrics']): void {
    if (this.closed || !('speechId' in metrics) || !metrics.speechId) return;
    const speech = this.speeches.get(metrics.speechId);
    if (!speech) return;
    if (metrics.type === 'eou_metrics') {
      if (speech.kind !== 'other') return;
      const trace = this.pending ?? { ...emptyTrace('candidate'), turn: ++this.sequence };
      this.pending = undefined;
      trace.speechId = metrics.speechId;
      trace.model.push(...speech.model);
      trace.tts.push(...speech.tts);
      if (metrics.lastSpeakingTimeMs > 0 && metrics.endOfUtteranceDelayMs >= 0) {
        trace.speechEndAt = metrics.lastSpeakingTimeMs;
        trace.confirmedAt = metrics.lastSpeakingTimeMs + metrics.endOfUtteranceDelayMs;
        trace.candidateSpeechEndSource = 'sdk_eou';
        trace.confirmSource = 'sdk_eou';
      }
      this.speeches.set(metrics.speechId, trace);
      return;
    }

    if (metrics.type === 'llm_metrics' || metrics.type === 'tts_metrics') {
      // SDK 1.12.1 emits timestamp at metric collection, duration and first
      // token/audio from the same provider timer, all in milliseconds.
      const startedAt = metrics.timestamp - metrics.durationMs;
      const firstMs = metrics.type === 'llm_metrics' ? metrics.ttftMs : metrics.ttfbMs;
      const span = {
        startedAt,
        firstAt: firstMs >= 0 && firstMs <= metrics.durationMs ? startedAt + firstMs : undefined,
        cancelled: metrics.cancelled,
      };
      (metrics.type === 'llm_metrics' ? speech.model : speech.tts).push(span);
    }
  }

  modelAttempt(turnId: string, attempt: number) {
    const trace = this.turns.get(turnId);
    if (!trace) return undefined;
    const timing: DecisionAttempt = { attempt, startedAt: this.now() };
    trace.decision.push(timing);
    return {
      firstToken: () => { timing.firstTokenAt ??= this.now(); },
      finish: (outcome: AttemptOutcome) => {
        if (timing.outcome) return;
        timing.finishedAt = this.now();
        timing.outcome = outcome;
      },
    };
  }

  saveStarted(turnId: string): void {
    this.startSave(this.turns.get(turnId));
  }

  saveFinished(turnId: string, saved: boolean): void {
    this.finishSave(this.turns.get(turnId), saved);
  }

  speechSaveStarted(speechId: string): void {
    this.startSave(this.speeches.get(speechId));
  }

  speechSaveFinished(speechId: string, saved: boolean): void {
    this.finishSave(this.speeches.get(speechId), saved);
  }

  private startSave(trace?: Trace): void {
    if (trace) trace.save ??= { startedAt: this.now() };
  }

  private finishSave(trace: Trace | undefined, saved: boolean): void {
    if (!trace?.save || trace.save.finishedAt !== undefined) return;
    trace.save.finishedAt = this.now();
    trace.save.saved = saved;
  }

  speechDone(speechId: string, interrupted: boolean, failed: boolean, workerSpeechAt?: number): void {
    const trace = this.speeches.get(speechId);
    if (!trace) return;
    const outcome = interrupted ? (workerSpeechAt === undefined ? 'cancelled' : 'interrupted')
      : failed ? 'error' : workerSpeechAt === undefined ? 'unspoken' : 'played';
    this.finish(trace, outcome, workerSpeechAt);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.pending) this.finish(this.pending, 'cancelled');
    for (const trace of this.speeches.values()) this.finish(trace, 'cancelled');
  }

  private finish(trace: Trace, outcome: ReplyOutcome, workerSpeechAt?: number): void {
    if (trace.speechId) this.speeches.delete(trace.speechId);
    if (this.pending === trace) this.pending = undefined;
    for (const [id, turn] of this.turns) {
      if (turn === trace) this.turns.delete(id);
    }

    const model = trace.model.toSorted((left, right) => left.startedAt - right.startedAt);
    const tts = trace.tts.toSorted((left, right) => left.startedAt - right.startedAt);
    const modelStart = trace.decision[0]?.startedAt ?? model[0]?.startedAt;
    const firstAudio = tts.find((span) => span.firstAt !== undefined);
    const confirmedToSpeech = duration(trace.confirmedAt, workerSpeechAt);
    const missing: string[] = [];
    if (trace.kind === 'candidate') {
      if (trace.speechEndAt === undefined) missing.push('speech_end');
      if (trace.transcriptFinalAt === undefined) missing.push('transcript_final');
      if (trace.confirmedAt === undefined) missing.push('confirmation');
      if (workerSpeechAt === undefined) missing.push('worker_speech');
      if (workerSpeechAt !== undefined && trace.confirmedAt !== undefined && confirmedToSpeech === undefined) {
        missing.push('worker_speech_order');
      }
    }
    this.emit({
      kind: trace.kind,
      turn: trace.turn,
      speechId: trace.speechId,
      outcome,
      resumedPauses: trace.resumedPauses,
      candidateSpeechEndSource: trace.candidateSpeechEndSource,
      confirmSource: trace.confirmSource,
      speechEndToTranscriptFinalMs: duration(trace.speechEndAt, trace.transcriptFinalAt),
      speechEndToConfirmMs: duration(trace.speechEndAt, trace.confirmedAt),
      speechEndToWorkerSpeechMs: duration(trace.speechEndAt, workerSpeechAt),
      confirmToWorkerSpeechMs: confirmedToSpeech,
      confirmToProviderStartMs: duration(trace.confirmedAt, modelStart),
      modelRequests: model.map((span) => ({
        firstTokenMs: duration(span.startedAt, span.firstAt),
        cancelled: span.cancelled,
      })),
      decisionAttempts: trace.decision.map((attempt) => ({
        attempt: attempt.attempt,
        firstTokenMs: duration(attempt.startedAt, attempt.firstTokenAt),
        durationMs: duration(attempt.startedAt, attempt.finishedAt),
        outcome: attempt.outcome ?? 'cancelled',
      })),
      confirmToValidatedDecisionMs: duration(
        trace.confirmedAt,
        trace.decision.find((attempt) => attempt.outcome === 'valid')?.finishedAt,
      ),
      confirmToSaveStartMs: duration(trace.confirmedAt, trace.save?.startedAt),
      checkpointSaveMs: duration(trace.save?.startedAt, trace.save?.finishedAt),
      checkpointSaved: trace.save?.saved,
      confirmToTtsStartMs: duration(trace.confirmedAt, tts[0]?.startedAt),
      ttsFirstAudioMs: duration(firstAudio?.startedAt, firstAudio?.firstAt),
      ttsRequests: tts.length,
      missing,
    });
  }
}

function workerSpeechStarted(handle: SpeechHandle): number | undefined {
  let first: number | undefined;
  for (const item of handle.chatItems) {
    if (item.type !== 'message' || item.role !== 'assistant') continue;
    const seconds = item.metrics.startedSpeakingAt;
    if (seconds !== undefined && (first === undefined || seconds < first)) first = seconds;
  }
  // ChatMessage.metrics stores Unix seconds; worker and SDK events use ms.
  return first === undefined ? undefined : Math.round(first * 1_000);
}

export function attachTurnMetrics(session: AgentSession, tracker: TurnMetrics): void {
  session.on(AgentSessionEventTypes.UserStateChanged, ({ oldState, newState, speechTimestamp, createdAt }) => {
    if (newState === 'speaking') tracker.speechStarted();
    if (oldState === 'speaking') tracker.speechEnded(speechTimestamp ?? createdAt);
  });
  session.on(AgentSessionEventTypes.UserInputTranscribed, ({ isFinal, createdAt }) => {
    if (isFinal) tracker.transcriptFinal(createdAt);
  });
  session.on(AgentSessionEventTypes.SpeechCreated, ({ speechHandle }) => {
    tracker.speechCreated(speechHandle.id);
    speechHandle.addDoneCallback((handle) => {
      tracker.speechDone(handle.id, handle.interrupted, handle.exception() !== undefined, workerSpeechStarted(handle));
    });
  });
  session.on(AgentSessionEventTypes.MetricsCollected, ({ metrics }) => tracker.observeProvider(metrics));
  session.once(AgentSessionEventTypes.Close, () => tracker.close());
}

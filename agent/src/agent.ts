// AI Interview job entrypoint: LiveKit voice session with Deepgram STT/TTS and
// OpenRouter (DeepSeek) LLM, transcript persistence, timers, silence watchdog,
// reconnect grace, usage accounting and guarded attempt finalization.

import './bootstrap';

import {
  Agent,
  AgentSession,
  AgentSessionEventTypes,
  defineAgent,
  tool,
  type CloseEvent,
  type ConversationItemAddedEvent,
  type ErrorEvent,
  type JobContext,
  type JobProcess,
  type MetricsCollectedEvent,
  type UserInputTranscribedEvent,
  type UserStateChangedEvent,
  type AgentStateChangedEvent,
} from '@livekit/agents';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import * as openai from '@livekit/agents-plugin-openai';
import { VAD } from '@livekit/agents-plugin-silero';
import { randomUUID } from 'node:crypto';
import { RoomEvent, type RemoteParticipant, type Room } from '@livekit/rtc-node';
import { z } from 'zod';
import { sql } from '../../lib/db';
import {
  INTERVIEW_CONTROL_TOPIC,
  INTERVIEW_CUE_PREFIX,
  INTERVIEW_END_REASONS,
  INTERVIEW_STATUS_TOPIC,
  INTERVIEW_WORKER_CLAIM_TIMEOUT_MS,
  encodeInterviewMessage,
  estimateInterviewCostUsd,
  getInterviewTiming,
  interviewParticipantIdentity,
  isInterviewCueText,
  normalizeInterviewLevel,
  parseInterviewMessage,
  type InterviewEndReason,
  type InterviewJobMetadata,
  type InterviewPlan,
  type InterviewPlanCheckpoint,
  type InterviewStatusMessage,
  type InterviewUsageTotals,
} from '../../lib/interview';
import {
  buildInterviewPlan,
  checkpointStatuses,
  markCheckpoint,
  priorQuestionIds,
  saveInterviewPlan,
} from '../../lib/interview-questions';
import {
  buildInterviewSystemPrompt,
  buildOpeningInstruction,
  buildSilenceInstruction,
  buildWrapupInstruction,
  sanitizeCandidateName,
} from '../../lib/interview-prompt';
import {
  missingProviderEnv,
  providerLabels,
  readProviderConfig,
  type ProviderConfig,
} from './config';

type SileroVad = Awaited<ReturnType<typeof VAD.load>>;

type InterviewProcessData = {
  vad?: SileroVad;
};

const WAIT_FOR_STUDENT_MS = 60_000;
const OPENING_SPEAK_TIMEOUT_MS = 30_000;
const SILENCE_SPEAK_TIMEOUT_MS = 30_000;
const WRAPUP_SPEAK_TIMEOUT_MS = 60_000;
const SILENCE_CHECK_INTERVAL_MS = 2_000;
const STATUS_FLUSH_MS = 400;
const SESSION_CLOSE_TIMEOUT_MS = 6_000;
const TRANSCRIPT_FLUSH_TIMEOUT_MS = 1_500;
const ROOM_DISCONNECT_TIMEOUT_MS = 2_500;

const END_MESSAGES: Record<InterviewEndReason, string> = {
  completed: 'Interview complete. Thank you for your time.',
  student_left: 'Interview ended.',
  silence_timeout: 'Interview ended after a period of silence.',
  hard_cap: 'Time limit reached - the interview has ended.',
  error: "Connection problem - this attempt doesn't count toward your weekly limit.",
};

const START_MESSAGES = {
  connected: 'Interviewer joined. Starting your interview...',
  listening: 'Interview in progress - speak naturally.',
  reconnecting: 'Connection lost - waiting for you to reconnect...',
  reconnected: 'Reconnected. Let us continue.',
  wrappingUp: "Time's almost up - wrapping up the interview.",
};

type UsageSnapshot = {
  llmInputTokens: number;
  llmOutputTokens: number;
  sttSeconds: number;
  ttsCharacters: number;
  models: { llm: string; stt: string; tts: string };
};

function logInfo(message: string, details?: Record<string, unknown>): void {
  if (details) console.log(`[interview-agent] ${message}`, JSON.stringify(details));
  else console.log(`[interview-agent] ${message}`);
}

function logWarn(message: string, error?: unknown): void {
  console.warn(`[interview-agent] ${message}${error !== undefined ? `: ${errorText(error)}` : ''}`);
}

function logError(message: string, error?: unknown): void {
  console.error(`[interview-agent] ${message}${error !== undefined ? `: ${errorText(error)}` : ''}`);
}

function logDebug(message: string, error?: unknown): void {
  if (process.env.LOG_LEVEL === 'debug' || process.env.LOG_LEVEL === 'trace') {
    console.log(`[interview-agent] ${message}${error !== undefined ? `: ${errorText(error)}` : ''}`);
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return Math.min(max, Math.max(min, Math.floor(fallback)));
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function asEndReason(value: unknown, fallback: InterviewEndReason = 'error'): InterviewEndReason {
  const key = String(value ?? '');
  return (INTERVIEW_END_REASONS as string[]).includes(key) ? (key as InterviewEndReason) : fallback;
}

/**
 * Always-resolving timeout helper: logs a warning on timeout and never leaves
 * an unhandled rejection behind.
 */
async function withTimeout(work: Promise<unknown>, ms: number, label: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      Promise.resolve(work).then(
        () => undefined,
        (error) => {
          logDebug(`${label} failed`, error);
        },
      ),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          logWarn(`${label} timed out after ${ms}ms`);
          resolve();
        }, Math.max(1, ms));
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseJobMetadata(raw: string | undefined, env: Record<string, string | undefined>): InterviewJobMetadata | null {
  try {
    const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
    const attemptId = Number(parsed.attemptId);
    const studentId = Number(parsed.studentId);
    if (!Number.isInteger(attemptId) || attemptId < 1) return null;
    if (!Number.isInteger(studentId) || studentId < 1) return null;

    const fallback = getInterviewTiming(env);
    const maxDurationSeconds = clampInt(parsed.maxDurationSeconds, fallback.maxSeconds, 15, 7200);
    const wrapupSeconds = clampInt(
      parsed.wrapupSeconds,
      Math.min(maxDurationSeconds - 1, fallback.wrapupSeconds),
      1,
      maxDurationSeconds - 1,
    );
    const silencePromptSeconds = clampInt(parsed.silencePromptSeconds, fallback.silencePromptSeconds, 5, 7200);
    const silenceEndSeconds = Math.max(
      silencePromptSeconds + 5,
      clampInt(parsed.silenceEndSeconds, Math.max(fallback.silenceEndSeconds, silencePromptSeconds + 5), silencePromptSeconds + 5, 7200),
    );
    const reconnectSeconds = clampInt(parsed.reconnectSeconds, fallback.reconnectSeconds, 5, 300);
    const studentName = sanitizeCandidateName(
      typeof parsed.studentName === 'string' ? parsed.studentName.trim().slice(0, 120) : undefined,
    );

    return {
      attemptId,
      studentId,
      level: normalizeInterviewLevel(parsed.level),
      studentName: studentName || undefined,
      maxDurationSeconds,
      wrapupSeconds,
      silencePromptSeconds,
      silenceEndSeconds,
      reconnectSeconds,
    };
  } catch {
    return null;
  }
}

function findStudent(room: Room, identity: string): RemoteParticipant | undefined {
  try {
    for (const participant of room.remoteParticipants.values()) {
      if (participant.identity === identity) return participant;
    }
  } catch {
    // Ignore room state errors while looking for the participant.
  }
  return undefined;
}

async function publishStatus(
  room: Room,
  state: InterviewStatusMessage['state'],
  message: string,
  reason?: InterviewEndReason | string,
): Promise<void> {
  try {
    if (!(room as unknown as { isConnected?: boolean }).isConnected) return;
    const payload: InterviewStatusMessage = {
      type: 'status',
      state,
      message,
      ...(reason ? { reason } : {}),
      at: Date.now(),
    };
    await withTimeout(
      room.localParticipant.publishData(encodeInterviewMessage(payload), {
        reliable: true,
        topic: INTERVIEW_STATUS_TOPIC,
      }),
      1_500,
      'status publish',
    );
  } catch (error) {
    logDebug('status publish failed', error);
  }
}

async function runInterviewJob(ctx: JobContext<InterviewProcessData>): Promise<void> {
  const jobStartWall = Date.now();
  const meta = parseJobMetadata(ctx.job.metadata, process.env);

  if (!meta) {
    logError('Job metadata is missing or invalid; cannot run interview.', { jobId: ctx.job.id });
    try {
      ctx.shutdown('invalid_metadata');
    } catch {
      // Ignore shutdown errors.
    }
    return;
  }

  logInfo('Job received', {
    jobId: ctx.job.id,
    attemptId: meta.attemptId,
    studentId: meta.studentId,
    level: meta.level,
    maxDurationSeconds: meta.maxDurationSeconds,
    wrapupSeconds: meta.wrapupSeconds,
  });

  // Load the attempt row first (also proves DB access works before we join the room).
  let attemptRow: Record<string, any> | undefined;
  try {
    attemptRow = (
      await sql`select id, student_id, level, started_at, ended_at, end_reason from interview_attempts where id=${meta.attemptId}`
    )[0];
  } catch (error) {
    logError('Could not load interview attempt from the database.', error);
  }

  if (!attemptRow) {
    logError('Interview attempt not found; aborting job.', { attemptId: meta.attemptId });
    try {
      ctx.shutdown('attempt_not_found');
    } catch {
      // Ignore shutdown errors.
    }
    return;
  }

  if (Number(attemptRow.student_id) !== meta.studentId) {
    logError('Interview attempt does not belong to the student in the job metadata; aborting job.', {
      attemptId: meta.attemptId,
    });
    try {
      ctx.shutdown('attempt_mismatch');
    } catch {
      // Ignore shutdown errors.
    }
    return;
  }

  const claimAt = Date.now();
  const claimed = await sql`
    update interview_attempts set worker_claimed_at=coalesce(worker_claimed_at, ${claimAt})
    where id=${meta.attemptId} and ended_at is null
      and (worker_claimed_at is not null or started_at > ${claimAt - INTERVIEW_WORKER_CLAIM_TIMEOUT_MS})
    returning id
  `;
  if (!claimed.length) {
    logWarn('Interview attempt was closed or expired before the worker could claim it.');
    try { ctx.shutdown('attempt_unavailable'); } catch { /* Ignore shutdown errors. */ }
    return;
  }

  const rowStartedAt = Number(attemptRow.started_at ?? 0);
  const maxElapsedMs = (meta.maxDurationSeconds + 900) * 1000;
  const plausibleStart =
    Number.isFinite(rowStartedAt) &&
    rowStartedAt > 0 &&
    rowStartedAt <= jobStartWall + 5_000 &&
    jobStartWall - rowStartedAt <= maxElapsedMs;
  const startedAt = plausibleStart ? rowStartedAt : jobStartWall;
  const studentIdentity = interviewParticipantIdentity(meta.studentId);
  const room = ctx.room;

  // ---------------------------------------------------------------------------
  // Mutable job state
  // ---------------------------------------------------------------------------
  let session: AgentSession | null = null;
  let providerConfig: ProviderConfig | null = readProviderConfig();
  const state = {
    attemptId: meta.attemptId,
    startedAt,
    seq: 0,
    seenItems: new Set<string>(),
    finishPromise: null as Promise<void> | null,
    dbPromise: null as Promise<void> | null,
    dbDone: false,
    messageChain: Promise.resolve() as Promise<void>,
    progressChain: Promise.resolve() as Promise<void>,
    plan: null as InterviewPlan | null,
    statuses: {} as Record<number, string>,
    currentIndex: 0,
    turnsSinceProgress: 0,
    steered: new Set<number>(),
    candidateAnswerText: '',
    candidateAnswerAt: 0,
    answerSinceCheckpoint: false,
    disconnectStatusSent: false,
    cueToken: randomUUID().replace(/-/g, '').slice(0, 12),
  };
  const metricsFallback = { llmInput: 0, llmOutput: 0, sttMs: 0, ttsChars: 0 };
  const timers: {
    wrapup?: NodeJS.Timeout;
    hardCap?: NodeJS.Timeout;
    watchdog?: NodeJS.Timeout;
    reconnect?: NodeJS.Timeout;
  } = {};

  let roomDisconnected = false;
  let openingDone = false;
  let wrappingUp = false;
  let toolEndRequested = false;
  let agentState = 'initializing';
  let silenceBasisAt = Date.now();
  let silencePrompted = false;
  let silencePromptInFlight = false;
  let steeringInFlight = false;
  let markDone!: () => void;
  const donePromise = new Promise<void>((resolve) => {
    markDone = resolve;
  });

  // ---------------------------------------------------------------------------
  // Helpers (closures over job state)
  // ---------------------------------------------------------------------------
  function clearTimer(name: keyof typeof timers): void {
    const timer = timers[name];
    if (timer) {
      clearTimeout(timer);
      clearInterval(timer);
      delete timers[name];
    }
  }

  function clearAllTimers(): void {
    (Object.keys(timers) as Array<keyof typeof timers>).forEach(clearTimer);
  }

  function elapsedMs(): number {
    return Math.max(0, Date.now() - state.startedAt);
  }

  function resetStudentActivity(): void {
    silenceBasisAt = Date.now();
    silencePrompted = false;
  }

  /** First checkpoint not yet covered; advances past rows the model reported as covered. */
  function currentCheckpoint(): InterviewPlanCheckpoint | null {
    const list = state.plan?.checkpoints ?? [];
    while (state.currentIndex < list.length) {
      const item = list[state.currentIndex];
      if (state.statuses[item.id] !== 'covered') return item;
      state.currentIndex += 1;
    }
    return null;
  }

  function requiredRemaining(): InterviewPlanCheckpoint[] {
    return (state.plan?.checkpoints ?? []).filter(
      (item) => item.required && state.statuses[item.id] !== 'covered',
    );
  }

  /** A one-word "yes" is not a checkpoint answer; require a real spoken turn. */
  function hasSubstantiveAnswer(): boolean {
    const text = state.candidateAnswerText.trim();
    if (!state.answerSinceCheckpoint || !text) return false;
    const words = text.split(/\s+/).filter(Boolean).length;
    return text.length >= 60 && words >= 10;
  }

  function enqueueMessage(role: 'user' | 'assistant', rawText: string): void {
    const text = rawText.trim().slice(0, 12_000);
    if (!text) return;
    // Defense in depth: synthetic platform cues are never part of the stored transcript.
    if (isInterviewCue(text)) return;
    state.seq += 1;
    const seq = state.seq;
    const createdAt = Date.now();
    state.messageChain = state.messageChain
      .then(async () => {
        try {
          await sql`
            insert into interview_messages(attempt_id, seq, role, text, created_at)
            values (${state.attemptId}, ${seq}, ${role}, ${text}, ${createdAt})
          `;
        } catch (error) {
          logWarn('Could not persist interview message.', error);
        }
      })
      .catch(() => undefined);
  }

  function expandUsageEntry(raw: unknown): Array<Record<string, any>> {
    if (!raw || typeof raw !== 'object') return [];
    const entry = raw as Record<string, any>;
    if (entry.llm_usage || entry.stt_usage || entry.tts_usage) {
      const out: Array<Record<string, any>> = [];
      if (entry.llm_usage) out.push({ type: 'llm_usage', ...entry.llm_usage });
      if (entry.stt_usage) out.push({ type: 'stt_usage', ...entry.stt_usage });
      if (entry.tts_usage) out.push({ type: 'tts_usage', ...entry.tts_usage });
      return out;
    }
    let type = entry.type;
    if (!type) {
      if (entry.charactersCount !== undefined) type = 'tts_usage';
      else if (entry.audioDurationMs !== undefined) type = 'stt_usage';
      else if (entry.inputTokens !== undefined || entry.outputTokens !== undefined) type = 'llm_usage';
    }
    return type ? [{ ...entry, type }] : [];
  }

  function collectUsageSnapshot(): UsageSnapshot {
    const labels = providerLabels(process.env);
    let llmInput = 0;
    let llmOutput = 0;
    let sttMs = 0;
    let ttsChars = 0;
    let llmLabel = labels.llm;
    let sttLabel = labels.stt;
    let ttsLabel = labels.tts;

    try {
      const modelUsage = (session?.usage?.modelUsage ?? []) as unknown[];
      for (const raw of modelUsage) {
        for (const entry of expandUsageEntry(raw)) {
          const provider = String(entry.provider ?? '').trim();
          const model = String(entry.model ?? '').trim();
          const label = provider && model ? `${provider}:${model}` : provider || model;
          if (entry.type === 'llm_usage') {
            llmInput += toCount(entry.inputTokens);
            llmOutput += toCount(entry.outputTokens);
            if (label) llmLabel = label;
          } else if (entry.type === 'stt_usage') {
            sttMs += toCount(entry.audioDurationMs);
            if (label) sttLabel = label;
          } else if (entry.type === 'tts_usage') {
            ttsChars += toCount(entry.charactersCount);
            if (label) ttsLabel = label;
          }
        }
      }
    } catch (error) {
      logDebug('Could not read session usage', error);
    }

    if (llmInput === 0 && llmOutput === 0 && sttMs === 0 && ttsChars === 0) {
      llmInput = metricsFallback.llmInput;
      llmOutput = metricsFallback.llmOutput;
      sttMs = metricsFallback.sttMs;
      ttsChars = metricsFallback.ttsChars;
    }

    return {
      llmInputTokens: Math.max(0, Math.round(llmInput)),
      llmOutputTokens: Math.max(0, Math.round(llmOutput)),
      sttSeconds: Math.max(0, Math.round(sttMs / 1000)),
      ttsCharacters: Math.max(0, Math.round(ttsChars)),
      models: { llm: llmLabel, stt: sttLabel, tts: ttsLabel },
    };
  }

  function emptyUsageSnapshot(): UsageSnapshot {
    const labels = providerLabels(process.env);
    return {
      llmInputTokens: 0,
      llmOutputTokens: 0,
      sttSeconds: 0,
      ttsCharacters: 0,
      models: labels,
    };
  }

  function finalizeAttemptRecord(
    reason: InterviewEndReason,
    options: { durationOverrideSeconds?: number; usage?: UsageSnapshot } = {},
  ): Promise<void> {
    if (state.dbPromise) return state.dbPromise;
    const promise = (async () => {
      const usage = options.usage ?? collectUsageSnapshot();
      const endedAt = Date.now();
      const duration =
        options.durationOverrideSeconds !== undefined
          ? Math.max(0, Math.round(options.durationOverrideSeconds))
          : Math.max(0, Math.round((endedAt - state.startedAt) / 1000));
      const totals: InterviewUsageTotals = {
        llmInputTokens: Math.max(0, Math.round(usage.llmInputTokens)),
        llmOutputTokens: Math.max(0, Math.round(usage.llmOutputTokens)),
        sttSeconds: Math.max(0, Math.round(usage.sttSeconds)),
        ttsCharacters: Math.max(0, Math.round(usage.ttsCharacters)),
      };
      const estCostUsd = estimateInterviewCostUsd(totals, process.env);
      const modelsUsed = JSON.stringify(usage.models);
      try {
        await sql`
          update interview_attempts
          set ended_at=${endedAt},
              end_reason=${reason},
              duration_seconds=${duration},
              stt_seconds=${totals.sttSeconds},
              llm_input_tokens=${totals.llmInputTokens},
              llm_output_tokens=${totals.llmOutputTokens},
              tts_characters=${totals.ttsCharacters},
              est_cost_usd=${estCostUsd},
              models_used=${modelsUsed}
          where id=${state.attemptId} and ended_at is null
        `;
        state.dbDone = true;
        logInfo('Attempt finalized', {
          attemptId: state.attemptId,
          reason,
          durationSeconds: duration,
          ...totals,
          estCostUsd,
        });
      } catch (error) {
        logError('Could not persist interview attempt finalization.', error);
        state.dbPromise = null;
        throw error;
      }
    })();
    state.dbPromise = promise;
    promise.catch(() => undefined);
    return promise;
  }

  async function closeSessionBounded(activeSession: AgentSession | null): Promise<void> {
    if (!activeSession) return;
    try {
      await withTimeout(activeSession.close(), SESSION_CLOSE_TIMEOUT_MS, 'session close');
    } catch (error) {
      logDebug('session close threw', error);
    }
  }

  function isInterviewCue(rawText: unknown): boolean {
    return isInterviewCueText(rawText);
  }

  async function speakInstruction(activeSession: AgentSession, instructions: string, timeoutMs: number): Promise<void> {
    try {
      // Send instruction-only turns as a synthetic user message (prefixed as an
      // interviewer cue). System-only chats make reasoning models leak their
      // scratchpad into the spoken reply or answer with nothing at all.
      const handle = activeSession.generateReply({
        userInput: `${INTERVIEW_CUE_PREFIX} [${state.cueToken}] ${instructions}`,
        allowInterruptions: false,
      });
      const playout = Promise.resolve(handle.waitForPlayout()).catch((error) => {
        logDebug('speech playout ended early', error);
      });
      await Promise.race([withTimeout(playout, Math.max(1_000, timeoutMs), 'speech playout'), donePromise]);
    } catch (error) {
      logWarn('Could not generate interviewer speech.', error);
    }
  }

  async function finish(
    reason: InterviewEndReason,
    options: { message?: string; durationOverrideSeconds?: number } = {},
  ): Promise<void> {
    if (state.finishPromise) return state.finishPromise;

    state.finishPromise = (async () => {
      clearAllTimers();
      const message = options.message ?? END_MESSAGES[reason];
      const statusState: InterviewStatusMessage['state'] = reason === 'error' ? 'error' : 'ended';

      // Tell the student why the interview ended while the room is still connected.
      await publishStatus(room, statusState, message, reason);

      // Stop the voice session promptly (also halts any in-flight generation/TTS).
      const activeSession = session;
      await closeSessionBounded(activeSession);
      await sleep(STATUS_FLUSH_MS);

      // Let queued transcript and checkpoint writes drain before finalizing the attempt row.
      await Promise.all([
        withTimeout(state.messageChain, TRANSCRIPT_FLUSH_TIMEOUT_MS, 'transcript flush'),
        withTimeout(state.progressChain, TRANSCRIPT_FLUSH_TIMEOUT_MS, 'checkpoint flush'),
      ]);

      // Snapshot usage after the session is closed so final metrics are included.
      const usage = collectUsageSnapshot();
      try {
        await finalizeAttemptRecord(reason, { durationOverrideSeconds: options.durationOverrideSeconds, usage });
      } catch {
        // finalizeAttemptRecord already logged; the shutdown callback retries once the job tears down.
      }

      try {
        await withTimeout(room.disconnect(), ROOM_DISCONNECT_TIMEOUT_MS, 'room disconnect');
      } catch (error) {
        logDebug('room disconnect threw', error);
      }
      try {
        ctx.shutdown('interview_finished');
      } catch (error) {
        logDebug('shutdown call failed', error);
      }
    })()
      .catch((error) => {
        logError('Unexpected error while finishing interview job.', error);
        try {
          ctx.shutdown('interview_error');
        } catch {
          // Ignore shutdown errors.
        }
      })
      .finally(() => {
        try {
          markDone();
        } catch {
          // Ignore.
        }
      });

    return state.finishPromise;
  }

  /** Nudge the model back to the next checkpoint when it keeps talking past one. */
  async function maybeSteerCheckpoint(): Promise<void> {
    if (!openingDone || wrappingUp || toolEndRequested || state.finishPromise || !session) return;
    if (!state.plan || state.turnsSinceProgress < 2) return;
    if (steeringInFlight || silencePromptInFlight || silencePrompted) return;
    if (agentState === 'speaking' || agentState === 'thinking') return;
    const next = currentCheckpoint();
    if (!next || state.steered.has(next.id)) return;
    steeringInFlight = true;
    state.turnsSinceProgress = 0;
    state.steered.add(next.id);
    try {
      logInfo('Steering to the next checkpoint', { questionId: next.id });
      await speakInstruction(
        session,
        `Move to checkpoint ${next.id} now and ask this question in your own words: ${next.question}`,
        SILENCE_SPEAK_TIMEOUT_MS,
      );
    } finally {
      steeringInFlight = false;
    }
  }

  async function checkSilence(): Promise<void> {
    if (!openingDone || wrappingUp || toolEndRequested || state.finishPromise || !session) return;
    if (steeringInFlight) return;
    const quietMs = Date.now() - silenceBasisAt;
    if (quietMs >= meta.silenceEndSeconds * 1000) {
      await finish('silence_timeout');
      return;
    }
    if (!silencePrompted && !silencePromptInFlight && quietMs >= meta.silencePromptSeconds * 1000) {
      if (agentState === 'speaking' || agentState === 'thinking') return;
      silencePrompted = true;
      silencePromptInFlight = true;
      try {
        logInfo('Silence watchdog prompting student', { quietSeconds: Math.round(quietMs / 1000) });
        await speakInstruction(session, buildSilenceInstruction(currentCheckpoint()?.question), SILENCE_SPEAK_TIMEOUT_MS);
      } finally {
        silencePromptInFlight = false;
      }
    }
  }

  function startWatchdog(): void {
    clearTimer('watchdog');
    timers.watchdog = setInterval(() => {
      void checkSilence();
      void maybeSteerCheckpoint();
    }, SILENCE_CHECK_INTERVAL_MS);
  }

  function scheduleWrapupTimer(): void {
    clearTimer('wrapup');
    const delay = meta.wrapupSeconds * 1000 - elapsedMs();
    timers.wrapup = setTimeout(
      () => {
        void beginWrapup();
      },
      Math.max(0, delay),
    );
  }

  function scheduleHardCapTimer(): void {
    clearTimer('hardCap');
    const delay = meta.maxDurationSeconds * 1000 - elapsedMs();
    timers.hardCap = setTimeout(
      () => {
        void finish('hard_cap');
      },
      Math.max(0, delay),
    );
  }

  async function beginWrapup(): Promise<void> {
    if (wrappingUp || toolEndRequested || state.finishPromise) return;
    wrappingUp = true;
    clearTimer('wrapup');
    // Give the wrap-up speech the remaining hard-cap window, then force the hard stop.
    scheduleHardCapTimer();

    await publishStatus(room, 'wrapping_up', START_MESSAGES.wrappingUp);
    if (session) {
      const remaining = Math.max(5_000, Math.min(WRAPUP_SPEAK_TIMEOUT_MS, meta.maxDurationSeconds * 1000 - elapsedMs()));
      logInfo('Starting wrap-up');
      await speakInstruction(session, buildWrapupInstruction(meta.studentName), remaining);
    }
    if (state.finishPromise) return;
    logInfo('Wrap-up finished; completing interview');
    await finish('completed');
  }

  // ---------------------------------------------------------------------------
  // Room handlers (registered before connect so no early event is missed)
  // ---------------------------------------------------------------------------
  room.on(RoomEvent.DataReceived, (payloadArg, participantArg, _kindArg, topicArg) => {
    try {
      if (topicArg !== INTERVIEW_CONTROL_TOPIC) return;
      if (state.finishPromise) return;
      const message = parseInterviewMessage<{ type?: string }>(payloadArg);
      if (!message || message.type !== 'end') return;
      if (participantArg?.identity && participantArg.identity !== studentIdentity) return;
      logInfo('Student ended the interview explicitly.');
      void finish('student_left');
    } catch (error) {
      logDebug('Could not handle interview control message', error);
    }
  });

  room.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
    try {
      if (participant?.identity !== studentIdentity) return;
      if (state.finishPromise) return;
      if (timers.reconnect) return;
      logWarn('Student disconnected; waiting for reconnect.', { reconnectSeconds: meta.reconnectSeconds });
      void publishStatus(room, 'connecting', START_MESSAGES.reconnecting);
      timers.reconnect = setTimeout(() => {
        delete timers.reconnect;
        if (state.finishPromise) return;
        logWarn('Student did not reconnect within the grace period; ending as error.');
        void finish('error');
      }, meta.reconnectSeconds * 1000);
    } catch (error) {
      logDebug('ParticipantDisconnected handler failed', error);
    }
  });

  room.on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) => {
    try {
      if (participant?.identity !== studentIdentity) return;
      if (timers.reconnect) {
        clearTimer('reconnect');
        logInfo('Student reconnected within the grace period.');
        resetStudentActivity();
        void publishStatus(room, 'listening', START_MESSAGES.reconnected);
      }
    } catch (error) {
      logDebug('ParticipantConnected handler failed', error);
    }
  });

  room.on(RoomEvent.Disconnected, () => {
    roomDisconnected = true;
    if (!state.finishPromise) {
      logWarn('Room disconnected unexpectedly; ending as error.');
      void finish('error');
    }
  });

  // Safety net: if the job is torn down before finish() ran, record an error-exempt attempt.
  ctx.addShutdownCallback(async () => {
    try {
      if (state.finishPromise) {
        await withTimeout(state.finishPromise, 9_000, 'finish during shutdown');
        return;
      }
      if (state.dbPromise) {
        await withTimeout(state.dbPromise, 5_000, 'db finalize during shutdown');
        return;
      }
      if (state.dbDone) return;
      logWarn('Job shutting down before finish(); recording an error-exempt attempt.');
      await publishStatus(room, 'error', END_MESSAGES.error, 'error');
      await finalizeAttemptRecord('error', { usage: collectUsageSnapshot() });
    } catch (error) {
      logError('Shutdown callback failed.', error);
    }
  });

  // ---------------------------------------------------------------------------
  // Main flow
  // ---------------------------------------------------------------------------
  try {
    // Connect to the LiveKit room as the agent participant.
    let connected = false;
    try {
      await ctx.connect();
      connected = true;
    } catch (error) {
      logError('Could not connect to the interview room.', error);
      await sleep(STATUS_FLUSH_MS).catch(() => undefined);
      try {
        await finalizeAttemptRecord('error', { durationOverrideSeconds: 0, usage: emptyUsageSnapshot() });
      } catch {
        // Logged inside finalizeAttemptRecord.
      }
      try {
        ctx.shutdown('connect_failed');
      } catch {
        // Ignore.
      }
      return;
    }
    if (!connected) return;

    logInfo('Agent connected to room', { room: room.name, attemptId: state.attemptId });

    // If the attempt was already finalized (e.g. stale cleanup), let the client know and exit.
    if (attemptRow.ended_at != null) {
      const existingReason = asEndReason(attemptRow.end_reason, 'error');
      logInfo('Attempt was already ended; closing the room.', { attemptId: state.attemptId, existingReason });
      await finish(existingReason, { message: 'This interview has already ended.' });
      await withTimeout(donePromise, 1_000, 'done');
      return;
    }

    await publishStatus(room, 'connected', START_MESSAGES.connected);

    // The plan is a snapshot: admin edits during the call cannot change this attempt.
    try {
      const prior = await priorQuestionIds(meta.studentId, meta.attemptId);
      const plan = await buildInterviewPlan(meta.level, meta.maxDurationSeconds, prior);
      if (!plan) {
        logError('No active interview questions are configured for this level.', { level: meta.level });
        await finish('error', {
          message: "AI Interview isn't ready for this level yet. Please ask your admin to add its questions, then try again.",
        });
        await withTimeout(donePromise, 1_000, 'done');
        return;
      }
      state.plan = plan;
      state.statuses = await checkpointStatuses(meta.attemptId);
      await saveInterviewPlan(meta.attemptId, plan);
      logInfo('Interview plan ready', { attemptId: state.attemptId, checkpoints: plan.checkpoints.length });
    } catch (error) {
      logError('Could not build the interview question plan.', error);
      await finish('error', { message: "AI Interview couldn't start right now. Please try again in a moment." });
      await withTimeout(donePromise, 1_000, 'done');
      return;
    }

    // Wait for the student to be in the room (the token is minted just before the client joins).
    let student = findStudent(room, studentIdentity);
    if (!student) {
      let waitTimer: NodeJS.Timeout | undefined;
      const waitPromise = ctx.waitForParticipant(studentIdentity).catch((error) => {
        logDebug('waitForParticipant failed', error);
        return null;
      });
      const timeoutPromise = new Promise<null>((resolve) => {
        waitTimer = setTimeout(() => resolve(null), WAIT_FOR_STUDENT_MS);
      });
      const waited = await Promise.race([waitPromise, timeoutPromise]);
      if (waitTimer) clearTimeout(waitTimer);
      if (roomDisconnected) {
        await finish('error', { message: 'The interview room closed before the interview could start.' });
        return;
      }
      student = waited ?? findStudent(room, studentIdentity);
    }

    if (!student) {
      logWarn('Student did not join the interview room in time.');
      const roomGone = roomDisconnected || !(room as unknown as { isConnected?: boolean }).isConnected;
      if (roomGone) {
        await finish('error', { message: 'The interview room closed before the interview could start.' });
      } else {
        await finish('student_left', {
          message: 'The interview ended because the student did not join in time.',
          durationOverrideSeconds: 0,
        });
      }
      return;
    }

    if (state.finishPromise) {
      await withTimeout(state.finishPromise, 12_000, 'finish');
      return;
    }

    // Provider credentials must exist before we create the voice session.
    providerConfig = readProviderConfig();
    if (!providerConfig) {
      const missing = missingProviderEnv();
      logError(`Missing AI provider credentials on the agent worker: ${missing.join(', ')}`);
      await finish('error', {
        message: "AI Interview isn't ready yet. Please ask your admin to finish setting it up, then try again.",
      });
      return;
    }
    logInfo('Voice providers configured', {
      stt: providerConfig.deepgramSttModel,
      tts: providerConfig.deepgramTtsModel,
      ttsSpeed: providerConfig.deepgramTtsSpeed,
      llm: providerConfig.openrouterModel,
    });

    // Continue transcript numbering if the attempt already has rows.
    try {
      const seqRow = (
        await sql`select coalesce(max(seq), 0) as max_seq from interview_messages where attempt_id=${state.attemptId}`
      )[0];
      const maxSeq = Number(seqRow?.max_seq ?? 0);
      state.seq = Number.isFinite(maxSeq) && maxSeq > 0 ? Math.floor(maxSeq) : 0;
    } catch (error) {
      logWarn('Could not read existing transcript sequence; starting from 1.', error);
      state.seq = 0;
    }

    // Build the voice pipeline: Silero VAD + Deepgram STT -> OpenRouter LLM -> Deepgram TTS.
    const vad = ctx.proc.userData?.vad;
    const systemPrompt = buildInterviewSystemPrompt({
      level: meta.level,
      candidateName: meta.studentName,
      maxSeconds: meta.maxDurationSeconds,
      wrapupSeconds: meta.wrapupSeconds,
      cueToken: state.cueToken,
      plan: state.plan,
    });

    let newSession: AgentSession;
    try {
      const stt = new deepgram.STT({
        apiKey: providerConfig.deepgramApiKey,
        model: providerConfig.deepgramSttModel,
        language: 'en',
        interimResults: true,
        smartFormat: true,
        punctuate: true,
      });
      const llm = new openai.LLM({
        apiKey: providerConfig.openrouterApiKey,
        baseURL: providerConfig.openrouterBaseUrl,
        model: providerConfig.openrouterModel,
        temperature: 0.6,
        // Backstop against long replies: long text means more TTS audio, higher cost,
        // and an unnatural interview. Also bounds reasoning-model leakage if any.
        maxCompletionTokens: providerConfig.maxOutputTokens,
        // Reasoning models can emit planning text as assistant content, which is then
        // spoken/billed by TTS. Disable reasoning for the live voice conversation.
        reasoningEffort: 'none',
      });
      const tts = new deepgram.TTS({
        apiKey: providerConfig.deepgramApiKey,
        model: providerConfig.deepgramTtsModel,
        // Slightly slower than the default reading pace sounds less synthetic for an
        // interviewer. Env-configurable in the 0.7–1.5 range Deepgram supports.
        speed: providerConfig.deepgramTtsSpeed,
      });
      newSession = new AgentSession({
        ...(vad ? { vad } : {}),
        stt,
        llm,
        tts,
        // We run our own silence watchdog, so do not let the SDK mark the user "away".
        userAwayTimeout: null,
        turnHandling: {
          // VAD-based turn ends with a conservative endpointing delay: speak naturally, don't rush.
          turnDetection: vad ? 'vad' : 'stt',
          endpointing: { mode: 'fixed', minDelay: 900, maxDelay: 3500 },
          interruption: {
            enabled: true,
            mode: 'vad',
            minDuration: 700,
            minWords: 1,
            falseInterruptionTimeout: 2500,
            resumeFalseInterruption: true,
          },
          // Never pre-generate replies before the student has finished their turn.
          preemptiveGeneration: { enabled: false },
        },
      });
    } catch (error) {
      logError('Could not create the agent session.', error);
      await finish('error', {
        message: "The AI interviewer couldn't start. This attempt doesn't count toward your weekly limit.",
      });
      return;
    }

    session = newSession;

    // Silent progress signal from the model. The worker validates the id against
    // the plan snapshot so the model cannot report unrelated checkpoints.
    const recordCheckpointTool = tool({
      name: 'record_checkpoint',
      description:
        'Call only after the candidate has given a substantive spoken answer to the current checkpoint. Use checkpointIndex = the number shown before that checkpoint in the checkpoint list. Mark covered=true when it was genuinely addressed, or covered=false when you need one more follow-up first. This tool is silent; do not mention it to the candidate.',
      parameters: z.object({
        checkpointIndex: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('The number shown before the current checkpoint in the checkpoint list.'),
        questionId: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Legacy database id of the checkpoint; use checkpointIndex instead.'),
        covered: z.boolean().describe('true when the candidate answered it; false when you need another follow-up first.'),
      }),
      execute: async ({ checkpointIndex, questionId, covered }) => {
        const current = currentCheckpoint();
        const list = state.plan?.checkpoints ?? [];
        const currentPosition = state.currentIndex + 1;
        const providedPosition =
          checkpointIndex ?? (questionId ? list.findIndex((item) => item.id === questionId) + 1 : 0);
        if (!current || providedPosition !== currentPosition) {
          return `That is not the current checkpoint. Stay on checkpoint ${currentPosition}: ${current?.question ?? 'the remaining questions'}. Do not guess a checkpoint number.`;
        }
        if (!state.answerSinceCheckpoint) {
          return `The candidate has not answered checkpoint ${currentPosition} yet. Ask the question and wait for their spoken answer before recording it.`;
        }
        if (covered && !hasSubstantiveAnswer()) {
          return `That answer was too brief to mark checkpoint ${currentPosition} covered. Ask one focused follow-up, wait for a real answer, then record it.`;
        }
        state.turnsSinceProgress = 0;
        state.statuses[current.id] = covered ? 'covered' : 'asked';
        if (covered) {
          state.currentIndex += 1;
          state.answerSinceCheckpoint = false;
          state.candidateAnswerText = '';
        }
        state.progressChain = state.progressChain
          .then(async () => {
            try {
              await markCheckpoint(state.attemptId, current.id, covered);
            } catch (error) {
              logWarn('Could not persist checkpoint progress.', error);
            }
          })
          .catch(() => undefined);
        const next = currentCheckpoint();
        if (!covered) {
          return `Noted. Ask one focused follow-up on checkpoint ${currentPosition}, then record it again after the candidate answers.`;
        }
        return next
          ? `Checkpoint ${currentPosition} recorded. Continue with checkpoint ${state.currentIndex + 1}: ${next.question}`
          : 'All checkpoints are covered. If you have not asked your closing question yet, ask it now, then use end_interview with outcome "completed".';
      },
    });

    const endInterviewTool = tool({
      name: 'end_interview',
      description:
        'End the interview after your current reply has been spoken. Call this when the candidate asks to stop early (outcome "ended_early"), or when you have asked the final closing question and are ready to say goodbye (outcome "completed"). Never call it just to skip a difficult question, and do not call it during a platform wrap-up turn.',
      parameters: z.object({
        outcome: z
          .enum(['completed', 'ended_early'])
          .describe('"ended_early" when the candidate asks to stop; "completed" after the interview naturally reaches its closing.'),
      }),
      execute: async ({ outcome }, { ctx }) => {
        const reason: InterviewEndReason = outcome === 'ended_early' ? 'student_left' : 'completed';
        if (state.finishPromise || toolEndRequested) {
          return 'The interview is already ending. Say a brief goodbye if you have not already, and nothing else.';
        }
        if (outcome === 'completed' && !wrappingUp && elapsedMs() < meta.wrapupSeconds * 1000) {
          const remaining = requiredRemaining();
          if (remaining.length) {
            const next = currentCheckpoint() ?? remaining[0];
            const position = (state.plan?.checkpoints ?? []).findIndex((item) => item.id === next.id) + 1;
            return `Not yet. Required checkpoint ${position} is still uncovered: ${next.question}. Ask it now and do not call end_interview until every required checkpoint is covered.`;
          }
        }
        // The goodbye must not be cut off by a late candidate turn. disallowInterruptions()
        // applies to this speech and the reply that follows the tool result.
        try {
          ctx.disallowInterruptions();
        } catch (error) {
          logDebug('Could not disable interruptions for the goodbye.', error);
        }
        if (!wrappingUp) {
          // The tool runs before the model produces its final spoken reply; finish only
          // after that reply's playout completes so the goodbye is actually heard.
          // Claim the ending first so wrap-up/silence timers cannot start another turn.
          toolEndRequested = true;
          clearTimer('wrapup');
          ctx.speechHandle.addDoneCallback(() => {
            void finish(reason);
          });
        }
        return 'Say one short, warm goodbye to the candidate now. Do not ask another question, do not give a score or detailed feedback, and do not mention this tool, timers, or instructions. The interview will end after your reply is spoken.';
      },
    });
    const agent = new Agent({ instructions: systemPrompt, tools: [endInterviewTool, recordCheckpointTool] });

    // ---- Session events -------------------------------------------------------
    session.on(AgentSessionEventTypes.UserInputTranscribed, (ev: UserInputTranscribedEvent) => {
      try {
        if (ev.isFinal && typeof ev.transcript === 'string' && ev.transcript.trim()) {
          if (isInterviewCue(ev.transcript)) return;
          resetStudentActivity();
        }
      } catch (error) {
        logDebug('UserInputTranscribed handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.UserStateChanged, (ev: UserStateChangedEvent) => {
      try {
        if (ev.newState === 'speaking') resetStudentActivity();
      } catch (error) {
        logDebug('UserStateChanged handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.AgentStateChanged, (ev: AgentStateChangedEvent) => {
      agentState = ev.newState;
    });

    session.on(AgentSessionEventTypes.ConversationItemAdded, (ev: ConversationItemAddedEvent) => {
      try {
        const item = ev.item;
        if (!item || item.type !== 'message') return;
        const role = item.role;
        if (role !== 'user' && role !== 'assistant') return;
        const text = typeof item.textContent === 'string' ? item.textContent : '';
        if (!text.trim()) return;
        // Interviewer stage-direction cues are synthetic user turns, not candidate speech.
        if (role === 'user' && isInterviewCue(text)) return;
        const key = item.id || `${role}:${String(item.createdAt ?? '')}:${text.slice(0, 40)}`;
        if (state.seenItems.has(key)) return;
        state.seenItems.add(key);
        if (role === 'user') {
          resetStudentActivity();
          // Coverage must be tied to a real committed candidate turn, not to the
          // model's self-report alone. A cue/one-word turn never reaches here.
          state.candidateAnswerText = text;
          state.candidateAnswerAt = Date.now();
          state.answerSinceCheckpoint = true;
        }
        enqueueMessage(role, text);
        if (role === 'assistant') {
          state.turnsSinceProgress += 1;
          void maybeSteerCheckpoint();
        }
      } catch (error) {
        logDebug('ConversationItemAdded handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.MetricsCollected, (ev: MetricsCollectedEvent) => {
      try {
        const metrics = ev.metrics as unknown as Record<string, any>;
        if (!metrics || typeof metrics !== 'object') return;
        if (metrics.type === 'llm_metrics') {
          metricsFallback.llmInput += toCount(metrics.promptTokens);
          metricsFallback.llmOutput += toCount(metrics.completionTokens);
        } else if (metrics.type === 'stt_metrics') {
          metricsFallback.sttMs += toCount(metrics.audioDurationMs);
        } else if (metrics.type === 'tts_metrics') {
          metricsFallback.ttsChars += toCount(metrics.charactersCount);
        }
      } catch (error) {
        logDebug('MetricsCollected handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.Error, (ev: ErrorEvent) => {
      try {
        const detail = ev.error as unknown as Record<string, any>;
        logError('Agent session reported an error.', {
          type: detail?.type,
          label: detail?.label,
          recoverable: detail?.recoverable,
          message: detail?.error?.message ?? String(detail?.error ?? detail ?? 'unknown'),
        });
      } catch {
        logError('Agent session reported an error.');
      }
    });

    session.on(AgentSessionEventTypes.Close, (ev: CloseEvent) => {
      try {
        const detail = ev.error as unknown as Record<string, any> | null;
        logInfo('Agent session closed', {
          reason: String(ev.reason),
          hasError: Boolean(ev.error),
          errorType: detail?.type,
        });
      } catch {
        logInfo('Agent session closed');
      }
      if (!state.finishPromise) {
        // Unrecoverable provider error or external session close: record as a network/service error.
        void finish('error');
      }
    });

    // ---- Start the session ----------------------------------------------------
    try {
      await session.start({
        agent,
        room,
        inputOptions: {
          // We manage the reconnect grace period ourselves; never auto-close on disconnect.
          closeOnDisconnect: false,
          deleteRoomOnClose: false,
          participantIdentity: studentIdentity,
        },
        outputOptions: {
          transcriptionEnabled: true,
          audioEnabled: true,
        },
      });
      logInfo('Agent session started', { attemptId: state.attemptId });
    } catch (error) {
      logError('Could not start the agent session.', error);
      await finish('error', {
        message: "The AI interviewer couldn't start. This attempt doesn't count toward your weekly limit.",
      });
      return;
    }

    if (state.finishPromise) {
      await withTimeout(state.finishPromise, 12_000, 'finish');
      return;
    }

    // Hard cap is scheduled before the opening greeting so it is always enforced.
    if (elapsedMs() >= meta.maxDurationSeconds * 1000) {
      await finish('hard_cap');
      return;
    }
    scheduleHardCapTimer();

    // Opening greeting (skipped if the attempt is already close to wrap-up).
    const timeLeftToWrapup = meta.wrapupSeconds * 1000 - elapsedMs();
    if (timeLeftToWrapup > 6_000) {
      await publishStatus(room, 'listening', START_MESSAGES.listening);
      const openingBudget = Math.max(3_000, Math.min(OPENING_SPEAK_TIMEOUT_MS, timeLeftToWrapup - 1_500));
      logInfo('Generating opening greeting');
      await speakInstruction(
        session,
        buildOpeningInstruction(meta.studentName, meta.maxDurationSeconds, state.plan?.checkpoints[0]?.question),
        openingBudget,
      );
      if (state.finishPromise) {
        await withTimeout(state.finishPromise, 12_000, 'finish');
        return;
      }
    }

    openingDone = true;
    resetStudentActivity();
    scheduleWrapupTimer();
    startWatchdog();

    if (elapsedMs() >= meta.wrapupSeconds * 1000) {
      void beginWrapup();
    }

    // Keep the entrypoint alive until the interview finishes and cleanup has run.
    await donePromise;
    if (state.finishPromise) {
      await withTimeout(state.finishPromise, 12_000, 'finish');
    }
  } catch (error) {
    logError('Unexpected error in interview job.', error);
    try {
      if (!state.finishPromise) {
        await finish('error');
      } else {
        await withTimeout(state.finishPromise, 12_000, 'finish');
      }
    } catch (finishError) {
      logError('Error while finalizing after unexpected job failure.', finishError);
    }
    try {
      ctx.shutdown('interview_error');
    } catch {
      // Ignore shutdown errors.
    }
  }
}

export default defineAgent<InterviewProcessData>({
  prewarm: async (proc: JobProcess<InterviewProcessData>) => {
    try {
      const vad = await VAD.load();
      if (proc.userData) proc.userData.vad = vad;
      logInfo('Silero VAD preloaded');
    } catch (error) {
      logWarn('Could not preload Silero VAD; falling back to STT turn detection.', error);
    }
  },
  entry: async (ctx: JobContext<InterviewProcessData>) => {
    // The first log line includes the bootstrap-loaded env state without printing secrets.
    logInfo('Interview job entrypoint starting', { pid: process.pid });
    await runInterviewJob(ctx);
  },
});

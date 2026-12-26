// AI Interview job entrypoint: LiveKit voice session with Deepgram STT/TTS and
// OpenRouter (DeepSeek) LLM, transcript persistence, timers, silence watchdog,
// reconnect grace, usage accounting and guarded attempt finalization.

import './bootstrap';
import { createGoodbyeScheduler } from './goodbye';
import { checkpointPersistenceFailed, finalizationMessage, waitForPersistence } from './recovery';

import {
  Agent,
  AgentSession,
  AgentSessionEventTypes,
  StopResponse,
  ToolResult,
  defineAgent,
  tool,
  type CloseEvent,
  type ChatContext,
  type ChatMessage,
  type ConversationItemAddedEvent,
  type ErrorEvent,
  type JobContext,
  type JobProcess,
  type MetricsCollectedEvent,
  type RunContext,
  type UserInputTranscribedEvent,
  type UserStateChangedEvent,
  type AgentStateChangedEvent,
} from '@livekit/agents';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import { VAD } from '@livekit/agents-plugin-silero';
import { randomUUID } from 'node:crypto';
import { RoomEvent, type RemoteParticipant, type Room } from '@livekit/rtc-node';
import { z } from 'zod';
import { sql } from '../../lib/db';
import {
  INTERVIEW_CONTROL_TOPIC,
  INTERVIEW_CUE_PREFIX,
  INTERVIEW_END_REASONS,
  INTERVIEW_SILENCE_COUNTDOWN_SECONDS,
  INTERVIEW_STATUS_TOPIC,
  INTERVIEW_WORKER_CLAIM_TIMEOUT_MS,
  encodeInterviewMessage,
  estimateInterviewCostUsd,
  getInterviewTiming,
  interviewParticipantIdentity,
  interviewWrapupReason,
  normalizeInterviewLevel,
  parseInterviewMessage,
  parseInterviewPlan,
  type InterviewEndReason,
  type InterviewCheckpointProgress,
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
  buildWrapupInstruction,
  sanitizeCandidateName,
} from '../../lib/interview-prompt';
import {
  interviewTurnMetricsEnabled,
  missingProviderEnv,
  providerLabels,
  readInterviewBuildId,
  readInterviewDecisionDeadline,
  readInterviewFlow,
  readProviderConfig,
  type ProviderConfig,
} from './config';
import { CheckpointTracker } from '../../lib/interview-checkpoints';
import { FINISH_INTERVIEW_TOOL, InterviewTurnAgent } from './interview-turn';
import { createInterviewModel } from './interview-model';
import { createReferenceInterviewTools } from './reference-interview';
import { attachTurnMetrics, TurnMetrics } from './turn-metrics';
import { preloadInterviewVad, resolveInterviewTurnPolicy } from './turn-policy';
import { buildDecisionOpening } from './response-style';

class ReferenceInterviewAgent extends Agent {
  constructor(options: ConstructorParameters<typeof Agent>[0], private readonly timing?: TurnMetrics) {
    super(options);
  }

  override async onUserTurnCompleted(chatCtx: ChatContext, message: ChatMessage): Promise<void> {
    this.timing?.confirm(message.id);
    await super.onUserTurnCompleted(chatCtx, message);
  }
}

type SileroVad = Awaited<ReturnType<typeof VAD.load>>;

type InterviewProcessData = {
  vad?: SileroVad;
};

const WAIT_FOR_STUDENT_MS = 60_000;
const OPENING_SPEAK_TIMEOUT_MS = 30_000;
const SILENCE_SPEAK_TIMEOUT_MS = 10_000;
const WRAPUP_SPEAK_TIMEOUT_MS = 60_000;
const GOODBYE_SPEAK_TIMEOUT_MS = 10_000;
const SILENCE_CHECK_INTERVAL_MS = 2_000;
const STATUS_FLUSH_MS = 400;
const SESSION_CLOSE_TIMEOUT_MS = 6_000;
const TRANSCRIPT_FLUSH_TIMEOUT_MS = 1_500;
const ROOM_DISCONNECT_TIMEOUT_MS = 2_500;

const END_MESSAGES: Record<InterviewEndReason, string> = {
  completed: 'Interview complete. Thank you for your time.',
  incomplete: 'Interview time ended before all required questions were covered.',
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
  checkpointProgress?: InterviewCheckpointProgress,
  silenceCountdownSeconds?: number | null,
): Promise<void> {
  try {
    if (!(room as unknown as { isConnected?: boolean }).isConnected) return;
    const payload: InterviewStatusMessage = {
      type: 'status',
      state,
      message,
      ...(reason ? { reason } : {}),
      ...(checkpointProgress ? { checkpointProgress } : {}),
      silenceCountdownSeconds,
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
  const flow = readInterviewFlow();
  const turnMetrics = interviewTurnMetricsEnabled()
    ? new TurnMetrics((trace) => logInfo('Interview turn timing', { flow, ...trace }))
    : undefined;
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
      await sql`select id, student_id, level, started_at, ended_at, end_reason, plan_json from interview_attempts where id=${meta.attemptId}`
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
    update interview_attempts set worker_claimed_at=${claimAt}
    where id=${meta.attemptId} and ended_at is null
      and worker_claimed_at is null and started_at > ${claimAt - INTERVIEW_WORKER_CLAIM_TIMEOUT_MS}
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
  let decisionAgent: InterviewTurnAgent | undefined;
  let providerConfig: ProviderConfig | null = readProviderConfig();
  const state = {
    attemptId: meta.attemptId,
    startedAt,
    seq: 0,
    seenItems: new Set<string>(),
    finishPromise: null as Promise<void> | null,
    dbPromise: null as Promise<void> | null,
    dbDone: false,
    dbReason: null as InterviewEndReason | null,
    messageChain: Promise.resolve() as Promise<void>,
    messagePersistenceFailed: false,
    checkpointPersistenceFailed: false,
    progressChain: Promise.resolve() as Promise<void>,
    plan: null as InterviewPlan | null,
    tracker: null as CheckpointTracker | null,
    cueMessages: new Set<string>(),
    disconnectStatusSent: false,
    cueToken: randomUUID().replace(/-/g, '').slice(0, 12),
  };
  const metricsFallback = { llmInput: 0, llmOutput: 0, sttMs: 0, ttsChars: 0 };
  const decisionUsage = { llmInput: 0, llmOutput: 0 };
  const timers: {
    wrapup?: NodeJS.Timeout;
    hardCap?: NodeJS.Timeout;
    watchdog?: NodeJS.Timeout;
    silenceEnd?: NodeJS.Timeout;
    reconnect?: NodeJS.Timeout;
  } = {};

  let roomDisconnected = false;
  let openingDone = false;
  let wrappingUp = false;
  let toolEndRequested = false;
  let silenceBasisAt = Date.now();
  let silencePromptInFlight = false;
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
    if (timers.silenceEnd) {
      clearTimer('silenceEnd');
      void publishStatus(room, 'listening', '', undefined, undefined, null);
    }
  }

  function requiredRemaining(): InterviewPlanCheckpoint[] {
    return state.tracker?.requiredRemaining ?? [];
  }

  function enqueueMessage(role: 'user' | 'assistant', rawText: string): void {
    const text = rawText.trim().slice(0, 12_000);
    if (!text) return;
    // Defense in depth: synthetic platform cues are never part of the stored transcript.
    if (role === 'user' && state.cueMessages.has(text)) return;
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
          state.messagePersistenceFailed = true;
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
    llmInput += decisionUsage.llmInput;
    llmOutput += decisionUsage.llmOutput;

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
        const updated = await sql`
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
          returning end_reason
        `;
        if (!updated.length) {
          const existing = await sql`select ended_at, end_reason from interview_attempts where id=${state.attemptId}`;
          if (!existing.length || existing[0].ended_at == null || existing[0].end_reason !== reason) {
            throw new Error('Attempt finalization conflicts with its stored state.');
          }
        }
        state.dbDone = true;
        state.dbReason = reason;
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

  async function closeSessionBounded(activeSession: AgentSession | null): Promise<boolean> {
    if (!activeSession) return true;
    try {
      return await waitForPersistence(activeSession.close(), SESSION_CLOSE_TIMEOUT_MS);
    } catch {
      return false;
    }
  }

  async function speakInstruction(
    activeSession: AgentSession,
    instructions: string,
    timeoutMs: number,
    kind: 'greeting' | 'wrap_up',
  ): Promise<void> {
    try {
      // Send instruction-only turns as a synthetic user message (prefixed as an
      // interviewer cue). System-only chats make reasoning models leak their
      // scratchpad into the spoken reply or answer with nothing at all.
      const cue = `${INTERVIEW_CUE_PREFIX} [${state.cueToken}] ${instructions}`;
      state.cueMessages.add(cue);
      const handle = activeSession.generateReply({
        userInput: cue,
        tools: [],
        allowInterruptions: false,
      });
      turnMetrics?.labelSpeech(handle.id, kind);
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
    decisionAgent?.invalidateDecision();

    state.finishPromise = (async () => {
      clearAllTimers();
      // Stop the voice session promptly (also halts any in-flight generation/TTS).
      const activeSession = session;
      const sessionClosed = await closeSessionBounded(activeSession);
      await sleep(STATUS_FLUSH_MS);

      // Let queued transcript and checkpoint writes drain before finalizing the attempt row.
      const [messagesSaved, progressSaved] = await Promise.all([
        waitForPersistence(state.messageChain, TRANSCRIPT_FLUSH_TIMEOUT_MS),
        waitForPersistence(state.progressChain, TRANSCRIPT_FLUSH_TIMEOUT_MS),
      ]);
      const finalReason = sessionClosed && messagesSaved && progressSaved && !state.messagePersistenceFailed && !state.checkpointPersistenceFailed ? reason : 'error';

      // Snapshot usage after the session is closed so final metrics are included.
      const usage = collectUsageSnapshot();
      const finalized = await waitForPersistence(
        finalizeAttemptRecord(finalReason, { durationOverrideSeconds: options.durationOverrideSeconds, usage }),
        TRANSCRIPT_FLUSH_TIMEOUT_MS,
      );
      if (!finalized && !state.dbPromise) {
        await waitForPersistence(
          finalizeAttemptRecord(finalReason, { durationOverrideSeconds: options.durationOverrideSeconds, usage }),
          TRANSCRIPT_FLUSH_TIMEOUT_MS,
        );
      }
      const publishedReason = state.dbReason ?? 'error';
      const message = state.dbDone ? (publishedReason === reason ? (options.message ?? END_MESSAGES[reason]) : END_MESSAGES[publishedReason]) : finalizationMessage(false);
      const statusState: InterviewStatusMessage['state'] = publishedReason === 'error' ? 'error' : 'ended';
      await publishStatus(room, statusState, message, publishedReason, state.tracker?.progress);
      await sleep(STATUS_FLUSH_MS);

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

  const scheduleGoodbye = createGoodbyeScheduler({
    isClosing: () => wrappingUp || toolEndRequested || Boolean(state.finishPromise),
    beginClosing: () => {
      toolEndRequested = true;
      clearTimer('wrapup');
      clearTimer('silenceEnd');
    },
    hasFinished: () => Boolean(state.finishPromise),
    labelGoodbye: id => turnMetrics?.labelSpeech(id, 'goodbye'),
    waitForGoodbye: work => withTimeout(work, GOODBYE_SPEAK_TIMEOUT_MS, 'goodbye playout'),
    onError: error => logWarn('Could not play the interview goodbye.', error),
    finish,
  });

  async function checkSilence(): Promise<void> {
    if (!openingDone || wrappingUp || toolEndRequested || state.finishPromise || !session) return;
    if (silencePromptInFlight || timers.silenceEnd || timers.reconnect || session.userState === 'speaking') return;
    if (session.agentState === 'speaking' || session.agentState === 'thinking') return;
    const quietSince = silenceBasisAt;
    const quietMs = Date.now() - quietSince;
    if (quietMs < meta.silencePromptSeconds * 1000) return;
    const countdownMs = INTERVIEW_SILENCE_COUNTDOWN_SECONDS * 1000;
    if (elapsedMs() + SILENCE_SPEAK_TIMEOUT_MS + countdownMs >= meta.wrapupSeconds * 1000) return;

    silencePromptInFlight = true;
    try {
      logInfo('Silence watchdog checking on student', { quietSeconds: Math.round(quietMs / 1000) });
      const handle = session.say('Are you still there?', { allowInterruptions: true, addToChatCtx: true });
      turnMetrics?.labelSpeech(handle.id, 'silence_prompt');
      let playoutFinished = false;
      const playout = handle.waitForPlayout().then(() => { playoutFinished = true; });
      await withTimeout(playout, SILENCE_SPEAK_TIMEOUT_MS, 'silence check playout');
      if (!playoutFinished) handle.interrupt();
    } catch (error) {
      logWarn('Could not play silence check.', error);
    } finally {
      silencePromptInFlight = false;
    }
    if (silenceBasisAt !== quietSince || wrappingUp || toolEndRequested || state.finishPromise) return;

    timers.silenceEnd = setTimeout(() => { void finish('silence_timeout'); }, countdownMs);
    await publishStatus(room, 'listening', '', undefined, undefined, INTERVIEW_SILENCE_COUNTDOWN_SECONDS);
  }

  function startWatchdog(): void {
    clearTimer('watchdog');
    timers.watchdog = setInterval(() => {
      void checkSilence();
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
    decisionAgent?.invalidateDecision();
    clearTimer('wrapup');
    clearTimer('silenceEnd');
    // Give the wrap-up speech the remaining hard-cap window, then force the hard stop.
    scheduleHardCapTimer();

    await publishStatus(room, 'wrapping_up', START_MESSAGES.wrappingUp);
    if (session) {
      const remaining = Math.max(5_000, Math.min(WRAPUP_SPEAK_TIMEOUT_MS, meta.maxDurationSeconds * 1000 - elapsedMs()));
      logInfo('Starting wrap-up');
      await speakInstruction(session, buildWrapupInstruction(meta.studentName), remaining, 'wrap_up');
    }
    if (state.finishPromise) return;
    await withTimeout(state.progressChain, TRANSCRIPT_FLUSH_TIMEOUT_MS, 'checkpoint flush');
    logInfo('Wrap-up finished; ending interview');
    await finish(interviewWrapupReason(requiredRemaining().length, state.tracker?.isWriting));
  }

  // ---------------------------------------------------------------------------
  // Room handlers (registered before connect so no early event is missed)
  // ---------------------------------------------------------------------------
  room.on(RoomEvent.DataReceived, (payloadArg, participantArg, _kindArg, topicArg) => {
    try {
      if (topicArg !== INTERVIEW_CONTROL_TOPIC) return;
      if (state.finishPromise) return;
      const message = parseInterviewMessage<{ type?: string }>(payloadArg);
      if (!message) return;
      if (message.type === 'microphone_failed') {
        if (participantArg?.identity !== studentIdentity) return;
        if (participantArg.trackPublications.size > 0) return;
        void finish('error', { message: 'Microphone setup failed. Check microphone permissions and try again.', durationOverrideSeconds: 0 });
        return;
      }
      if (message.type !== 'end') return;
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
      decisionAgent?.invalidateDecision();
      resetStudentActivity();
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
        void publishStatus(room, 'listening', START_MESSAGES.reconnected, undefined, undefined, null);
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
    decisionAgent?.invalidateDecision();
    try {
      if (state.finishPromise) {
        await withTimeout(state.finishPromise, 9_000, 'finish during shutdown');
      }
      if (state.dbPromise) {
        await withTimeout(state.dbPromise, 5_000, 'db finalize during shutdown');
      }
      if (state.dbDone) return;
      logWarn('Job shutting down before finish(); recording an error-exempt attempt.');
      await publishStatus(room, 'error', finalizationMessage(false), 'error');
      await waitForPersistence(finalizeAttemptRecord('error', { usage: collectUsageSnapshot() }), 5_000);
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
        await waitForPersistence(finalizeAttemptRecord('error', { durationOverrideSeconds: 0, usage: emptyUsageSnapshot() }), 5_000);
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
      let plan = attemptRow.plan_json ? parseInterviewPlan(attemptRow.plan_json) : null;
      if (attemptRow.plan_json && !plan) throw new Error('Saved interview plan is invalid.');
      if (!plan) {
        const prior = await priorQuestionIds(meta.studentId, meta.attemptId);
        const activeSecondsRemaining = Math.max(0, meta.wrapupSeconds - elapsedMs() / 1000);
        plan = await buildInterviewPlan(meta.level, activeSecondsRemaining, prior);
        if (plan) await saveInterviewPlan(meta.attemptId, plan);
      }
      if (!plan) {
        logError('No active interview questions are configured for this level.', { level: meta.level });
        await finish('error', {
          message: "AI Interview isn't ready for this level yet. Please ask your admin to add its questions, then try again.",
        });
        await withTimeout(donePromise, 1_000, 'done');
        return;
      }
      state.plan = plan;
      const statuses = await checkpointStatuses(meta.attemptId);
      state.tracker = new CheckpointTracker(plan.checkpoints, statuses, async (id, status) => {
        try {
          await markCheckpoint(state.attemptId, id, status);
        } catch (error) {
          logWarn('Could not persist checkpoint progress.', error);
          throw error;
        }
      });
      await publishStatus(room, 'listening', '', undefined, state.tracker.progress);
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
        await finish('error', {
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

    await publishStatus(room, 'connected', '', undefined, state.tracker?.progress);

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
      buildId: readInterviewBuildId(),
      flow,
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
      flow,
      level: meta.level,
      candidateName: meta.studentName,
      maxSeconds: meta.maxDurationSeconds,
      wrapupSeconds: meta.wrapupSeconds,
      cueToken: state.cueToken,
      plan: state.plan,
    });

    let newSession: AgentSession;
    let sessionModel: ReturnType<typeof createInterviewModel>;
    let decisionModel: ReturnType<typeof createInterviewModel>;
    try {
      const { turnHandling, diagnostics } = await resolveInterviewTurnPolicy({ vad, inferenceExecutor: ctx.inferenceExecutor });
      logInfo('Interview turn policy configured', diagnostics);
      const stt = new deepgram.STT({
        apiKey: providerConfig.deepgramApiKey,
        model: providerConfig.deepgramSttModel,
        language: 'en',
        interimResults: true,
        smartFormat: true,
        punctuate: true,
      });
      sessionModel = createInterviewModel(providerConfig);
      decisionModel = flow === 'decision' ? createInterviewModel(providerConfig) : sessionModel;
      if (flow === 'decision') {
        decisionModel.on('metrics_collected', (metrics) => {
          decisionUsage.llmInput += toCount(metrics.promptTokens);
          decisionUsage.llmOutput += toCount(metrics.completionTokens);
        });
      }
      const tts = new deepgram.TTS({
        apiKey: providerConfig.deepgramApiKey,
        model: providerConfig.deepgramTtsModel,
        // Env-configurable in the 0.7–1.5 range Deepgram supports.
        speed: providerConfig.deepgramTtsSpeed,
      });
      newSession = new AgentSession({
        ...(vad ? { vad } : {}),
        stt,
        llm: sessionModel,
        tts,
        // We run our own silence watchdog, so do not let the SDK mark the user "away".
        userAwayTimeout: null,
        turnHandling,
      });
    } catch (error) {
      logError('Could not create the agent session.', error);
      await finish('error', {
        message: "The AI interviewer couldn't start. This attempt doesn't count toward your weekly limit.",
      });
      return;
    }

    session = newSession;
    if (turnMetrics) attachTurnMetrics(session, turnMetrics);

    // This tool is emitted only by InterviewTurnAgent after its worker-side checks.
    const finishTool = tool({
      name: FINISH_INTERVIEW_TOOL,
      description: 'Play the worker goodbye and close the session.',
      parameters: z.object({ reason: z.enum(['completed', 'student_left']), turnId: z.string().min(1) }),
      execute: async ({ reason, turnId }, { ctx }) => {
        if (!decisionAgent?.takeFinishDecision(turnId, reason) || (reason === 'completed' && requiredRemaining().length)) {
          throw new StopResponse();
        }
        scheduleGoodbye(reason, ctx);
        return new ToolResult(undefined, { replyRequired: false });
      },
    });
    decisionAgent = flow === 'decision' ? new InterviewTurnAgent({
      instructions: systemPrompt,
      tools: [finishTool],
      tracker: state.tracker!,
      model: decisionModel,
      timing: turnMetrics,
      decisionDeadlineMs: readInterviewDecisionDeadline(),
      isCue: (text) => state.cueMessages.has(text),
      isActive: () => openingDone && !wrappingUp && !toolEndRequested && !state.finishPromise && !timers.reconnect,
      onSave: (work) => { state.progressChain = work.then((result) => { state.checkpointPersistenceFailed = checkpointPersistenceFailed(state.checkpointPersistenceFailed, result); }, () => { state.checkpointPersistenceFailed = true; }); },
      onProgress: (position, action) => {
        logInfo('Saved checkpoint decision', { attemptId: state.attemptId, position, action });
        if (!wrappingUp && !toolEndRequested && !state.finishPromise) {
          void publishStatus(room, 'listening', '', undefined, state.tracker?.progress);
        }
      },
      onDecisionMiss: (position, attempt, reason) => {
        logWarn('No valid checkpoint decision', { attemptId: state.attemptId, position, attempt, reason });
      },
    }) : undefined;
    const agent = decisionAgent ?? new ReferenceInterviewAgent({
      instructions: systemPrompt,
      tools: [...createReferenceInterviewTools({
        tracker: state.tracker!,
        checkpoints: state.plan?.checkpoints ?? [],
        isClosing: () => wrappingUp || toolEndRequested || Boolean(state.finishPromise),
        onSave: (work) => { state.progressChain = work.then((result) => { state.checkpointPersistenceFailed = checkpointPersistenceFailed(state.checkpointPersistenceFailed, result); }, () => { state.checkpointPersistenceFailed = true; }); },
        timing: turnMetrics,
        onProgress: () => publishStatus(room, 'listening', '', undefined, state.tracker?.progress),
        onFinish: (reason, context) => {
          scheduleGoodbye(reason, context);
        },
      })],
    }, turnMetrics);

    // ---- Session events -------------------------------------------------------
    session.on(AgentSessionEventTypes.UserInputTranscribed, (ev: UserInputTranscribedEvent) => {
      try {
        if (ev.isFinal && typeof ev.transcript === 'string' && ev.transcript.trim()) {
          resetStudentActivity();
        }
      } catch (error) {
        logDebug('UserInputTranscribed handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.UserStateChanged, (ev: UserStateChangedEvent) => {
      try {
        if (ev.newState === 'speaking') decisionAgent?.invalidateDecision();
        if (ev.newState === 'speaking' || ev.oldState === 'speaking') resetStudentActivity();
      } catch (error) {
        logDebug('UserStateChanged handler failed', error);
      }
    });

    session.on(AgentSessionEventTypes.AgentStateChanged, (ev: AgentStateChangedEvent) => {
      if (ev.oldState === 'speaking' && !silencePromptInFlight) silenceBasisAt = Date.now();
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
        if (role === 'user' && state.cueMessages.has(text)) return;
        const key = item.id || `${role}:${String(item.createdAt ?? '')}:${text.slice(0, 40)}`;
        if (state.seenItems.has(key)) return;
        state.seenItems.add(key);
        if (role === 'user') {
          resetStudentActivity();
          if (!decisionAgent) state.tracker?.candidateSpoke(text);
        }
        enqueueMessage(role, text);
        if (role === 'assistant') {
          if (decisionAgent) decisionAgent.interviewerSpoke(item);
          else if (!item.interrupted) state.tracker?.interviewerSpoke(text);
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

    // A resumed attempt may already have persisted its last checkpoint.
    if (!state.tracker?.current) {
      await beginWrapup();
      return;
    }

    // Opening greeting (skipped if the attempt is already close to wrap-up).
    const timeLeftToWrapup = meta.wrapupSeconds * 1000 - elapsedMs();
    if (timeLeftToWrapup > 6_000) {
      await publishStatus(room, 'listening', START_MESSAGES.listening);
      const openingBudget = Math.max(3_000, Math.min(OPENING_SPEAK_TIMEOUT_MS, timeLeftToWrapup - 1_500));
      if (decisionAgent) {
        const greeting = session.say(
          buildDecisionOpening(meta.studentName, meta.maxDurationSeconds, decisionAgent.nextQuestion()),
          { allowInterruptions: false, addToChatCtx: true },
        );
        turnMetrics?.labelSpeech(greeting.id, 'greeting');
        await withTimeout(greeting.waitForPlayout(), openingBudget, 'opening greeting playout');
      } else {
        logInfo('Generating opening greeting');
        await speakInstruction(
          session,
          buildOpeningInstruction(meta.studentName, meta.maxDurationSeconds, state.tracker.currentPrompt ?? state.tracker.current.question),
          openingBudget,
          'greeting',
        );
      }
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
    const vad = await preloadInterviewVad(() => VAD.load(), (error) => {
      logWarn('Could not preload Silero VAD; falling back to STT turn detection.', error);
    });
    if (vad) {
      if (proc.userData) proc.userData.vad = vad;
      logInfo('Silero VAD preloaded');
    }
  },
  entry: async (ctx: JobContext<InterviewProcessData>) => {
    // The first log line includes the bootstrap-loaded env state without printing secrets.
    logInfo('Interview job entrypoint starting', { pid: process.pid });
    await runInterviewJob(ctx);
  },
});

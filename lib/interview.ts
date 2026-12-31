// Shared, dependency-free interview constants and helpers.
// Safe to import from server components, client components and the agent worker.

export const INTERVIEW_AGENT_NAME = 'ai-interviewer';

export const INTERVIEW_MAX_SECONDS = 1800;
export const INTERVIEW_WORKER_CLAIM_TIMEOUT_MS = 60_000;
export const INTERVIEW_WRAPUP_SECONDS = 1500;
export const INTERVIEW_SILENCE_PROMPT_SECONDS = 90;
export const INTERVIEW_SILENCE_COUNTDOWN_SECONDS = 30;
export const WEEKLY_ATTEMPT_CAP = 3;
export const WEEKLY_ATTEMPT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const INTERVIEW_RECONNECT_SECONDS = 60;
export const INTERVIEW_ROOM_EMPTY_TIMEOUT_SECONDS = 300;

export const INTERVIEW_STATUS_TOPIC = 'interview.status';
export const INTERVIEW_CONTROL_TOPIC = 'interview.control';

/**
 * Prefix for interviewer stage directions (opening greeting, silence nudge, wrap-up)
 * that the worker sends as a synthetic user turn. Reasoning models such as
 * deepseek-v4.1-flash return unreliable output when asked to reply to a system-only
 * chat, so instruction-only turns are delivered as a user message with this prefix.
 * They are never candidate speech: the worker skips persisting them and ignores them
 * for the silence watchdog, and the browser client should not display them.
 */
export const INTERVIEW_CUE_PREFIX = '[Interviewer cue - not candidate speech]';

/**
 * True when text is an interviewer cue or an in-progress chunk that could still
 * grow into one (so streamed partial chunks are never shown as student speech).
 */
export function isInterviewCueText(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const trimmed = text.trimStart();
  if (!trimmed) return false;
  if (trimmed.startsWith(INTERVIEW_CUE_PREFIX)) return true;
  return trimmed.startsWith('[') && INTERVIEW_CUE_PREFIX.startsWith(trimmed);
}

export type InterviewLevel = 'early_career' | 'mid' | 'senior';

export const INTERVIEW_LEVELS: ReadonlyArray<{
  key: InterviewLevel;
  label: string;
  summary: string;
  description: string;
}> = [
  {
    key: 'early_career',
    label: 'Early career',
    summary: 'Foundations and potential',
    description: 'Practice for internships and first roles: fundamentals, learning approach, and clear communication.',
  },
  {
    key: 'mid',
    label: 'Mid-level',
    summary: 'Applied experience',
    description: 'Practice for experienced roles: applied problem solving, ownership, trade-offs, and collaboration.',
  },
  {
    key: 'senior',
    label: 'Senior',
    summary: 'Depth and impact',
    description: 'Practice for senior roles: system design, ambiguity, technical leadership, and business impact.',
  },
];

export function normalizeInterviewLevel(value: unknown): InterviewLevel {
  const key = String(value ?? '').trim();
  return INTERVIEW_LEVELS.some((level) => level.key === key) ? (key as InterviewLevel) : 'early_career';
}

export function interviewLevelLabel(value: unknown): string {
  const key = normalizeInterviewLevel(value);
  return INTERVIEW_LEVELS.find((level) => level.key === key)?.label ?? 'Early career';
}

/** Phases an admin-authored interview question can belong to. */
export const INTERVIEW_QUESTION_PHASES = [
  'background',
  'behavioral',
  'problemsolving',
  'technical',
  'closing',
] as const;
export type InterviewQuestionPhase = (typeof INTERVIEW_QUESTION_PHASES)[number];

export function normalizeInterviewQuestionPhase(value: unknown): InterviewQuestionPhase {
  const key = String(value ?? '').trim();
  return INTERVIEW_QUESTION_PHASES.some((phase) => phase === key)
    ? (key as InterviewQuestionPhase)
    : 'behavioral';
}

/**
 * A configured follow-up. Existing follow-ups were written assuming every row was
 * probed, so legacy strings and untagged objects migrate as required until an admin
 * marks them optional (or authors an `optional:` prefix).
 */
export type InterviewFollowUp = {
  text: string;
  required: boolean;
};

/** One admin-authored question = one checkpoint the worker tracks during a call. */
export type InterviewPlanCheckpoint = {
  id: number;
  phase: InterviewQuestionPhase;
  question: string;
  followUps: InterviewFollowUp[];
  required: boolean;
};

/** Immutable per-attempt snapshot so admin edits never change an in-flight interview. */
export type InterviewPlan = {
  version: 1;
  level: InterviewLevel;
  checkpoints: InterviewPlanCheckpoint[];
};

function boundedText(value: unknown, max: number): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .split(INTERVIEW_CUE_PREFIX)
    .join('a platform note')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Parse follow-ups in both the legacy string array and the explicit object shape. */
export function parseInterviewFollowUps(raw: unknown): InterviewFollowUp[] {
  if (!Array.isArray(raw)) return [];
  const followUps: InterviewFollowUp[] = [];
  for (const item of raw.slice(0, 6)) {
    let text = '';
    let required = true;
    if (typeof item === 'string') {
      text = boundedText(item, 400);
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      text = boundedText(record.text, 400);
      required = record.required !== false;
    } else {
      continue;
    }
    const optionalPrefix = /^optional\s*:\s*/i.exec(text);
    const requiredPrefix = /^required\s*:\s*/i.exec(text);
    if (optionalPrefix) {
      required = false;
      text = text.slice(optionalPrefix[0].length).trim();
    } else if (requiredPrefix) {
      required = true;
      text = text.slice(requiredPrefix[0].length).trim();
    }
    if (!text) continue;
    followUps.push({ text: text.slice(0, 400), required });
  }
  return followUps;
}

/** Parse a stored plan defensively; plans are read by the worker, not just written by us. */
export function parseInterviewPlan(raw: unknown): InterviewPlan | null {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    if (Number(record.version) !== 1) return null;
    const rawCheckpoints = Array.isArray(record.checkpoints) ? record.checkpoints : [];
    const checkpoints: InterviewPlanCheckpoint[] = [];
    for (const item of rawCheckpoints) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const id = Number(row.id);
      const question = boundedText(row.question, 1200);
      if (!Number.isInteger(id) || id < 1 || !question) continue;
      const followUps = parseInterviewFollowUps(row.followUps);
      checkpoints.push({
        id,
        phase: normalizeInterviewQuestionPhase(row.phase),
        question,
        followUps,
        required: Boolean(row.required),
      });
    }
    if (!checkpoints.length) return null;
    return { version: 1, level: normalizeInterviewLevel(record.level), checkpoints };
  } catch {
    return null;
  }
}

export type InterviewEndReason =
  | 'completed'
  | 'incomplete'
  | 'student_left'
  | 'silence_timeout'
  | 'hard_cap'
  | 'error';

export const INTERVIEW_END_REASONS: InterviewEndReason[] = [
  'completed',
  'incomplete',
  'student_left',
  'silence_timeout',
  'hard_cap',
  'error',
];

/** Timed wrap-up is complete only when all selected required checkpoints are saved. */
export function interviewWrapupReason(requiredRemaining: number, checkpointWritePending = false): InterviewEndReason {
  return requiredRemaining > 0 || checkpointWritePending ? 'incomplete' : 'completed';
}

/**
 * Network/infrastructure failures (`error`) do not consume a weekly attempt.
 * Every other end path (including silence timeouts and hard caps) does.
 */
export function endReasonCountsTowardCap(reason: unknown): boolean {
  return String(reason ?? '') !== 'error';
}

export type InterviewStatusState =
  | 'connecting'
  | 'connected'
  | 'listening'
  | 'wrapping_up'
  | 'ended'
  | 'error';

export type InterviewStatusMessage = {
  type: 'status';
  state: InterviewStatusState;
  message: string;
  reason?: InterviewEndReason | string;
  checkpointProgress?: InterviewCheckpointProgress;
  silenceCountdownSeconds?: number | null;
  at?: number;
};

export type InterviewCheckpointStatus =
  | 'asked'
  | 'asked:1'
  | 'asked:2'
  | 'primary_only'
  | `followup_covered:${number}`
  | `followup_partial_covered:${number}`
  | `probe_covered:${number}`
  | `probe:${number}`
  | `followup:${number}`
  | `followup_unassessed:${number}`
  | `followup_partial:${number}`
  | 'covered'
  | 'partial'
  | 'unassessed'
  | 'not_demonstrated'
  | 'declined'
  | 'skipped';

export type InterviewCheckpointProgress = {
  total: number;
  completed: number;
  current: number | null;
  checkpoints: Array<'upcoming' | 'current' | 'covered' | 'partial' | 'unassessed' | 'not_demonstrated' | 'declined' | 'skipped'>;
};

export type InterviewControlMessage = {
  type: 'end' | 'microphone_failed';
};

export function parseInterviewMessage<T = unknown>(data: unknown): T | null {
  try {
    let text: string;
    if (typeof data === 'string') text = data;
    else if (data instanceof Uint8Array) text = new TextDecoder().decode(data);
    else if (data instanceof ArrayBuffer) text = new TextDecoder().decode(new Uint8Array(data));
    else return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function encodeInterviewMessage(message: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(message));
}

export type InterviewTiming = {
  maxSeconds: number;
  wrapupSeconds: number;
  silencePromptSeconds: number;
  weeklyAttemptCap: number;
  reconnectSeconds: number;
};

function envInt(env: Record<string, string | undefined>, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

/**
 * Server/agent-side timing. Defaults are the production values; the env overrides
 * let local testing shorten the timers without editing code.
 */
export function getInterviewTiming(env: Record<string, string | undefined> = process.env, trial = false): InterviewTiming {
  const maxSeconds = envInt(env, 'INTERVIEW_MAX_SECONDS', INTERVIEW_MAX_SECONDS, 15, 7200);
  const defaultWrapup = Math.max(5, maxSeconds - 300);
  const wrapupSeconds = Math.min(
    maxSeconds - 1,
    envInt(env, 'INTERVIEW_WRAPUP_SECONDS', defaultWrapup, 1, maxSeconds - 1),
  );
  const silencePromptSeconds = envInt(env, 'INTERVIEW_SILENCE_PROMPT_SECONDS', INTERVIEW_SILENCE_PROMPT_SECONDS, 5, 3600);
  const weeklyAttemptCap = envInt(env, 'WEEKLY_ATTEMPT_CAP', WEEKLY_ATTEMPT_CAP, 0, 100);
  return {
    maxSeconds: trial ? 600 : maxSeconds,
    wrapupSeconds: trial ? 540 : wrapupSeconds,
    silencePromptSeconds,
    weeklyAttemptCap,
    reconnectSeconds: INTERVIEW_RECONNECT_SECONDS,
  };
}

export function formatInterviewSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function interviewRoomName(studentId: number): string {
  return `interview-${studentId}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function interviewParticipantIdentity(studentId: number): string {
  return `student-${studentId}`;
}

export type InterviewJobMetadata = {
  attemptId: number;
  studentId: number;
  level: InterviewLevel;
  studentName?: string;
  maxDurationSeconds: number;
  wrapupSeconds: number;
  silencePromptSeconds: number;
  reconnectSeconds: number;
};

export type InterviewUsageTotals = {
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  ttsCharacters: number;
};

export type InterviewGradeDimension = {
  name: string;
  score: number;
  feedback: string;
};

export type InterviewGradeVerdict = 'strong_yes' | 'yes' | 'mixed' | 'no';

export type InterviewQuestionAssessment = {
  questionId: number;
  question: string;
  rubric: string;
  status: 'assessed' | 'not_assessed';
  score: number | null;
  evidence: string;
};

export type InterviewGrade = {
  overallScore: number | null;
  verdict: InterviewGradeVerdict;
  summary: string;
  dimensions: InterviewGradeDimension[];
  strengths: string[];
  improvements: string[];
  nextSteps: string[];
  gradedAt: number;
  model: string;
  questions?: InterviewQuestionAssessment[];
};

/** Normalize the grade JSON stored on an attempt; returns null for missing or malformed data. */
export function parseStoredGrade(raw: unknown): InterviewGrade | null {
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(String(raw)) as Partial<InterviewGrade>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.summary !== 'string' && !Array.isArray(parsed.dimensions)) return null;
    const verdicts: InterviewGradeVerdict[] = ['strong_yes', 'yes', 'mixed', 'no'];
    const verdict = verdicts.includes(parsed.verdict as InterviewGradeVerdict)
      ? (parsed.verdict as InterviewGradeVerdict)
      : 'mixed';
    const boundedScore = (value: unknown) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    return {
      overallScore: parsed.overallScore === null ? null : boundedScore(parsed.overallScore),
      verdict,
      summary: String(parsed.summary ?? ''),
      dimensions: Array.isArray(parsed.dimensions)
        ? parsed.dimensions
            .map((item) => ({
              name: String((item as { name?: unknown })?.name ?? '').trim(),
              score: boundedScore((item as { score?: unknown })?.score),
              feedback: String((item as { feedback?: unknown })?.feedback ?? ''),
            }))
            .filter((item) => item.name)
        : [],
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map((item) => String(item)) : [],
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map((item) => String(item)) : [],
      nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps.map((item) => String(item)) : [],
      gradedAt: Number(parsed.gradedAt) || 0,
      model: String(parsed.model ?? ''),
      questions: Array.isArray(parsed.questions) ? parsed.questions.filter((item) => (
        item && Number.isInteger(item.questionId) && typeof item.question === 'string' &&
        typeof item.rubric === 'string' && (item.status === 'assessed' || item.status === 'not_assessed') &&
        (item.score === null || (typeof item.score === 'number' && Number.isFinite(item.score) && item.score >= 0 && item.score <= 100)) &&
        typeof item.evidence === 'string'
      )) : undefined,
    };
  } catch {
    return null;
  }
}

function envFloat(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Rough USD estimate for cost guardrails/visibility. Rates are configurable because
 * provider pricing changes; defaults are documented in `.env.example`.
 * Defaults assume Deepgram Aura-1 TTS ($0.015 / 1k characters) and Nova-2 STT.
 */
export function estimateInterviewCostUsd(
  usage: InterviewUsageTotals,
  env: Record<string, string | undefined> = process.env,
): number {
  const llmInPerM = envFloat(env, 'INTERVIEW_LLM_INPUT_USD_PER_M', 0.034);
  const llmOutPerM = envFloat(env, 'INTERVIEW_LLM_OUTPUT_USD_PER_M', 0.6);
  const sttPerMin = envFloat(env, 'INTERVIEW_STT_USD_PER_MIN', 0.006);
  const ttsPer1kChars = envFloat(env, 'INTERVIEW_TTS_USD_PER_1K_CHARS', 0.015);
  const usd =
    (Math.max(0, usage.llmInputTokens) / 1_000_000) * llmInPerM +
    (Math.max(0, usage.llmOutputTokens) / 1_000_000) * llmOutPerM +
    (Math.max(0, usage.sttSeconds) / 60) * sttPerMin +
    (Math.max(0, usage.ttsCharacters) / 1_000) * ttsPer1kChars;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/** Display helper for the rough USD usage estimate shown on the student and admin sides. */
export function formatInterviewCostUsd(usd: number): string {
  const value = Number.isFinite(usd) && usd > 0 ? usd : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value);
}

'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Room as LiveKitRoom, TextStreamReader } from 'livekit-client';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BatteryLow,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  LoaderCircle,
  LockKeyhole,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RotateCcw,
  ShieldCheck,
  Timer,
  VolumeX,
} from 'lucide-react';
import {
  INTERVIEW_CONTROL_TOPIC,
  INTERVIEW_SILENCE_COUNTDOWN_SECONDS,
  INTERVIEW_STATUS_TOPIC,
  encodeInterviewMessage,
  formatInterviewSeconds,
  isInterviewCueText,
  normalizeInterviewLevel,
  parseInterviewMessage,
  type InterviewLevel,
  type InterviewCheckpointProgress,
  type InterviewStatusMessage,
} from '@/lib/interview';
import { InterviewFullscreen, useInterviewBattery, useInterviewWakeLock } from './interview-device';

export type InterviewLevelOption = {
  key: InterviewLevel;
  label: string;
  summary: string;
  description: string;
};

export type InterviewAttemptSummary = {
  id: number;
  levelLabel: string;
  whenLabel: string;
  durationSeconds: number;
  endReason: string;
  counted: boolean;
  grade: { score: number; summary: string } | null;
};

type InterviewClientProps = {
  initialLevel: InterviewLevel;
  levels: ReadonlyArray<InterviewLevelOption>;
  maxSeconds: number;
  wrapupSeconds: number;
  trial: boolean;
  locked: boolean;
  weeklyCap: number;
  used: number;
  remaining: number;
  bonusAvailable: number;
  recentAttempts: InterviewAttemptSummary[];
};

type Phase = 'idle' | 'starting' | 'active' | 'ended';
type Speaker = 'interviewer' | 'student';

type TranscriptEntry = {
  key: string;
  streamId: string;
  speaker: Speaker;
  text: string;
  interim: boolean;
  order: number;
};

type TranscriptSegment = {
  key: string;
  speaker: Speaker;
  text: string;
  interim: boolean;
};

type QuestionExchange = {
  question: string;
  responses: TranscriptSegment[];
};

type Outcome = {
  reason: string;
  message?: string;
  durationSeconds?: number;
  connectionLost?: boolean;
};

type TokenPayload = {
  token: string;
  serverUrl: string;
  level?: string;
  maxSeconds?: number;
  wrapupSeconds?: number;
};

type Timers = {
  tick?: number;
  silenceTick?: number;
  endFallback?: number;
  disconnect?: number;
  agentLeft?: number;
  transcript?: number;
  speaking?: number;
};

// lk.transcription text streams: delta streams for agent speech, full-text replacement
// streams for student STT. Finality is carried by this attribute when present; a stream
// close only implies finality when the attribute is absent.
const TRANSCRIPTION_TOPIC = 'lk.transcription';
const SEGMENT_ID_ATTR = 'lk.segment_id';
const FINAL_ATTR = 'lk.transcription_final';

const MAX_TRANSCRIPT_SEGMENTS = 50;
const TRANSCRIPT_FLUSH_MS = 70;
const END_FALLBACK_MS = 8000;
const DISCONNECT_DELAY_MS = 600;
const AGENT_LEFT_GRACE_MS = 2500;
const TIME_UP_GRACE_SECONDS = 20;
const SPEAKING_RELEASE_MS = 650;
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function normalizeCheckpointProgress(value: unknown): InterviewCheckpointProgress | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const total = Number(record.total);
  const steps = record.checkpoints;
  const allowed = ['upcoming', 'current', 'covered', 'skipped'];
  if (!Number.isInteger(total) || total < 1 || total > 12 || !Array.isArray(steps) || steps.length !== total) return null;
  if (!steps.every((step) => typeof step === 'string' && allowed.includes(step))) return null;
  const completed = steps.filter((step) => step === 'covered').length;
  const current = steps.indexOf('current');
  return {
    total,
    completed,
    current: current < 0 ? null : current + 1,
    checkpoints: steps as InterviewCheckpointProgress['checkpoints'],
  };
}

const SPEAKER_LABELS: Record<Speaker, string> = {
  interviewer: 'Maya · AI interviewer',
  student: 'You',
};

function unwrapTimedString(line: string): string | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && typeof (parsed as { text?: unknown }).text === 'string') {
      return (parsed as { text: string }).text;
    }
  } catch {
    // Not JSON after all: ordinary transcript text that happens to be wrapped in braces.
  }
  return undefined;
}

/**
 * Mirrors the SDK's transcript stream decoder: agent workers running with `json_format`
 * wrap each write as a newline-terminated JSON TimedString (`{"text": "..."}`). Plain
 * text streams pass through unchanged.
 */
class TranscriptChunkDecoder {
  private jsonMode: boolean | undefined;
  private buffered = '';

  push(chunk: string): string {
    if (this.jsonMode === undefined) {
      this.jsonMode = chunk.trim() === '' ? undefined : chunk.trim().startsWith('{"');
    }
    if (!this.jsonMode) return chunk;
    this.buffered += chunk;
    const lines = this.buffered.split('\n');
    this.buffered = lines.pop() ?? '';
    return lines.map((line) => unwrapTimedString(line) ?? `${line}\n`).join('');
  }

  flush(): string {
    const rest = this.buffered;
    this.buffered = '';
    return unwrapTimedString(rest) ?? rest;
  }
}

function endReasonLabel(reason: string): string {
  switch (reason) {
    case 'completed':
      return 'Completed';
    case 'incomplete':
      return 'Time ended before all required questions';
    case 'student_left':
      return 'Ended early';
    case 'silence_timeout':
      return 'Ended after silence';
    case 'hard_cap':
      return 'Time limit reached';
    case 'error':
      return 'Connection error · did not count';
    default:
      return 'Ended';
  }
}

function outcomeCopy(outcome: Outcome): {
  title: string;
  body: string;
  detail?: string;
  tone: 'success' | 'neutral' | 'error';
} {
  const custom = typeof outcome.message === 'string' && outcome.message.trim() ? outcome.message.trim() : '';
  switch (outcome.reason) {
    case 'completed':
      return {
        tone: 'success',
        title: 'Interview complete',
        body: 'The interview finished its wrap-up and ended normally. You can revisit this session in Recent attempts.',
        detail: custom || undefined,
      };
    case 'incomplete':
      return {
        tone: 'neutral',
        title: 'Interview time ended',
        body: 'The interview ended before all required questions were covered.',
        detail: custom || undefined,
      };
    case 'student_left':
      return {
        tone: 'neutral',
        title: 'Interview ended',
        body: 'Interview ended.',
        detail: custom || undefined,
      };
    case 'silence_timeout':
      return {
        tone: 'neutral',
        title: 'Interview ended',
        body: 'Interview ended after a period of silence.',
        detail: custom || undefined,
      };
    case 'hard_cap':
      return {
        tone: 'neutral',
        title: 'Time limit reached',
        body: 'Time limit reached. The interview ran to its full length and ended.',
        detail: custom || undefined,
      };
    case 'error':
    case 'connection_lost':
      return {
        tone: 'error',
        title: outcome.connectionLost ? 'Connection lost' : 'Interview interrupted',
        body: outcome.connectionLost
          ? "Connection lost. This network-error attempt doesn't count against your allowance."
          : 'Connection problem — this attempt does not count against your allowance.',
        detail: custom || undefined,
      };
    default:
      return {
        tone: 'neutral',
        title: 'Interview ended',
        body: custom || 'The interview has ended.',
      };
  }
}

function tokenFallbackMessage(status: number, code: string): string {
  if (code === 'access_expired') {
    return 'Your portal access has expired. Renew access to use AI Interview.';
  }
  if (code === 'trial_used' || code === 'access_changed') {
    return "Refresh to see your current interview access.";
  }
  if (code === 'not_student') {
    return 'AI Interview is available to students only.';
  }
  if (code === 'in_progress' || status === 409) {
    return 'You already have an interview in progress. Finish it before starting another.';
  }
  if (code === 'weekly_cap' || status === 429) {
    return "You've used all of your AI Interview attempts for this week. Try again once your oldest attempt is more than 7 days old.";
  }
  if (code === 'not_configured') {
    return "AI Interview isn't ready for this level yet. Please ask your admin to add its questions, then try again.";
  }
  if (status === 401) return 'Your session has expired. Please log in again.';
  if (status === 403) return 'AI Interview is not available for your account right now.';
  if (status === 503) return "AI Interview isn't ready yet. Please ask your admin to finish setting it up, then try again.";
  return 'Could not start the interview right now. Please try again.';
}

function postControl(room: LiveKitRoom, message: unknown): Promise<void> {
  return room.localParticipant.publishData(
    new Uint8Array(encodeInterviewMessage(message)),
    { reliable: true, topic: INTERVIEW_CONTROL_TOPIC },
  );
}

// Speech-to-text can emit several segments for one answer as the student pauses.
function mergeTranscriptTurns(entries: TranscriptEntry[]): TranscriptSegment[] {
  const turns: TranscriptSegment[] = [];
  for (const { key, speaker, text, interim } of entries) {
    const last = turns[turns.length - 1];
    if (last?.speaker === speaker) {
      last.text = `${last.text} ${text}`.replace(/\s+/g, ' ').trim();
      last.interim = interim;
    } else {
      turns.push({ key, speaker, text, interim });
    }
  }
  return turns;
}

function currentQuestionExchange(entries: TranscriptEntry[], startOrder: number): QuestionExchange | null {
  const currentEntries = entries.filter((entry) => entry.order >= startOrder && (
    entry.speaker === 'student' || !/^are you still there\s*[?.!]?$/i.test(entry.text.trim())
  ));
  const questionIndex = currentEntries.findIndex((entry) => entry.speaker === 'interviewer');
  // Ignore student segments that arrive before Maya starts the new question.
  if (questionIndex < 0) return null;
  const opening = currentEntries[questionIndex];
  let question = opening.text.trim();
  if (startOrder === 0 && (/^(?:hi|hello|hey)\b/i.test(question) || /\bMaya\b[^.!?]*\bAI interviewer\b/i.test(question))) {
    // The introductory disclosure is spoken before the first question and may be paraphrased.
    const sentences = Array.from(sentenceSegmenter.segment(question), ({ segment }) => segment);
    const disclosure = sentences.findIndex((sentence) => (
      /\b(?:transcrib(?:e|ed|ing)|transcription)\b/i.test(sentence) &&
      /\b(?:answers?|responses?|review|stored|saved)\b/i.test(sentence)
    ));
    if (disclosure >= 0) question = sentences.slice(disclosure + 1).join('').trim();
    else if (opening.interim) return null;
  }
  if (!question) return null;
  return { question, responses: mergeTranscriptTurns(currentEntries.slice(questionIndex + 1)) };
}

function CurrentQuestion({ exchange }: { exchange: QuestionExchange | null }) {
  const question = exchange?.question;
  const previewRef = useRef<HTMLParagraphElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isClamped, setIsClamped] = useState(false);

  useLayoutEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    const measure = () => setIsClamped(preview.scrollHeight > preview.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(preview);
    return () => observer.disconnect();
  }, [question]);

  return (
    <section className="interview-current-question" aria-labelledby="interview-question-title">
      <div className="interview-question-head">
        <h3 id="interview-question-title">Current question</h3>
        {isClamped && (
          <button type="button" onClick={() => dialogRef.current?.showModal()}>
            Read full question
          </button>
        )}
      </div>
      {question ? (
        <>
          <p ref={previewRef} className="interview-question-preview">{question}</p>
          <dialog ref={dialogRef} className="interview-question-dialog" aria-labelledby="interview-full-question-title">
            <div className="interview-question-head">
              <h3 id="interview-full-question-title">Current question</h3>
              <form method="dialog"><button type="submit" autoFocus>Close</button></form>
            </div>
            <p>{question}</p>
          </dialog>
          {exchange.responses.length > 0 && <TranscriptTurns transcript={exchange.responses} current />}
        </>
      ) : (
        <p className="interview-note">Waiting for Maya’s question…</p>
      )}
    </section>
  );
}

function TranscriptTurns({ transcript, current = false }: { transcript: TranscriptSegment[]; current?: boolean }) {
  const listRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (following && list) list.scrollTop = list.scrollHeight;
  }, [following, transcript]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!following || !list) return;
    const observer = new ResizeObserver(() => {
      list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [following]);

  return (
    <>
      <div
        className={`interview-transcript${current ? ' interview-question-responses' : ''}`}
        ref={listRef}
        role="log"
        aria-label={current ? 'Current question responses' : 'Interview transcript'}
        tabIndex={0}
        onScroll={({ currentTarget: list }) => {
          setFollowing(list.scrollHeight - list.clientHeight - list.scrollTop <= 2);
        }}
      >
        {transcript.map((segment) => (
          <div
            className={`interview-turn interview-turn-${segment.speaker}${segment.interim ? ' interview-turn-interim' : ''}`}
            key={segment.key}
          >
            <span className="interview-turn-speaker">{SPEAKER_LABELS[segment.speaker]}</span>
            <p className="interview-turn-text">
              {segment.text}
              {segment.interim ? ' …' : ''}
            </p>
          </div>
        ))}
      </div>
      {current && !following && (
        <button
          type="button"
          className="interview-jump-to-live"
          onClick={() => {
            listRef.current?.focus({ preventScroll: true });
            setFollowing(true);
          }}
        >
          Jump to latest response
        </button>
      )}
    </>
  );
}

export function InterviewClient({
  initialLevel,
  levels,
  maxSeconds,
  wrapupSeconds,
  trial,
  locked,
  weeklyCap,
  used,
  remaining,
  bonusAvailable,
  recentAttempts,
}: InterviewClientProps) {
  const router = useRouter();

  const [phase, setPhase] = useState<Phase>('idle');
  const batteryStatus = useInterviewBattery();
  useInterviewWakeLock(phase === 'active');
  const exitDialog = useRef<HTMLDialogElement>(null);
  const fullscreenTargetRef = useRef<HTMLDivElement>(null);
  const [selectedLevel, setSelectedLevel] = useState<InterviewLevel>(() => normalizeInterviewLevel(initialLevel));
  const [activeLevel, setActiveLevel] = useState<InterviewLevel>(() => normalizeInterviewLevel(initialLevel));
  const [startError, setStartError] = useState<{ message: string; weeklyLimit?: boolean } | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [ending, setEnding] = useState(false);
  const [wrappingUp, setWrappingUp] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [interviewerJoined, setInterviewerJoined] = useState(false);
  const [interviewerSpeaking, setInterviewerSpeaking] = useState(false);
  const [micTest, setMicTest] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [silenceSecondsLeft, setSilenceSecondsLeft] = useState<number | null>(null);
  const [callMaxSeconds, setCallMaxSeconds] = useState(maxSeconds);
  const [callWrapupSeconds, setCallWrapupSeconds] = useState(wrapupSeconds);
  const [transcript, setTranscript] = useState<TranscriptSegment[]>([]);
  const [questionExchange, setQuestionExchange] = useState<QuestionExchange | null>(null);
  const [checkpointProgress, setCheckpointProgress] = useState<InterviewCheckpointProgress | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const mountedRef = useRef(true);
  const phaseRef = useRef<Phase>('idle');
  const startingRef = useRef(false);
  const endingRef = useRef(false);
  const finishedRef = useRef(false);
  const intentionalRef = useRef(false);
  const micBusyRef = useRef(false);
  const statusFromAgentRef = useRef(false);
  const roomRef = useRef<LiveKitRoom | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const maxSecondsRef = useRef(maxSeconds);
  const wrapupSecondsRef = useRef(wrapupSeconds);
  const timersRef = useRef<Timers>({});
  const transcriptMapRef = useRef<Map<string, TranscriptEntry>>(new Map());
  const transcriptOrderRef = useRef(0);
  const transcriptCheckpointRef = useRef<{ current: number | null; startOrder: number } | null>(null);
  // Remote audio tracks are NOT auto-played by livekit-client; each subscribed track must be
  // attached to an element. Keep the created elements so they can be detached on teardown.
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  function detachAllAudio() {
    audioElementsRef.current.forEach((element) => {
      try {
        element.pause();
        element.srcObject = null;
        element.remove();
      } catch {
        // Ignore cleanup failures.
      }
    });
    audioElementsRef.current.clear();
  }

  function moveToPhase(next: Phase) {
    phaseRef.current = next;
    if (mountedRef.current) setPhase(next);
  }

  function clearTimer(key: keyof Timers) {
    const id = timersRef.current[key];
    if (id !== undefined) {
      window.clearTimeout(id);
      window.clearInterval(id);
      delete timersRef.current[key];
    }
  }

  function clearAllTimers() {
    (Object.keys(timersRef.current) as Array<keyof Timers>).forEach((key) => {
      const id = timersRef.current[key];
      if (id !== undefined) {
        window.clearTimeout(id);
        window.clearInterval(id);
        delete timersRef.current[key];
      }
    });
  }

  function updateSilenceCountdown(seconds: number | null) {
    clearTimer('silenceTick');
    setSilenceSecondsLeft(seconds);
    if (seconds === null) return;

    const deadline = performance.now() + seconds * 1000;
    timersRef.current.silenceTick = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      setSilenceSecondsLeft(remaining);
      if (remaining === 0) clearTimer('silenceTick');
    }, 250);
  }

  function teardownRoom() {
    const room = roomRef.current;
    roomRef.current = null;
    detachAllAudio();
    if (!room) return;
    try {
      const unregister = (room as unknown as { unregisterTextStreamHandler?: (topic: string) => void })
        .unregisterTextStreamHandler;
      if (typeof unregister === 'function') unregister.call(room, TRANSCRIPTION_TOPIC);
    } catch {
      // Ignore cleanup failures: the room is going away regardless.
    }
    try {
      const emitter = room as unknown as { removeAllListeners?: () => void };
      if (typeof emitter.removeAllListeners === 'function') emitter.removeAllListeners();
    } catch {
      // Ignore listener cleanup failures.
    }
    try {
      const pending = room.disconnect();
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // Ignore disconnect failures during cleanup.
    }
  }

  function flushTranscriptSync() {
    const pending = timersRef.current.transcript;
    if (pending !== undefined) {
      window.clearTimeout(pending);
      delete timersRef.current.transcript;
    }
    if (!mountedRef.current) return;
    const entries = Array.from(transcriptMapRef.current.values())
      .filter((entry) => entry.text.trim())
      .sort((a, b) => a.order - b.order);
    setTranscript(mergeTranscriptTurns(entries.slice(-MAX_TRANSCRIPT_SEGMENTS)));
    const checkpoint = transcriptCheckpointRef.current;
    setQuestionExchange(checkpoint?.current === null ? null : currentQuestionExchange(entries, checkpoint?.startOrder ?? 0));
  }

  // Transcriptions arrive in small chunks; batching them into one paint per frame
  // keeps the bubble growing smoothly instead of re-rendering on every token.
  function scheduleTranscriptSync(immediate = false) {
    if (immediate) {
      flushTranscriptSync();
      return;
    }
    if (timersRef.current.transcript !== undefined) return;
    timersRef.current.transcript = window.setTimeout(() => {
      delete timersRef.current.transcript;
      flushTranscriptSync();
    }, TRANSCRIPT_FLUSH_MS);
  }

  function finalize(next: { reason: string; message?: string; connectionLost?: boolean }) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    endingRef.current = false;
    const startedAt = startedAtRef.current;
    const durationSeconds = startedAt !== null
      ? Math.max(0, Math.round((Date.now() - startedAt) / 1000))
      : undefined;
    const finalOutcome: Outcome = {
      reason: next.reason,
      message: next.message,
      durationSeconds,
      connectionLost: Boolean(next.connectionLost),
    };
    clearTimer('tick');
    clearTimer('silenceTick');
    clearTimer('endFallback');
    clearTimer('agentLeft');
    phaseRef.current = 'ended';
    if (mountedRef.current) {
      setOutcome(finalOutcome);
      setEnding(false);
      setMicBusy(false);
      setMicError(null);
      setReconnecting(false);
      setAudioBlocked(false);
      setStatusMessage('');
      setPhase('ended');
      router.refresh();
    }
    clearTimer('disconnect');
    timersRef.current.disconnect = window.setTimeout(() => {
      delete timersRef.current.disconnect;
      intentionalRef.current = true;
      teardownRoom();
      if (mountedRef.current) router.refresh();
    }, DISCONNECT_DELAY_MS);
  }

  function startTimer() {
    clearTimer('tick');
    timersRef.current.tick = window.setInterval(() => {
      const startedAt = startedAtRef.current;
      if (startedAt === null || !mountedRef.current) return;
      const elapsed = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      setElapsedSeconds(elapsed);
      if (!finishedRef.current && elapsed >= maxSecondsRef.current + TIME_UP_GRACE_SECONDS) {
        finalize({ reason: 'hard_cap', message: 'Time limit reached.' });
      }
    }, 500);
  }

  // The visible countdown represents the spoken interview, so wait for Maya's
  // first non-cue transcript instead of starting while the room is still waiting.
  function beginInterviewClock() {
    if (phaseRef.current !== 'active' || finishedRef.current || startedAtRef.current !== null) return;
    startedAtRef.current = Date.now();
    setElapsedSeconds(0);
    startTimer();
  }

  function handleAgentStatus(message: InterviewStatusMessage) {
    if (finishedRef.current || !mountedRef.current) return;
    const progress = normalizeCheckpointProgress(message.checkpointProgress);
    if (progress) {
      const previous = transcriptCheckpointRef.current;
      if (previous?.current !== progress.current) {
        // Keep segment order across STT replacements, even when final text arrives after advancement.
        const startOrder = !previous && progress.current === 1 ? 0 : transcriptOrderRef.current;
        transcriptCheckpointRef.current = { current: progress.current, startOrder };
        flushTranscriptSync();
      }
      setCheckpointProgress(progress);
    }
    const text = typeof message.message === 'string' ? message.message.trim() : '';
    const state = message.state;
    if (state === 'ended' || state === 'error') {
      const reason = state === 'error'
        ? 'error'
        : typeof message.reason === 'string' && message.reason.trim()
          ? message.reason.trim()
          : 'completed';
      finalize({ reason, message: text || undefined });
      return;
    }
    const silenceSeconds = message.silenceCountdownSeconds;
    if (silenceSeconds === null || silenceSeconds === INTERVIEW_SILENCE_COUNTDOWN_SECONDS) {
      updateSilenceCountdown(silenceSeconds);
    }
    if (state === 'wrapping_up') {
      updateSilenceCountdown(null);
      statusFromAgentRef.current = Boolean(text);
      setWrappingUp(true);
      if (text) setStatusMessage(text);
      return;
    }
    if (state === 'connecting' || state === 'connected' || state === 'listening') {
      statusFromAgentRef.current = Boolean(text);
      if (text) {
        setStatusMessage(text);
      } else if (state === 'listening') {
        setStatusMessage('Interview in progress — speak naturally.');
      } else if (state === 'connected') {
        setStatusMessage('Connected. Your interviewer will begin shortly…');
      }
    }
  }

  async function startInterview() {
    if (startingRef.current || phaseRef.current !== 'idle') return;
    startingRef.current = true;
    finishedRef.current = false;
    endingRef.current = false;
    intentionalRef.current = false;
    statusFromAgentRef.current = false;
    clearAllTimers();
    transcriptMapRef.current.clear();
    transcriptOrderRef.current = 0;
    transcriptCheckpointRef.current = null;
    startedAtRef.current = null;

    if (mountedRef.current) {
      setStartError(null);
      setOutcome(null);
      setTranscript([]);
      setQuestionExchange(null);
      setCheckpointProgress(null);
      setEnding(false);
      setWrappingUp(false);
      setReconnecting(false);
      setAudioBlocked(false);
      setMicMuted(false);
      setMicBusy(false);
      setMicError(null);
      setInterviewerJoined(false);
      setInterviewerSpeaking(false);
      setElapsedSeconds(0);
      setSilenceSecondsLeft(null);
      setStatusMessage('Setting up your interview…');
      setActiveLevel(selectedLevel);
    }
    moveToPhase('starting');

    const requestedLevel = normalizeInterviewLevel(selectedLevel);
    let payload: TokenPayload;
    try {
      const res = await fetch('/api/interview/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ level: requestedLevel }),
        cache: 'no-store',
      });
      let data: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = await res.json();
        if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
      } catch {
        // Non-JSON error page or empty body.
      }
      if (!res.ok) {
        const serverMessage = typeof data?.error === 'string' ? data.error.trim() : '';
        const code = typeof data?.code === 'string' ? data.code : '';
        if (code === 'trial_used' || code === 'access_changed') router.refresh();
        if (mountedRef.current) {
          startingRef.current = false;
          setStartError({
            message: serverMessage || tokenFallbackMessage(res.status, code),
            weeklyLimit: code === 'weekly_cap' || res.status === 429,
          });
          setStatusMessage('');
          moveToPhase('idle');
        }
        return;
      }
      const token = typeof data?.token === 'string' ? data.token : '';
      const serverUrl = typeof data?.serverUrl === 'string' ? data.serverUrl : '';
      if (!token || !serverUrl) {
        if (mountedRef.current) {
          startingRef.current = false;
          setStartError({ message: 'Could not start the interview right now. Please try again.' });
          setStatusMessage('');
          moveToPhase('idle');
        }
        return;
      }
      payload = {
        token,
        serverUrl,
        level: typeof data?.level === 'string' ? data.level : requestedLevel,
        maxSeconds: typeof data?.maxSeconds === 'number' ? data.maxSeconds : undefined,
        wrapupSeconds: typeof data?.wrapupSeconds === 'number' ? data.wrapupSeconds : undefined,
      };
    } catch {
      if (mountedRef.current) {
        startingRef.current = false;
        setStartError({ message: 'Could not reach the server. Check your connection and try again.' });
        setStatusMessage('');
        moveToPhase('idle');
      }
      return;
    }

    if (!mountedRef.current) return;

    const attemptMax = Math.max(15, Math.floor(Number(payload.maxSeconds) || maxSeconds));
    const rawWrap = Math.floor(Number(payload.wrapupSeconds) || wrapupSeconds);
    const attemptWrap = Math.max(1, Math.min(attemptMax - 1, rawWrap));
    maxSecondsRef.current = attemptMax;
    wrapupSecondsRef.current = attemptWrap;
    const attemptLevel = normalizeInterviewLevel(payload.level ?? requestedLevel);
    setCallMaxSeconds(attemptMax);
    setCallWrapupSeconds(attemptWrap);
    setActiveLevel(attemptLevel);
    setStatusMessage('Connecting to your interviewer…');

    let lk: typeof import('livekit-client');
    let activeRoom: LiveKitRoom;
    try {
      lk = await import('livekit-client');
      if (!mountedRef.current) return;
      activeRoom = new lk.Room({ adaptiveStream: false, dynacast: false });
    } catch {
      if (mountedRef.current) {
        startingRef.current = false;
        setStartError({ message: 'Could not load the interview audio client. Refresh the page and try again.' });
        setStatusMessage('');
        moveToPhase('idle');
      }
      return;
    }

    if (!mountedRef.current) {
      try {
        const pending = activeRoom.disconnect();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch {
        // Ignore teardown failure after unmount.
      }
      return;
    }

    const roomEvents = lk.RoomEvent;
    const connectionStates = lk.ConnectionState;
    roomRef.current = activeRoom;

    activeRoom.on(roomEvents.ActiveSpeakersChanged, (speakers) => {
      if (!mountedRef.current || finishedRef.current || roomRef.current !== activeRoom) return;
      if (speakers.some((speaker) => speaker !== activeRoom.localParticipant)) {
        clearTimer('speaking');
        setInterviewerSpeaking(true);
      } else if (timersRef.current.speaking === undefined) {
        timersRef.current.speaking = window.setTimeout(() => {
          delete timersRef.current.speaking;
          setInterviewerSpeaking(false);
        }, SPEAKING_RELEASE_MS);
      }
    });

    // --- Status/control messages from the interviewer agent -------------------------------
    activeRoom.on(roomEvents.DataReceived, (payloadArg, participantArg, _kindArg, topicArg) => {
      if (topicArg !== INTERVIEW_STATUS_TOPIC) return;
      if (finishedRef.current) return;
      const localIdentity = activeRoom.localParticipant?.identity;
      if (participantArg?.identity && localIdentity && participantArg.identity === localIdentity) return;
      const message = parseInterviewMessage<InterviewStatusMessage>(payloadArg);
      if (!message || message.type !== 'status' || typeof message.state !== 'string') return;
      handleAgentStatus(message);
    });

    // --- Interviewer audio playback --------------------------------------------------------
    // livekit-client does not automatically play remote tracks: subscribe happens with
    // autoSubscribe, but the audio only plays once attached (routed through the room's
    // Web Audio context). Attach as soon as the interviewer's track arrives so the greeting
    // starts playing without waiting for anything else.
    activeRoom.on(roomEvents.TrackSubscribed, (track) => {
      if (track.kind !== lk.Track.Kind.Audio) return;
      try {
        const key = track.sid || `audio:${track.mediaStreamID ?? ''}`;
        if (audioElementsRef.current.has(key)) return;
        const element = track.attach() as HTMLAudioElement;
        element.autoplay = true;
        element.setAttribute('playsinline', 'true');
        element.style.display = 'none';
        document.body.appendChild(element);
        audioElementsRef.current.set(key, element);
        const playing = element.play();
        if (playing && typeof playing.catch === 'function') playing.catch(() => undefined);
      } catch (error) {
        console.warn('interview audio attach failed', error);
      }
    });
    activeRoom.on(roomEvents.TrackUnsubscribed, (track) => {
      if (track.kind !== lk.Track.Kind.Audio) return;
      const key = track.sid || `audio:${track.mediaStreamID ?? ''}`;
      const element = audioElementsRef.current.get(key);
      if (!element) return;
      audioElementsRef.current.delete(key);
      try {
        track.detach(element);
      } catch {
        // Ignore detach failures.
      }
      try {
        element.pause();
        element.srcObject = null;
        element.remove();
      } catch {
        // Ignore cleanup failures.
      }
    });

    // --- Live transcription streams (independent reader alongside the SDK converter) ------
    const handleTranscription = async (
      reader: TextStreamReader,
      participantInfo: { identity: string },
    ) => {
      if (!mountedRef.current) return;
      try {
        const info = reader.info;
        const attributes: Record<string, unknown> = info.attributes ?? {};
        const rawSegmentId = attributes[SEGMENT_ID_ATTR];
        const segmentId = typeof rawSegmentId === 'string' && rawSegmentId ? rawSegmentId : info.id;
        const streamId = info.id;
        const localIdentity = activeRoom.localParticipant?.identity ?? '';
        const speaker: Speaker =
          participantInfo?.identity && localIdentity && participantInfo.identity === localIdentity
            ? 'student'
            : 'interviewer';
        const rawFinal: unknown = attributes[FINAL_ATTR];
        const declaredFinal: boolean | undefined = rawFinal === undefined
          ? undefined
          : rawFinal === 'true' || rawFinal === '1' || rawFinal === true;
        const key = `${speaker}:${segmentId}`;
        const map = transcriptMapRef.current;
        const existing = map.get(key);
        const order = existing ? existing.order : transcriptOrderRef.current++;
        // A fresh stream id for a segment replaces the accumulated text (non-delta STT updates).
        map.set(key, { key, streamId, speaker, text: '', interim: true, order });

        const decoder = new TranscriptChunkDecoder();
        let text = '';
        let lastSignature = '';

        const emit = (nextText: string, isFinal: boolean) => {
          if (!mountedRef.current) return;
          const current = map.get(key);
          if (!current || current.streamId !== streamId) return; // superseded by a newer stream
          // Synthetic interviewer cues (opening/wrap-up/silence stage directions sent as
          // user turns for the LLM) must never render as the student's words.
          if (speaker !== 'student' && isInterviewCueText(nextText)) {
            if (current.text) {
              map.delete(key);
              scheduleTranscriptSync(true);
            }
            return;
          }
          const signature = `${isFinal ? '1' : '0'}|${nextText}`;
          if (signature === lastSignature) return;
          lastSignature = signature;
          if (!nextText && !isFinal) return;
          if (!nextText && isFinal && !current.text) {
            map.delete(key);
            scheduleTranscriptSync(true);
            return;
          }
          // Maya's first spoken words are the real start of the interview clock.
          if (speaker === 'interviewer' && nextText.trim()) beginInterviewClock();
          map.set(key, { ...current, text: nextText, interim: !isFinal });
          scheduleTranscriptSync(isFinal);
        };

        let closedFinal = declaredFinal ?? true;
        try {
          for await (const chunk of reader) {
            text += decoder.push(typeof chunk === 'string' ? chunk : String(chunk ?? ''));
            emit(text, declaredFinal ?? false);
          }
          text += decoder.flush();
        } catch {
          // Stream ended abnormally (sender left mid-segment): close out what we have.
          text += decoder.flush();
          closedFinal = true;
        }
        // Agent speech is a delta stream: its header keeps `lk.transcription_final="false"`
        // and closing the stream is the final signal. Student STT streams instead carry
        // finality on the header and are replaced by newer streams for the same segment.
        if (speaker === 'interviewer') closedFinal = true;
        emit(text, closedFinal);
      } catch {
        // Transcription is best-effort and must never interrupt the audio interview.
      }
    };

    try {
      activeRoom.registerTextStreamHandler(TRANSCRIPTION_TOPIC, handleTranscription);
    } catch {
      // If a handler was already registered, the interview still works without our transcript.
    }

    // --- Connection/audio lifecycle --------------------------------------------------------
    activeRoom.on(roomEvents.Reconnecting, () => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      clearTimer('speaking');
      setInterviewerSpeaking(false);
      setReconnecting(true);
    });

    activeRoom.on(roomEvents.Reconnected, () => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      setReconnecting(false);
    });

    activeRoom.on(roomEvents.ConnectionStateChanged, (state) => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      if (state === connectionStates.Reconnecting) setReconnecting(true);
      else if (state === connectionStates.Connected) setReconnecting(false);
    });

    activeRoom.on(roomEvents.AudioPlaybackStatusChanged, () => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      setAudioBlocked(!activeRoom.canPlaybackAudio);
    });

    activeRoom.on(roomEvents.ParticipantConnected, (participant) => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      if (participant.identity !== activeRoom.localParticipant?.identity) {
        clearTimer('agentLeft');
        setInterviewerJoined(true);
      }
    });

    activeRoom.on(roomEvents.ParticipantDisconnected, (participant) => {
      if (finishedRef.current || intentionalRef.current || !mountedRef.current) return;
      if (participant.identity === activeRoom.localParticipant?.identity) return;
      if (activeRoom.remoteParticipants.size === 0) setInterviewerJoined(false);
      if (endingRef.current) return; // wait for the agent's ended status or the end fallback
      clearTimer('agentLeft');
      timersRef.current.agentLeft = window.setTimeout(() => {
        delete timersRef.current.agentLeft;
        if (finishedRef.current || endingRef.current || !mountedRef.current) return;
        if (activeRoom.remoteParticipants.size > 0) return;
        finalize({ reason: 'connection_lost', connectionLost: true });
      }, AGENT_LEFT_GRACE_MS);
    });

    activeRoom.on(roomEvents.Disconnected, () => {
      if (intentionalRef.current || finishedRef.current || !mountedRef.current) return;
      if (endingRef.current) {
        finalize({ reason: 'student_left' });
        return;
      }
      finalize({ reason: 'connection_lost', connectionLost: true });
    });

    // --- Connect -------------------------------------------------------------------------
    try {
      await activeRoom.connect(payload.serverUrl, payload.token, { autoSubscribe: true });
    } catch (error) {
      console.warn('interview connect failed', error);
      if (!mountedRef.current) {
        intentionalRef.current = true;
        teardownRoom();
        return;
      }
      startingRef.current = false;
      finalize({
        reason: 'error',
        message: 'Could not join the interview room. Check your connection and try again.',
      });
      return;
    }

    startingRef.current = false;
    if (!mountedRef.current) return;
    setInterviewerJoined(activeRoom.remoteParticipants.size > 0);
    setAudioBlocked(!activeRoom.canPlaybackAudio);
    setElapsedSeconds(0);
    setPhase('active');
    phaseRef.current = 'active';
    if (!statusFromAgentRef.current) {
      setStatusMessage('Connected. Waiting for your interviewer to begin…');
    }
    if (activeRoom.remoteParticipants.size === 0) {
      clearTimer('agentLeft');
      timersRef.current.agentLeft = window.setTimeout(() => {
        delete timersRef.current.agentLeft;
        if (finishedRef.current || endingRef.current || !mountedRef.current) return;
        if (activeRoom.remoteParticipants.size > 0) return;
        finalize({ reason: 'error', message: 'Your interviewer could not join. Please try again shortly.' });
      }, 55_000);
    }

    // --- Microphone ----------------------------------------------------------------------
    let micReady = true;
    try {
      await activeRoom.localParticipant.setMicrophoneEnabled(true);
    } catch (error) {
      console.warn('interview microphone failed', error);
      micReady = false;
    }
    if (!micReady) {
      if (!mountedRef.current) return;
      try {
        await postControl(activeRoom, { type: 'microphone_failed' });
      } catch {
        // The agent may already be gone; there is nothing else to notify.
      }
      finalize({
        reason: 'error',
        message: 'Microphone access failed. Allow microphone permission in your browser, then try again.',
      });
      return;
    }
    if (!mountedRef.current) return;
    setMicMuted(!activeRoom.localParticipant.isMicrophoneEnabled);

    // --- Audio playback (browsers may block remote audio until a user gesture) -----------
    try {
      await activeRoom.startAudio();
    } catch {
      // Playback stays blocked until the student taps "Enable audio".
    }
    if (mountedRef.current) setAudioBlocked(!activeRoom.canPlaybackAudio);
  }

  async function endInterview() {
    const room = roomRef.current;
    if (!room || phaseRef.current !== 'active' || endingRef.current || finishedRef.current) return;
    endingRef.current = true;
    setEnding(true);
    updateSilenceCountdown(null);
    setStatusMessage('Ending interview…');

    clearTimer('endFallback');
    clearTimer('agentLeft');
    timersRef.current.endFallback = window.setTimeout(() => {
      delete timersRef.current.endFallback;
      if (finishedRef.current) return;
      finalize({ reason: 'student_left' });
    }, END_FALLBACK_MS);

    try {
      await postControl(room, { type: 'end' });
    } catch (error) {
      console.warn('interview end control failed', error);
      if (!finishedRef.current) finalize({ reason: 'student_left' });
    }
  }

  async function testMicrophone() {
    if (micTest === 'checking') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicTest('error');
      return;
    }
    setMicTest('checking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      if (mountedRef.current) setMicTest('ready');
    } catch {
      if (mountedRef.current) setMicTest('error');
    }
  }

  async function toggleMic() {
    const room = roomRef.current;
    if (!room || phaseRef.current !== 'active' || endingRef.current || finishedRef.current) return;
    if (micBusyRef.current) return;
    micBusyRef.current = true;
    setMicBusy(true);
    setMicError(null);
    const nextMuted = !micMuted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!nextMuted);
      if (mountedRef.current) setMicMuted(!room.localParticipant.isMicrophoneEnabled);
    } catch (error) {
      console.warn('interview microphone toggle failed', error);
      if (mountedRef.current) {
        setMicError('Could not update your microphone. Check your browser microphone permission and try again.');
      }
    } finally {
      micBusyRef.current = false;
      if (mountedRef.current) setMicBusy(false);
    }
  }

  async function enableAudio() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
    } catch {
      // Keep the blocked banner if playback still cannot start.
    }
    if (mountedRef.current) setAudioBlocked(!room.canPlaybackAudio);
  }

  function startAnother() {
    if (phaseRef.current !== 'ended') return;
    clearAllTimers();
    intentionalRef.current = true;
    teardownRoom();
    finishedRef.current = false;
    endingRef.current = false;
    intentionalRef.current = false;
    startingRef.current = false;
    statusFromAgentRef.current = false;
    startedAtRef.current = null;
    micBusyRef.current = false;
    transcriptMapRef.current.clear();
    transcriptOrderRef.current = 0;
    transcriptCheckpointRef.current = null;
    if (!mountedRef.current) return;
    setOutcome(null);
    setTranscript([]);
    setQuestionExchange(null);
    setCheckpointProgress(null);
    setElapsedSeconds(0);
    setStatusMessage('');
    setStartError(null);
    setEnding(false);
    setWrappingUp(false);
    setReconnecting(false);
    setAudioBlocked(false);
    setMicError(null);
    setMicMuted(false);
    setMicBusy(false);
    setInterviewerJoined(false);
    setInterviewerSpeaking(false);
    moveToPhase('idle');
    router.refresh();
  }

  // Reset per-interview transient state if the server-provided initial level changes while idle.
  useEffect(() => {
    if (phaseRef.current !== 'idle') return;
    setSelectedLevel(normalizeInterviewLevel(initialLevel));
  }, [initialLevel]);

  // Unmount cleanup: stop timers, unregister handlers, disconnect the room.
  useEffect(() => {
    mountedRef.current = true;
    finishedRef.current = false;
    endingRef.current = false;
    intentionalRef.current = false;
    return () => {
      mountedRef.current = false;
      intentionalRef.current = true;
      finishedRef.current = true;
      endingRef.current = false;
      (Object.keys(timersRef.current) as Array<keyof Timers>).forEach((key) => {
        const id = timersRef.current[key];
        if (id !== undefined) {
          window.clearTimeout(id);
          window.clearInterval(id);
          delete timersRef.current[key];
        }
      });
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        try {
          const unregister = (room as unknown as { unregisterTextStreamHandler?: (topic: string) => void })
            .unregisterTextStreamHandler;
          if (typeof unregister === 'function') unregister.call(room, TRANSCRIPTION_TOPIC);
        } catch {
          // Ignore cleanup failures during unmount.
        }
        try {
          const emitter = room as unknown as { removeAllListeners?: () => void };
          if (typeof emitter.removeAllListeners === 'function') emitter.removeAllListeners();
        } catch {
          // Ignore listener cleanup failures during unmount.
        }
        try {
          const pending = room.disconnect();
          if (pending && typeof pending.catch === 'function') pending.catch(() => {});
        } catch {
          // Ignore disconnect failures during unmount.
        }
      }
    };
  }, []);

  const activeLevelOption = levels.find((option) => option.key === activeLevel);
  const activeLevelLabel = activeLevelOption?.label ?? 'Practice';
  const setupDisabled = phase === 'starting';
  const hasInterviewAllowance = trial ? !locked : remaining > 0 || bonusAvailable > 0;
  const lockMessage = 'More interviews are available with the Advance AI Track.';
  const weeklyLimitWarning = !trial && remaining <= 0 && (
    <div className="interview-banner interview-banner-warning" role="status">
      <AlertTriangle size={16} aria-hidden="true" />
      <span>
        {bonusAvailable > 0
          ? `Your weekly limit is used. You still have ${bonusAvailable} extra interview ${bonusAvailable === 1 ? 'attempt' : 'attempts'} available.`
          : `You have used all ${weeklyCap} AI Interview ${weeklyCap === 1 ? 'attempt' : 'attempts'} for this week. Your next attempt unlocks once your oldest counted attempt is more than 7 days old.`}
      </span>
    </div>
  );
  const interviewClockStarted = startedAtRef.current !== null;
  const remainingSeconds = Math.max(0, callMaxSeconds - elapsedSeconds);
  const inWrapup = interviewClockStarted && elapsedSeconds >= callWrapupSeconds;
  const showWrapup = phase === 'active' && (wrappingUp || inWrapup);
  const timeUp = phase === 'active' && interviewClockStarted && remainingSeconds <= 0;
  const mayaSpeaking = interviewerSpeaking && interviewerJoined && !audioBlocked && !reconnecting && !ending && !timeUp;
  const liveStatus = reconnecting
    ? 'Reconnecting…'
    : mayaSpeaking
      ? 'Maya is speaking'
      : audioBlocked
        ? 'Audio is blocked'
        : !interviewClockStarted || !interviewerJoined
          ? statusMessage || 'Waiting for Maya…'
          : showWrapup || checkpointProgress?.current === null
            ? 'Wrapping up'
            : micMuted
              ? 'Mic muted'
              : 'Your turn';
  const wrapMinutes = Math.max(0, maxSeconds - wrapupSeconds) / 60;
  const wrapLabel = Number.isInteger(wrapMinutes)
    ? `${wrapMinutes} minute${wrapMinutes === 1 ? '' : 's'}`
    : `${maxSeconds - wrapupSeconds} seconds`;
  const exitNote = trial ? 'Ending early uses your free trial.'
    : remaining > 0 ? 'Ending early uses one weekly attempt.' : 'Ending early uses one extra attempt.';
  const advanceLink = <Link className="text-link" href="/sessions#advance-preview">Preview Advance track</Link>;

  useEffect(() => {
    if (phase === 'active' || phase === 'ended') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      document.getElementById(phase === 'active' ? 'interview-call-title' : 'interview-outcome-title')?.focus({ preventScroll: true });
    }
  }, [phase]);
  const lowBatteryWarning = batteryStatus === 'low' && (
    <div className="interview-banner interview-banner-warning" role="status">
      <BatteryLow size={16} aria-hidden="true" />
      <span>Battery at 20% or less. Plug in your charger to avoid interruptions.</span>
    </div>
  );

  return (
    <div className={`interview-shell${phase === 'active' ? ' is-active' : ''}`}>
      {(phase === 'idle' || phase === 'starting') && (
        <div className="interview-layout interview-layout-single">
          <section className="interview-panel interview-start-card" aria-labelledby="interview-start-title">
            <div className="interview-start-head">
              <div className="interview-start-title">
                <span className="interview-hero-icon" aria-hidden="true">
                  <Mic size={21} strokeWidth={1.8} />
                </span>
                <div>
                  <h2 id="interview-start-title">Mock interview with Maya</h2>
                </div>
              </div>
              <span className={`interview-cap-pill${remaining <= 0 ? ' interview-banner-warning' : ''}`}>
                {trial ? (locked ? 'Locked' : 'Free 10-minute trial') : `${remaining} weekly left · ${bonusAvailable} extra available`}
              </span>
            </div>

            {locked && <div id="trial-lock" className="interview-fact" role="note">
              <LockKeyhole size={16} aria-hidden="true" />
              <div><strong>{lockMessage}</strong>{advanceLink}</div>
            </div>}
            {!locked && <>
              <fieldset className="interview-levels" disabled={setupDisabled}>
                <legend>Choose your level</legend>
                {levels.map((option) => {
                  const checked = option.key === selectedLevel;
                  return (
                    <label
                      key={option.key}
                      className={`interview-level${checked ? ' is-selected' : ''}${setupDisabled ? ' is-disabled' : ''}`}
                    >
                      <input
                        type="radio"
                        name="interview-level"
                        value={option.key}
                        checked={checked}
                        disabled={setupDisabled}
                        onChange={() => setSelectedLevel(option.key)}
                      />
                      <span className="interview-level-title">{option.label}</span>
                      <span className="interview-level-radio" aria-hidden="true" />
                    </label>
                  );
                })}
              </fieldset>

              <div className="interview-mic-check">
                <Mic size={15} strokeWidth={1.8} aria-hidden="true" />
                <span className={`interview-mic-dot${micTest === 'ready' ? ' is-ready' : ''}`} aria-hidden="true" />
                <span className="interview-mic-label" role="status">
                  {micTest === 'ready'
                    ? 'Microphone ready'
                    : micTest === 'error'
                      ? 'Microphone permission needed'
                      : micTest === 'checking'
                        ? 'Checking microphone…'
                        : 'Microphone not tested'}
                </span>
                <button
                  type="button"
                  className="interview-mic-test"
                  onClick={() => { void testMicrophone(); }}
                  disabled={setupDisabled || micTest === 'checking'}
                >
                  Test
                </button>
              </div>

              <p className="interview-note interview-start-privacy">
                Use headphones in a quiet space. This interview is transcribed and saved for your reviewer. Your
                browser will request microphone access when you test or start.
              </p>

              {lowBatteryWarning}
              {batteryStatus === 'unavailable' && (
                <p className="interview-note">If you’re on battery power, plug in before starting.</p>
              )}

              {startError && (
                <div className={startError.weeklyLimit ? 'interview-banner interview-banner-warning' : 'alert-error'} role="alert">
                  {startError.weeklyLimit && <AlertTriangle size={16} aria-hidden="true" />}
                  <span>{startError.message}</span>
                </div>
              )}
              {!startError?.weeklyLimit && weeklyLimitWarning}

              <p className="interview-note text-center">
                Up to {maxSeconds / 60} minutes · The timer starts when Maya speaks.
              </p>
              <div className="interview-start-action">
                <button
                  type="button"
                  className="btn-primary interview-start-btn"
                  onClick={() => { void startInterview(); }}
                  disabled={setupDisabled || !hasInterviewAllowance}
                >
                  <span>{setupDisabled ? 'Starting interview…' : 'Start interview'}</span>
                  {setupDisabled ? (
                    <LoaderCircle className="interview-spin" size={16} aria-hidden="true" />
                  ) : (
                    <ArrowRight size={16} aria-hidden="true" />
                  )}
                </button>
              </div>

              {trial && (
                <p className="interview-note" style={{ textAlign: 'center' }}>
                  One free interview per student. Ending early uses your trial.
                </p>
              )}
              {setupDisabled && (
                <p className="interview-status" role="status" aria-live="polite">
                  <LoaderCircle className="interview-spin" size={14} aria-hidden="true" />
                  <span>{statusMessage || 'Setting up your interview…'}</span>
                </p>
              )}

            </>}
            <details className="interview-disclosure">
              <summary>How it works<ChevronDown className="interview-disclosure-chevron" size={16} aria-hidden="true" /></summary>
              <ul className="interview-facts" aria-label="Interview overview">
                <li className="interview-fact">
                  <Clock size={16} aria-hidden="true" />
                  <div>
                    <strong>Session cap: {formatInterviewSeconds(maxSeconds)}</strong>
                    <span>About {Math.max(1, Math.round(maxSeconds / 60))} minutes. The interview ends automatically when time runs out.</span>
                  </div>
                </li>
                <li className="interview-fact">
                  <Timer size={16} aria-hidden="true" />
                  <div>
                    <strong>Maya starts wrapping up with about {wrapLabel} left</strong>
                    <span>Use this time to finish your last answer.</span>
                  </div>
                </li>
                {!trial && (
                  <li className="interview-fact">
                  <CalendarClock size={16} aria-hidden="true" />
                  <div>
                    <strong>{used} counted {used === 1 ? 'attempt' : 'attempts'} in the last 7 days</strong>
                    <span>Attempts roll off after 7 days.</span>
                  </div>
                </li>
                )}
                <li className="interview-fact">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <div>
                    <strong>Network-error attempts don&apos;t count</strong>
                    <span>If a connection problem ends an attempt, it doesn&apos;t count against your allowance.</span>
                  </div>
                </li>
              </ul>
              <p className="interview-note">
                After review, open Recent attempts to see your grade and feedback.
              </p>
            </details>

            <details className="interview-disclosure" open={locked || undefined}>
              <summary>Recent attempts<ChevronDown className="interview-disclosure-chevron" size={16} aria-hidden="true" /></summary>
              {recentAttempts.length === 0 ? (
                <p className="interview-empty">
                  No AI Interview attempts yet. Your recent sessions will appear here.
                </p>
              ) : (
                <ul className="interview-history">
                  {recentAttempts.map((attempt) => (
                    <li className="interview-history-item" key={attempt.id}>
                      <div className="interview-history-main">
                        <span className="interview-history-level">{attempt.levelLabel}</span>
                        <span className="interview-history-when">{attempt.whenLabel}</span>
                      </div>
                      <div className="interview-history-meta">
                        <span>{formatInterviewSeconds(attempt.durationSeconds)}</span>

                        <span className={attempt.counted ? '' : 'interview-history-uncounted'}>
                          {endReasonLabel(attempt.endReason)}
                        </span>
                      </div>
                      {attempt.grade && <div className="interview-grade">
                        <strong>Interview grade · {attempt.grade.score}/100</strong>
                        <p>{attempt.grade.summary}</p>
                      </div>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="interview-note">
                {trial ? 'Technical errors do not use your trial.' : `Weekly limit: ${weeklyCap} interviews. Technical errors do not count.`}
              </p>
            </details>
          </section>
        </div>
      )}

      {phase === 'active' && (
        <div className="interview-layout interview-layout-single" ref={fullscreenTargetRef}>
          <section className="interview-panel interview-call" data-waiting={!interviewClockStarted} aria-labelledby="interview-call-title">
            <div className="interview-call-head">
              <div className="interview-call-person">
                <span className="interview-avatar" aria-hidden="true">
                  <Radio size={20} strokeWidth={1.8} />
                </span>
                <div>
                  <h2 tabIndex={-1} id="interview-call-title">Maya · AI interviewer</h2>
                  <p className="interview-call-sub">{activeLevelLabel} interview</p>
                </div>
              </div>
              <div className="interview-timer-wrap">
                <span className="interview-timer-label">
                  {!interviewClockStarted
                    ? 'Interview starts'
                    : showWrapup || timeUp
                      ? 'Wrap-up time'
                      : 'Time remaining'}
                </span>
                <span className={`interview-timer${interviewClockStarted ? ' tabular-nums' : ' is-pending'}${timeUp ? ' is-up' : ''}`}>
                  {interviewClockStarted ? formatInterviewSeconds(remainingSeconds) : 'when Maya speaks'}
                </span>
              </div>
            </div>

            <div className="interview-call-status-row">
              <p className="interview-status" role="status" aria-live="polite">
                {ending || timeUp || reconnecting || (!interviewClockStarted && !audioBlocked) ? (
                  <>
                    <LoaderCircle className="interview-spin" size={14} aria-hidden="true" />
                    <span>{ending ? 'Ending interview…' : timeUp ? 'Time’s up — finishing…' : liveStatus}</span>
                  </>
                ) : (
                  <>
                    {mayaSpeaking ? (
                      <span className="interview-voice-wave" aria-hidden="true">
                        {Array.from({ length: 5 }, (_, index) => <i key={index} />)}
                      </span>
                    ) : micMuted ? (
                      <MicOff size={14} aria-hidden="true" />
                    ) : (
                      <span className="interview-live-dot" aria-hidden="true" />
                    )}
                    <span>{liveStatus}</span>
                    {micMuted && liveStatus !== 'Mic muted' && <span className="interview-muted-status">Mic muted</span>}
                  </>
                )}
              </p>
              <InterviewFullscreen targetRef={fullscreenTargetRef} />
            </div>

            {lowBatteryWarning}

            {silenceSecondsLeft !== null && !ending && !showWrapup && !reconnecting && (
              <div className="interview-banner interview-banner-warning">
                <Timer size={16} aria-hidden="true" />
                <div className="grow" role="status">
                  <strong>Are you still there?</strong>
                  <span className="interview-banner-sub">Speak to stay in the interview.</span>
                </div>
                <strong className="tabular-nums" role="timer" aria-label="Time before the interview ends">
                  {formatInterviewSeconds(silenceSecondsLeft)}
                </strong>
              </div>
            )}

            {checkpointProgress && checkpointProgress.total > 0 && (
              <section className="interview-checkpoint-progress" aria-label="Interview question progress">
                <strong className="interview-checkpoint-label">
                  {checkpointProgress.current === null
                    ? `${checkpointProgress.completed} of ${checkpointProgress.total} complete`
                    : `Question ${checkpointProgress.current} of ${checkpointProgress.total}`}
                </strong>
                <ol className="interview-checkpoint-rail">
                  {checkpointProgress.checkpoints.map((status, index) => (
                    <li
                      key={index}
                      className={`interview-checkpoint-step is-${status}`}
                      aria-label={`Question ${index + 1}: ${status === 'covered' ? 'complete' : status === 'skipped' ? 'skipped' : status === 'current' ? 'in progress' : 'up next'}`}
                      aria-current={status === 'current' ? 'step' : undefined}
                    >
                      <span className="interview-checkpoint-node">
                        {status === 'covered' ? <CheckCircle2 size={16} aria-hidden="true" /> : status === 'skipped' ? '–' : index + 1}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {showWrapup && !reconnecting && (
              <div className="interview-banner interview-banner-warning" role="status">
                <Timer size={16} aria-hidden="true" />
                <span>
                  <strong>Wrapping up — time is almost up</strong>
                  <span className="interview-banner-sub">
                    Start bringing your final answer to a close. The interview ends at{' '}
                    {formatInterviewSeconds(callMaxSeconds)}.
                  </span>
                </span>
              </div>
            )}

            {audioBlocked && (
              <div className="interview-banner interview-banner-info" role="status">
                <VolumeX size={16} aria-hidden="true" />
                <span>Your browser blocked interviewer audio playback.</span>
                <button
                  type="button"
                  className="btn-secondary interview-small-btn"
                  onClick={() => { void enableAudio(); }}
                >
                  Enable audio
                </button>
              </div>
            )}

            {micError && (
              <div className="alert-error" role="alert">
                {micError}
              </div>
            )}

            {!showWrapup && !timeUp && checkpointProgress?.current !== null && (
              <CurrentQuestion key={checkpointProgress?.current ?? 1} exchange={questionExchange} />
            )}

            <div className="interview-controls">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => { void toggleMic(); }}
                disabled={micBusy || ending}
                aria-pressed={micMuted}
              >
                {micMuted ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
                <span>
                  {micBusy ? 'Updating microphone…' : micMuted ? 'Unmute microphone' : 'Mute microphone'}
                </span>
              </button>
              <button
                type="button"
                className="btn-secondary interview-end-btn"
                onClick={() => exitDialog.current?.showModal()}
                disabled={ending}
              >
                {ending ? (
                  <LoaderCircle className="interview-spin" size={16} aria-hidden="true" />
                ) : (
                  <PhoneOff size={16} aria-hidden="true" />
                )}
                <span>{ending ? 'Ending interview…' : 'End interview'}</span>
              </button>
              <span className="interview-note interview-controls-note">
                {exitNote}
              </span>
            </div>
            <dialog ref={exitDialog} className="interview-question-dialog" aria-labelledby="exit-title">
              <h3 id="exit-title">End this interview?</h3>
              <p>{exitNote} You can’t resume this call.</p>
              <form method="dialog" className="interview-actions mt-4">
                <button className="btn-primary" type="submit">Continue interview</button>
                <button className="btn-secondary" type="button" onClick={() => {
                  exitDialog.current?.close();
                  void endInterview();
                }}>End interview</button>
              </form>
            </dialog>
          </section>
        </div>
      )}

      {phase === 'ended' && outcome && (() => {
        const copy = outcomeCopy(outcome);
        const OutcomeIcon = copy.tone === 'success'
          ? CheckCircle2
          : copy.tone === 'error'
            ? AlertTriangle
            : PhoneOff;
        return (
          <div className={`interview-layout${transcript.length > 0 ? '' : ' interview-layout-single'}`}>
            <section
              className={`interview-panel interview-outcome interview-outcome-${copy.tone}`}
              aria-labelledby="interview-outcome-title"
            >
              <div className="interview-outcome-head">
                <span className="interview-outcome-icon" aria-hidden="true">
                  <OutcomeIcon size={22} strokeWidth={1.8} />
                </span>
                <div>
                  <p className="eyebrow">AI Interview</p>
                  <h2 tabIndex={-1} id="interview-outcome-title">{copy.title}</h2>
                </div>
              </div>

              <p className="interview-outcome-body" role="status" aria-live="polite">
                {copy.body}
              </p>
              {copy.detail && <p className="interview-note">{copy.detail}</p>}

              {copy.tone !== 'error' && (
                <div className="interview-grade">
                  {transcript.some(entry => entry.speaker === 'student' && entry.text.trim()) ? (
                    <>
                      <strong>Interview grading will appear here</strong>
                      <p>After review, find your score and feedback in Recent attempts.</p>
                    </>
                  ) : <strong>No answers recorded for grading</strong>}
                </div>
              )}
              <dl className="interview-outcome-stats">
                <div>
                  <dt>Level</dt>
                  <dd>{activeLevelLabel}</dd>
                </div>
                {typeof outcome.durationSeconds === 'number' && (
                  <div>
                    <dt>Duration</dt>
                    <dd className="tabular-nums">{formatInterviewSeconds(outcome.durationSeconds)}</dd>
                  </div>
                )}
                <div>
                  <dt>{trial ? 'Interview access' : 'Weekly attempts remaining'}</dt>
                  <dd className="tabular-nums">
                    {trial ? (locked ? 'Locked' : 'Free trial') : `${remaining} of ${weeklyCap}`}
                  </dd>
                </div>
                {bonusAvailable > 0 && (
                  <div>
                    <dt>Extra attempts available</dt>
                    <dd className="tabular-nums">{bonusAvailable}</dd>
                  </div>
                )}
              </dl>

              {trial && locked && <p className="interview-note">{lockMessage} {advanceLink}</p>}
              {!trial && copy.tone !== 'error' && (
                <p className="interview-note">
                  This interview used one attempt. Technical errors don’t count.
                </p>
              )}

              {weeklyLimitWarning}

              <div className="interview-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={startAnother}
                  disabled={!hasInterviewAllowance}
                >
                  {locked ? <LockKeyhole size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
                  <span>Start another interview</span>
                </button>
                <Link className="btn-secondary" href="/sessions">
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>Back to Tracks</span>
                </Link>
              </div>
            </section>

            {transcript.length > 0 && (
              <aside className="interview-panel interview-transcript-panel" aria-labelledby="interview-transcript-title">
                <h3 id="interview-transcript-title">Interview transcript</h3>
                <TranscriptTurns transcript={transcript} />
              </aside>
            )}
          </div>
        );
      })()}
    </div>
  );
}

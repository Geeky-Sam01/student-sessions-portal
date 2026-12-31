'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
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
  FileText,
  LoaderCircle,
  LockKeyhole,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  Timer,
  VolumeX,
  Headphones,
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
import { useMayaReplay } from './interview-replay';
import { InterviewWave } from './interview-wave';
import { MayaOrb } from './maya-orb';
import { useInterviewBattery, useInterviewWakeLock } from './interview-device';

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
  grade: {
    score: number | null;
    contributed?: number;
    summary: string;
    dimensions: Array<{ name: string; score: number }>;
    strengths: string[];
    improvements: string[];
    nextSteps: string[];
  } | null;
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

function transitionInterviewScreen(update: () => void) {
  if (typeof document.startViewTransition !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}
type Outcome = {
  reason: string;
  message?: string;
  durationSeconds?: number;
  connectionLost?: boolean;
};

type TokenPayload = {
  token: string;
  serverUrl: string;
  attemptId?: number;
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
  speaking?: number;
};

const TRANSCRIPTION_TOPIC = 'lk.transcription';
const END_FALLBACK_MS = 8000;
const DISCONNECT_DELAY_MS = 600;
const AGENT_LEFT_GRACE_MS = 2500;
const TIME_UP_GRACE_SECONDS = 20;
const SPEAKING_RELEASE_MS = 650;

function normalizeCheckpointProgress(value: unknown): InterviewCheckpointProgress | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const total = Number(record.total);
  const steps = record.checkpoints;
  const allowed = ['upcoming', 'current', 'covered', 'partial', 'unassessed', 'not_demonstrated', 'declined', 'skipped'];
  if (!Number.isInteger(total) || total < 1 || !Array.isArray(steps) || steps.length !== total) return null;
  if (!steps.every((step) => typeof step === 'string' && allowed.includes(step))) return null;
  const completed = steps.filter((step) => ['covered', 'partial', 'unassessed', 'not_demonstrated', 'declined'].includes(step)).length;
  const current = steps.indexOf('current');
  return {
    total,
    completed,
    current: current < 0 ? null : current + 1,
    checkpoints: steps as InterviewCheckpointProgress['checkpoints'],
  };
}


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
  const startDialog = useRef<HTMLDialogElement>(null);
  const warningAudioRef = useRef<HTMLAudioElement | null>(null);
  const fullscreenRequestedRef = useRef(false);
  const [screenWarning, setScreenWarning] = useState('');
  const [screenFullscreen, setScreenFullscreen] = useState(false);
  const monitoringScreen = phase === 'starting' || phase === 'active';

  useEffect(() => {
    if (!monitoringScreen) return;
    function warn(message: string) {
      setScreenWarning(message);
      const audio = warningAudioRef.current;
      if (audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
      }
    }
    function onFullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      setScreenFullscreen(active);
      if (!active && fullscreenRequestedRef.current) {
        warn('Full screen was exited. Return to full screen to continue.');
      }
      if (active) {
        fullscreenRequestedRef.current = true;
        setScreenWarning('');
      }
    }
    function onVisibilityChange() {
      if (document.hidden) warn('Tab switching was detected. Return to the interview tab.');
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    onFullscreenChange();
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (fullscreenRequestedRef.current && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
      fullscreenRequestedRef.current = false;
      setScreenWarning('');
    };
  }, [monitoringScreen]);

  function enterInterviewFullscreen() {
    if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) {
      setScreenWarning('Full screen is unavailable in this browser.');
      return;
    }
    void document.documentElement.requestFullscreen().then(() => {
      fullscreenRequestedRef.current = true;
      setScreenWarning('');
    }).catch(() => {
      setScreenWarning('Full screen could not be enabled. Use the button to try again.');
    });
  }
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
  const [studentSpeaking, setStudentSpeaking] = useState(false);
  const [remoteAudioTrack, setRemoteAudioTrack] = useState<MediaStreamTrack | null>(null);
  const { available: replayAvailable, repeat } = useMayaReplay(remoteAudioTrack, interviewerSpeaking);
  const [caption, setCaption] = useState('');
  const [previousCaptions, setPreviousCaptions] = useState<string[]>([]);
  const latestCaption = useRef('');
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const captionBody = useRef<HTMLDivElement>(null);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [outputId, setOutputId] = useState('default');
  const [outputError, setOutputError] = useState('');
  const [micTest, setMicTest] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [silenceSecondsLeft, setSilenceSecondsLeft] = useState<number | null>(null);
  const [callMaxSeconds, setCallMaxSeconds] = useState(maxSeconds);
  const [callWrapupSeconds, setCallWrapupSeconds] = useState(wrapupSeconds);
  const [hasAnswer, setHasAnswer] = useState(false);
  const [checkpointProgress, setCheckpointProgress] = useState<InterviewCheckpointProgress | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [attemptId, setAttemptId] = useState<number | null>(null);
  const [transcript, setTranscript] = useState<{ role: string; text: string; seq: number }[] | null>(null);
  const [transcriptError, setTranscriptError] = useState('');
  const transcriptDialog = useRef<HTMLDialogElement>(null);
  const recentDisclosure = useRef<HTMLDetailsElement>(null);
  const [openRecent, setOpenRecent] = useState(false);

  useEffect(() => {
    if (openRecent && recentDisclosure.current) {
      recentDisclosure.current.open = true;
      recentDisclosure.current.scrollIntoView({ block: 'start' });
      setOpenRecent(false);
    }
  }, [openRecent, outcome]);

  async function viewTranscript() {
    if (!attemptId) return;
    setTranscript(null);
    setTranscriptError('');
    transcriptDialog.current?.showModal();
    try {
      const response = await fetch(`/api/interview/transcript?attemptId=${attemptId}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Transcript could not be loaded.');
      const data = await response.json();
      setTranscript(data.messages);
    } catch {
      setTranscriptError('Transcript could not be loaded. Please try again.');
    }
  }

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
    if (mountedRef.current) {
      setRemoteAudioTrack(null);
      setInterviewerSpeaking(false);
      setStudentSpeaking(false);
    }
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
      transitionInterviewScreen(() => {
        setOutcome(finalOutcome);
        setEnding(false);
        setMicBusy(false);
        setMicError(null);
        setReconnecting(false);
        setAudioBlocked(false);
        setStatusMessage('');
        setPhase('ended');
      });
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
    if (progress) setCheckpointProgress(progress);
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
        setStatusMessage('Maya will begin shortly…');
      }
    }
  }

  async function startInterview() {
    if (startingRef.current || phaseRef.current !== 'idle') return;
    startingRef.current = true;
    startDialog.current?.close();
    try {
      if (!document.fullscreenElement) {
        if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) throw new Error('unavailable');
        await document.documentElement.requestFullscreen();
      }
      if (document.fullscreenElement !== document.documentElement) throw new Error('unavailable');
    } catch {
      startingRef.current = false;
      if (mountedRef.current) setStartError({ message: 'Full screen is required to start the interview. Please allow full screen and try again.' });
      return;
    }
    fullscreenRequestedRef.current = true;
    warningAudioRef.current = new Audio('/interview-warning.wav');
    warningAudioRef.current.preload = 'auto';
    finishedRef.current = false;
    endingRef.current = false;
    intentionalRef.current = false;
    statusFromAgentRef.current = false;
    clearAllTimers();
    startedAtRef.current = null;

    if (mountedRef.current) {
      setStartError(null);
      setOutcome(null);
      setHasAnswer(false);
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

    setAttemptId(Number.isInteger(payload.attemptId) ? payload.attemptId! : null);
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
      setStudentSpeaking(speakers.some((speaker) => speaker === activeRoom.localParticipant));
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
        setRemoteAudioTrack(track.mediaStreamTrack);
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
      setRemoteAudioTrack((current) => current === track.mediaStreamTrack ? null : current);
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

    // Decode live interviewer text while preserving the existing clock and answer tracking.
    const handleTranscription = async (
      reader: TextStreamReader,
      participantInfo: { identity: string },
    ) => {
      if (!mountedRef.current || roomRef.current !== activeRoom) return;
      const student = participantInfo.identity === activeRoom.localParticipant.identity;
      const decoder = new TranscriptChunkDecoder();
      let text = '';
      let startedCaption = false;
      function showCaption(value: string) {
        if (!startedCaption) {
          startedCaption = true;
          if (latestCaption.current) {
            const previous = latestCaption.current;
            setPreviousCaptions((items) => [...items, previous].slice(-20));
          }
        }
        latestCaption.current = value;
        setCaption(value);
      }
      try {
        for await (const chunk of reader) {
          if (!mountedRef.current || finishedRef.current || roomRef.current !== activeRoom) return;
          if (student) {
            if (chunk.trim()) setHasAnswer(true);
            continue;
          }
          text += decoder.push(chunk);
          if (text.trim() && !isInterviewCueText(text)) {
            showCaption(text.trim());
            beginInterviewClock();
          }
        }
        text += decoder.flush();
        if (!student && roomRef.current === activeRoom && text.trim() && !isInterviewCueText(text)) {
          showCaption(text.trim());
          beginInterviewClock();
        }
      } catch {
        // A stream may close while the room disconnects.
      }
    };

    try {
      activeRoom.registerTextStreamHandler(TRANSCRIPTION_TOPIC, handleTranscription);
    } catch {
      // Audio can continue if the SDK already registered a handler.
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
    phaseRef.current = 'active';
    if (!statusFromAgentRef.current) {
      setStatusMessage('Maya will begin shortly…');
    }
    transitionInterviewScreen(() => setPhase('active'));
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

  async function refreshOutputs() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setOutputs(devices.filter((device) => device.kind === 'audiooutput'));
    } catch {
      // Output selection is unavailable in some browsers.
    }
  }

  async function changeOutput(id: string) {
    const room = roomRef.current;
    if (!room) return;
    try {
      const changed = await room.switchActiveDevice('audiooutput', id);
      if (!changed) throw new Error('Output unavailable');
      setOutputId(id);
      setOutputError('');
    } catch {
      setOutputError('Could not change audio output in this browser.');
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
    if (!mountedRef.current) return;
    setOutcome(null);
    setCaption('');
    setPreviousCaptions([]);
    latestCaption.current = '';
    setCaptionExpanded(false);
    setStudentSpeaking(false);
    setRemoteAudioTrack(null);
    setOutputId('default');
    setOutputError('');
    setHasAnswer(false);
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
      ? 'Maya'
      : audioBlocked
        ? 'Audio is blocked'
        : !interviewClockStarted || !interviewerJoined
          ? statusMessage || 'Waiting for Maya…'
          : showWrapup || checkpointProgress?.current === null
            ? 'Wrapping up'
            : micMuted
              ? 'Mic muted'
              : studentSpeaking ? 'You' : 'Maya';
  useEffect(() => {
    const body = captionBody.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [caption, captionExpanded]);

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
        <div className="interview-layout">
          <section data-tour="interview-content" className="interview-panel interview-start-card" aria-labelledby="interview-start-title">
            <div className="interview-start-head">
              <div className="interview-start-title">
                <div className="interview-setup-orb" aria-hidden="true">
                  <MayaOrb state="idle" size="fill" />
                </div>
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
                  onClick={() => startDialog.current?.showModal()}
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

              <dialog ref={startDialog} className="interview-exit-dialog" aria-labelledby="start-dialog-title" aria-describedby="start-dialog-description">
                <h2 id="start-dialog-title">Start in full screen?</h2>
                <p id="start-dialog-description">Your interview with Maya will take place in full-screen mode. Your browser may ask for permission.</p>
                <div className="interview-actions">
                  <button type="button" className="btn-secondary" onClick={() => startDialog.current?.close()}>Cancel</button>
                  <button type="button" className="btn-primary" onClick={() => { void startInterview(); }}>Continue to full screen</button>
                </div>
              </dialog>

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

            <details ref={recentDisclosure} className="interview-disclosure" open={locked || undefined}>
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
                        {attempt.grade.score !== null && attempt.grade.contributed != null && <span>Based on {attempt.grade.contributed} {attempt.grade.contributed === 1 ? 'question' : 'questions'}</span>}
                        <strong>{attempt.grade.score === null ? 'Insufficient evidence' : `Interview grade · ${attempt.grade.score}/100`}</strong>
                        <p>{attempt.grade.summary}</p>
                        {attempt.grade.dimensions.length > 0 && (
                          <ul className="interview-grade-dims" aria-label="Dimension scores">
                            {attempt.grade.dimensions.map((dimension) => (
                              <li key={dimension.name}>
                                <div className="interview-grade-dim-head">
                                  <span>{dimension.name}</span>
                                  <span className="tabular-nums">{dimension.score}</span>
                                </div>
                                <div className="interview-grade-bar" aria-hidden="true">
                                  <span style={{ width: `${Math.max(0, Math.min(100, dimension.score))}%` }} />
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                        {(attempt.grade.strengths.length > 0 || attempt.grade.improvements.length > 0 || attempt.grade.nextSteps.length > 0) && (
                          <div className="interview-grade-lists">
                            {attempt.grade.strengths.length > 0 && (
                              <div>
                                <h4>Strengths</h4>
                                <ul>
                                  {attempt.grade.strengths.map((item, index) => <li key={index}>{item}</li>)}
                                </ul>
                              </div>
                            )}
                            {attempt.grade.improvements.length > 0 && (
                              <div>
                                <h4>Improvements</h4>
                                <ul>
                                  {attempt.grade.improvements.map((item, index) => <li key={index}>{item}</li>)}
                                </ul>
                              </div>
                            )}
                            {attempt.grade.nextSteps.length > 0 && (
                              <div>
                                <h4>Next steps</h4>
                                <ul>
                                  {attempt.grade.nextSteps.map((item, index) => <li key={index}>{item}</li>)}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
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
        <div className="interview-layout">
          <section className="interview-panel interview-call" aria-labelledby="interview-call-title">
            <div className="interview-call-head">
              <div className="interview-call-person">
                <h2 tabIndex={-1} id="interview-call-title">Maya · AI interviewer</h2>
                <p className="interview-call-sub">{activeLevelLabel} interview</p>
              </div>
              <div className="interview-output">
                <Headphones size={17} aria-hidden="true" />
                <select aria-label="Audio output" value={outputId} onFocus={() => { void refreshOutputs(); }}
                  onChange={(event) => { void changeOutput(event.target.value); }}>
                  <option value="default">Default audio</option>
                  {outputs.filter((device) => device.deviceId !== 'default').map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>{device.label || `Audio output ${index + 1}`}</option>
                  ))}
                </select>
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

            {outputError && <p className="interview-status" role="alert">{outputError}</p>}
            {screenWarning && (
              <div className="interview-banner interview-banner-warning" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{screenWarning}</span>
                <button type="button" className="interview-small-btn" onClick={() => setScreenWarning('')}>Dismiss</button>
              </div>
            )}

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
              <section aria-live="polite" className="interview-checkpoint-progress" aria-label="Interview question progress">
                <strong className="interview-checkpoint-label">
                  {checkpointProgress.current === null
                    ? `${checkpointProgress.completed} of ${checkpointProgress.total} resolved`
                    : `Question ${checkpointProgress.current} of ${checkpointProgress.total}`}
                </strong>
                <ol className="interview-checkpoint-rail">
                  {checkpointProgress.checkpoints.map((status, index) => (
                    <li
                      key={index}
                      className={`interview-checkpoint-step is-${status}`}
                      aria-label={`Question ${index + 1}: ${status === 'covered' ? 'complete' : status === 'partial' ? 'partial, not scored' : status === 'unassessed' ? 'not assessed' : status === 'not_demonstrated' ? 'not demonstrated' : status === 'declined' ? 'declined' : status === 'skipped' ? 'skipped' : status === 'current' ? 'in progress' : 'up next'}`}
                      aria-current={status === 'current' ? 'step' : undefined}
                    />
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

            <div className="interview-stage">
              <div className="interview-live-orb" aria-hidden="true">
                <InterviewWave room={roomRef} remoteTrack={remoteAudioTrack} speaking={mayaSpeaking}
                  studentSpeaking={studentSpeaking} muted={micMuted} enabled={!reconnecting && !ending && !timeUp} />
              </div>
              <p className="interview-voice-status" role="status">
                {ending ? 'Ending interview…' : timeUp ? 'Time’s up — finishing…' : liveStatus}
              </p>
              {micMuted && liveStatus !== 'Mic muted' && <span className="interview-muted-status">Mic muted</span>}
            </div>

            <section className="interview-caption" aria-label="Live caption">
              <div className="interview-caption-head">
                <span>Live caption</span>
                <button type="button" onClick={() => setCaptionExpanded(!captionExpanded)} aria-expanded={captionExpanded}>
                  {captionExpanded ? 'Collapse' : 'Expand'} <ChevronDown size={15} aria-hidden="true" />
                </button>
              </div>
              <div ref={captionBody} className={`interview-caption-body${captionExpanded ? ' is-expanded' : ''}`}>
                {captionExpanded && previousCaptions.map((line, index) => (
                  <p className="interview-caption-previous" key={index}>{line}</p>
                ))}
                <p>{caption || 'Maya’s questions will appear here when the interview begins.'}</p>
              </div>
            </section>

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
              <button type="button" className="btn-secondary" disabled={!replayAvailable || mayaSpeaking || ending}
                onClick={repeat} title="Replay Maya’s last spoken segment">
                <RotateCcw size={16} aria-hidden="true" /> Repeat
              </button>
              {!screenFullscreen && (
                <button type="button" className="btn-secondary interview-fullscreen-btn" onClick={enterInterviewFullscreen}>
                  Full screen
                </button>
              )}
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
            </div>
            <dialog ref={exitDialog} className="interview-exit-dialog" aria-labelledby="exit-title">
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
          <div className="interview-layout">
            <section
              className={`interview-panel interview-outcome interview-outcome-${copy.tone}`}
              aria-labelledby="interview-outcome-title"
            >
              <div className="interview-outcome-orb" aria-hidden="true"><MayaOrb state="idle" size="fill" /></div>
              <div className="interview-outcome-head">
                <span className="interview-outcome-icon" aria-hidden="true">
                  <OutcomeIcon size={22} strokeWidth={1.8} />
                </span>
                <div>
                  <p className="eyebrow">AI Interview</p>
                  <h2 tabIndex={-1} id="interview-outcome-title">{copy.title}</h2>
                  <p className="interview-outcome-body" role="status" aria-live="polite">
                    {copy.tone === 'success' ? 'Your session ended normally and has been saved to Recent attempts.' : copy.body}
                  </p>
                </div>
              </div>

              {copy.detail && <p className="interview-note">{copy.detail}</p>}

              {copy.tone !== 'error' && (
                <div className="interview-grade">
                  {hasAnswer ? (
                    <>
                      <div className="interview-grade-heading">
                        <strong>Interview grading will appear here</strong>
                        <span className="interview-grading-pill"><Clock size={13} aria-hidden="true" /> Pending review</span>
                      </div>
                      <p>Your score and question-by-question feedback will be ready after review.</p>
                      <div className="interview-grade-actions">
                        <button type="button" className="btn-secondary" onClick={() => {
                          startAnother();
                          setOpenRecent(true);
                        }}>View in Recent attempts <ArrowRight size={14} aria-hidden="true" /></button>
                        {attemptId && <button type="button" className="btn-secondary" onClick={() => { void viewTranscript(); }}>
                          <FileText size={14} aria-hidden="true" /> View transcript
                        </button>}
                      </div>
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
                {checkpointProgress && <div>
                  <dt>Questions resolved</dt>
                  <dd className="tabular-nums">{checkpointProgress.completed} of {checkpointProgress.total}</dd>
                </div>}
                <div>
                  <dt>{trial ? 'Interview access' : 'Weekly attempts'}</dt>
                  <dd className="tabular-nums">
                    {trial ? (locked ? 'Locked' : 'Free trial') : `${remaining} of ${weeklyCap} left`}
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
              {weeklyLimitWarning}

              <div className="interview-outcome-footer">
                {!trial && copy.tone !== 'error' && <p className="interview-note">
                  This interview used one attempt.<br />Technical errors don’t count.
                </p>}
              <div className="interview-actions">
                <Link className="btn-secondary" href="/sessions">
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>Back to Tracks</span>
                </Link>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={startAnother}
                  disabled={!hasInterviewAllowance}
                >
                  {locked ? <LockKeyhole size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
                  <span>Start another interview</span>
                </button>
              </div>
              </div>
              <dialog ref={transcriptDialog} className="interview-exit-dialog interview-transcript-dialog" aria-labelledby="student-transcript-title">
                <div className="interview-grade-heading">
                  <h2 id="student-transcript-title">Interview transcript</h2>
                  <button type="button" className="btn-secondary" onClick={() => transcriptDialog.current?.close()}>Close</button>
                </div>
                {transcriptError ? <p role="alert">{transcriptError}</p> : transcript === null ? <p role="status">Loading transcript…</p>
                  : transcript.length === 0 ? <p>No transcript was recorded for this attempt.</p>
                    : <ol>{transcript.map((message) => <li key={message.seq}>
                      <strong>{message.role === 'user' || message.role === 'student' ? 'You' : 'Interviewer'}</strong>
                      <p>{message.text}</p>
                    </li>)}</ol>}
              </dialog>
            </section>

          </div>
        );
      })()}
    </div>
  );
}

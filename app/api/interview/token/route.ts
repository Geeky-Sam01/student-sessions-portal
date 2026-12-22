import { AccessToken, RoomAgentDispatch, RoomConfiguration } from 'livekit-server-sdk';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';
import {
  INTERVIEW_AGENT_NAME,
  INTERVIEW_LEVELS,
  INTERVIEW_ROOM_EMPTY_TIMEOUT_SECONDS,
  INTERVIEW_WORKER_CLAIM_TIMEOUT_MS,
  WEEKLY_ATTEMPT_WINDOW_MS,
  getInterviewTiming,
  interviewParticipantIdentity,
  interviewRoomName,
  normalizeInterviewLevel,
  type InterviewJobMetadata,
} from '@/lib/interview';
import { livekitConfig } from '@/lib/livekit';
import { hasConfiguredQuestions } from '@/lib/interview-questions';
import { interviewWorkerIsReady } from '@/lib/interview-worker';
import { sanitizeCandidateName } from '@/lib/interview-prompt';
import { studentAccessIsActive } from '@/lib/student-access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function jsonError(status: number, code: string, error: string, extra: Record<string, unknown> = {}) {
  return Response.json({ error, code, ...extra }, { status });
}

function isUniqueError(error: unknown): boolean {
  const value = error as { code?: string; message?: string } | null;
  return (
    value?.code === '23505' ||
    /unique|duplicate key/i.test(String(value?.message ?? ''))
  );
}

// Tokens are short-lived and per-attempt; only the student themselves may request one.
export async function POST(request: Request) {
  const user = await me();
  if (!user) return jsonError(401, 'unauthorized', 'Please log in again.');
  if (user.role !== 'student') {
    return jsonError(403, 'not_student', 'AI Interview is available to students only.');
  }
  if (Number(user.ai_interview_enabled ?? 0) !== 1) {
    return jsonError(403, 'not_enabled', 'AI Interview has not been activated for your account yet.');
  }
  if (!studentAccessIsActive(user.access_until)) {
    return jsonError(403, 'access_expired', 'Your portal access has expired. Renew access to use AI Interview.');
  }

  const config = livekitConfig();
  if (!config) {
    return jsonError(503, 'not_configured', "AI Interview isn't ready yet. Please ask your admin to finish setting it up, then try again.");
  }
  const timing = getInterviewTiming(process.env);
  const studentId = Number(user.id);
  const now = Date.now();

  // An attempt left open by a crashed worker must not lock the student out forever.
  const staleAfterMs = timing.maxSeconds * 1000 + 5 * 60 * 1000;
  const openAttempts = await sql`
    select id, started_at, worker_claimed_at from interview_attempts
    where student_id=${studentId} and ended_at is null
    order by started_at desc
  `;
  let hasActiveAttempt = false;
  for (const row of openAttempts) {
    const startedAt = Number(row.started_at ?? 0);
    const pendingTooLong = row.worker_claimed_at == null && now - startedAt >= INTERVIEW_WORKER_CLAIM_TIMEOUT_MS;
    if (pendingTooLong || now - startedAt >= staleAfterMs) {
      const duration = Math.max(0, Math.round((now - startedAt) / 1000));
      await sql`
        update interview_attempts
        set ended_at=${now}, end_reason='error', duration_seconds=${duration}
        where id=${row.id} and ended_at is null
          and (started_at <= ${now - staleAfterMs} or worker_claimed_at is null)
      `;
    } else {
      hasActiveAttempt = true;
    }
  }
  if (!hasActiveAttempt && openAttempts.length) {
    const remaining = await sql`select id from interview_attempts where student_id=${studentId} and ended_at is null limit 1`;
    hasActiveAttempt = remaining.length > 0;
  }
  if (hasActiveAttempt) {
    return jsonError(409, 'in_progress', 'You already have an interview in progress. Finish it before starting another.');
  }
  if (process.env.INTERVIEW_WORKER_MODE !== 'livekit-cloud' && !(await interviewWorkerIsReady())) {
    return jsonError(503, 'worker_unavailable', "AI Interview is temporarily unavailable. Please try again in a minute.");
  }

  // Weekly cap counts ended attempts except network/infrastructure failures.
  const since = now - WEEKLY_ATTEMPT_WINDOW_MS;
  const countable = await sql`
    select a.id, a.started_at from interview_attempts a
    join users u on u.id=a.student_id
    where a.student_id=${studentId}
      and a.started_at >= ${since}
      and a.ended_at is not null
      and (a.end_reason is null or a.end_reason <> 'error')
      and (u.interview_attempt_reset_at is null or a.started_at >= u.interview_attempt_reset_at)
    order by a.started_at asc
  `;
  const used = countable.length;
  if (used >= timing.weeklyAttemptCap) {
    const oldest = countable.length ? Number(countable[0].started_at ?? now) : now;
    const resetsAt = new Date(oldest + WEEKLY_ATTEMPT_WINDOW_MS).toISOString();
    return jsonError(
      429,
      'weekly_cap',
      `You have used all ${timing.weeklyAttemptCap} interview attempts for this week. You can try again after ${new Date(resetsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.`,
      { cap: timing.weeklyAttemptCap, used, resetsAt },
    );
  }

  let requestedLevel: unknown;
  try {
    const body = (await request.json()) as { level?: unknown } | null;
    requestedLevel = body?.level;
  } catch {
    requestedLevel = undefined;
  }
  if (requestedLevel !== undefined && requestedLevel !== null && String(requestedLevel).trim() !== '') {
    const key = String(requestedLevel).trim();
    if (!INTERVIEW_LEVELS.some((item) => item.key === key)) {
      return jsonError(400, 'invalid_level', 'Choose Early career, Mid-level, or Senior.');
    }
  }
  const level = normalizeInterviewLevel(
    requestedLevel !== undefined && requestedLevel !== null && String(requestedLevel).trim() !== ''
      ? requestedLevel
      : user.interview_level,
  );
  // Interviews are driven by admin-authored questions. Without any for this level,
  // there is nothing to ask, so fail before creating an attempt or changing the level.
  if (!(await hasConfiguredQuestions(level))) {
    return jsonError(
      503,
      'not_configured',
      "AI Interview isn't ready for this level yet. Please ask your admin to add its questions, then try again.",
    );
  }
  if (level !== user.interview_level) {
    await sql`update users set interview_level=${level} where id=${studentId} and role='student'`;
  }
  const roomName = interviewRoomName(studentId);
  const studentName = sanitizeCandidateName(user.name || user.username || 'Student') || 'Student';
  const identity = interviewParticipantIdentity(studentId);

  let attemptId: number;
  try {
    const inserted = await sql`
      insert into interview_attempts(student_id, level, room_name, started_at)
      values (${studentId}, ${level}, ${roomName}, ${now})
      returning id
    `;
    attemptId = Number(inserted[0]?.id);
    if (!Number.isInteger(attemptId) || attemptId < 1) throw new Error('Failed to create interview attempt.');
  } catch (error) {
    if (isUniqueError(error)) {
      return jsonError(409, 'in_progress', 'You already have an interview in progress. Finish it before starting another.');
    }
    throw error;
  }

  const metadata: InterviewJobMetadata = {
    attemptId,
    studentId,
    level,
    studentName,
    maxDurationSeconds: timing.maxSeconds,
    wrapupSeconds: timing.wrapupSeconds,
    silencePromptSeconds: timing.silencePromptSeconds,
    reconnectSeconds: timing.reconnectSeconds,
  };

  try {
    const token = new AccessToken(config.apiKey, config.apiSecret, {
      identity,
      name: studentName,
      ttl: timing.maxSeconds + 600, // interview window + reconnection grace
      metadata: JSON.stringify({ attemptId, level }),
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    token.roomConfig = new RoomConfiguration({
      name: roomName,
      emptyTimeout: INTERVIEW_ROOM_EMPTY_TIMEOUT_SECONDS,
      departureTimeout: 30,
      maxParticipants: 2,
      agents: [
        new RoomAgentDispatch({
          agentName: INTERVIEW_AGENT_NAME,
          metadata: JSON.stringify(metadata),
        }),
      ],
    });
    const jwt = await token.toJwt();
    return Response.json({
      token: jwt,
      serverUrl: config.url,
      roomName,
      attemptId,
      level,
      maxSeconds: timing.maxSeconds,
      wrapupSeconds: timing.wrapupSeconds,
    });
  } catch (error) {
    console.error('interview token mint failed', error);
    await sql`
      update interview_attempts
      set ended_at=${Date.now()}, end_reason='error', duration_seconds=0
      where id=${attemptId} and ended_at is null
    `;
    return jsonError(500, 'token_failed', 'Could not start the interview right now. Please try again.');
  }
}

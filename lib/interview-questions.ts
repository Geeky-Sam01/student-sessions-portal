// Server/worker-only database helpers for admin-authored interview questions.
// The worker imports this from ../.. and the Next.js app via @/lib; both use lib/db.

import { sql } from './db';
import {
  INTERVIEW_CUE_PREFIX,
  normalizeInterviewLevel,
  normalizeInterviewQuestionPhase,
  parseInterviewPlan,
  type InterviewLevel,
  type InterviewPlan,
  type InterviewPlanCheckpoint,
} from './interview';

export type InterviewQuestionRow = {
  id: number;
  level: InterviewLevel;
  phase: string;
  question: string;
  followUps: string[];
  required: boolean;
  active: boolean;
  sortOrder: number;
};

export function parseFollowUps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 6)
    .map((value) =>
      String(value ?? '')
        .normalize('NFKC')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .split(INTERVIEW_CUE_PREFIX)
        .join('a platform note')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 400),
    )
    .filter(Boolean);
}

function cleanQuestion(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .split(INTERVIEW_CUE_PREFIX)
    .join('a platform note')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function fromRow(row: Record<string, any>): InterviewQuestionRow {
  let followUps: string[] = [];
  try {
    followUps = parseFollowUps(typeof row.follow_ups === 'string' ? JSON.parse(row.follow_ups) : row.follow_ups);
  } catch {
    followUps = [];
  }
  return {
    id: Number(row.id),
    level: normalizeInterviewLevel(row.level),
    phase: String(row.phase ?? 'behavioral'),
    question: cleanQuestion(row.question),
    followUps,
    required: Number(row.required ?? 1) === 1,
    active: Number(row.active ?? 1) === 1,
    sortOrder: Number(row.sort_order ?? 0),
  };
}

/** All questions for the admin table, or one level's questions in display order. */
export async function listInterviewQuestions(level?: unknown): Promise<InterviewQuestionRow[]> {
  const rows = level
    ? await sql`select id,level,phase,question,follow_ups,required,active,sort_order from interview_questions where level=${normalizeInterviewLevel(level)} order by sort_order,id`
    : await sql`select id,level,phase,question,follow_ups,required,active,sort_order from interview_questions order by level,sort_order,id`;
  return rows.map(fromRow);
}

/** Admin table page. Pagination is applied by the database so large question banks stay cheap. */
export async function pageInterviewQuestions(limit: number, offset: number): Promise<InterviewQuestionRow[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const safeOffset = Math.max(0, Math.floor(offset));
  const rows = await sql`
    select id,level,phase,question,follow_ups,required,active,sort_order
    from interview_questions
    order by case level when ${'early_career'} then 0 when ${'mid'} then 1 when ${'senior'} then 2 else 3 end, sort_order, id
    limit ${safeLimit} offset ${safeOffset}
  `;
  return rows.map(fromRow);
}

export type InterviewQuestionLevelCount = { level: string; total: number; active: number };

/** Total and active counts for the level summary cards. */
export async function countInterviewQuestionsByLevel(): Promise<InterviewQuestionLevelCount[]> {
  const rows = await sql`
    select level, count(*) as total, sum(case when active=${1} then 1 else 0 end) as active
    from interview_questions
    group by level
  `;
  return rows.map((row) => ({
    level: String(row.level ?? ''),
    total: Number(row.total ?? 0),
    active: Number(row.active ?? 0),
  }));
}

/** The token route uses this to block a level that the admin has not configured. */
export async function hasConfiguredQuestions(level: unknown): Promise<boolean> {
  const rows = await sql`select 1 from interview_questions where level=${normalizeInterviewLevel(level)} and active=1 limit 1`;
  return rows.length > 0;
}

/**
 * Select the questions for one attempt. The first selected question by sort order is
 * the opener. Prefer questions not yet used by this student, preserving admin
 * order. Once all active questions have been used, allow them to be reused.
 */
export async function buildInterviewPlan(
  level: unknown,
  maxSeconds: number,
  excludeIds: number[] = [],
): Promise<InterviewPlan | null> {
  const key = normalizeInterviewLevel(level);
  const rows = await sql`
    select id,level,phase,question,follow_ups,required,active,sort_order
    from interview_questions where level=${key} and active=1 order by sort_order,id
  `;
  const excluded = new Set(excludeIds.filter((id) => Number.isInteger(id) && id > 0));
  const active = rows.map(fromRow).filter((row) => row.id > 0 && row.question);
  const unused = active.filter((row) => !excluded.has(row.id));
  const available = unused.length ? unused : active;
  if (!available.length) return null;

  // Reserve time for the opening and scheduling variability. These per-turn
  // estimates are planning assumptions, not measured voice latency guarantees.
  const remaining = Number(maxSeconds);
  if (!Number.isFinite(remaining) || remaining <= 30) return null;
  let budget = remaining - 30;
  const selected: InterviewQuestionRow[] = [];
  for (const question of available) {
    // Existing follow-ups are adaptive. Reserve for each configured probe so
    // the plan also has room when every probe is needed.
    const estimatedSeconds = 110 + question.followUps.length * 45;
    if (estimatedSeconds > budget) break;
    selected.push(question);
    budget -= estimatedSeconds;
  }
  if (!selected.length) return null;
  const checkpoints: InterviewPlanCheckpoint[] = selected.map((row) => ({
    id: row.id,
    phase: normalizeInterviewQuestionPhase(row.phase),
    question: row.question,
    followUps: row.followUps,
    required: row.required,
  }));
  return { version: 1, level: key, checkpoints };
}

/** Questions already used by this student, so later attempts do not repeat them. */
export async function priorQuestionIds(studentId: number, currentAttemptId: number): Promise<number[]> {
  const rows = await sql`
    select c.question_id
    from interview_attempt_checkpoints c
    join interview_attempts a on a.id=c.attempt_id
    where a.student_id=${studentId} and a.id<>${currentAttemptId} and c.status<>'skipped'
    order by a.started_at desc
  `;
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const row of rows) {
    const id = Number(row.question_id);
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export async function saveInterviewPlan(attemptId: number, plan: InterviewPlan): Promise<void> {
  await sql`update interview_attempts set plan_json=${JSON.stringify(plan)} where id=${attemptId}`;
}

export async function loadInterviewPlan(attemptId: number): Promise<InterviewPlan | null> {
  const rows = await sql`select plan_json from interview_attempts where id=${attemptId}`;
  return parseInterviewPlan(rows[0]?.plan_json);
}

export async function markCheckpoint(attemptId: number, questionId: number, status: 'covered' | 'asked' | 'asked:1' | 'asked:2' | 'not_demonstrated' | 'skipped'): Promise<void> {
  const updatedAt = Date.now();
  await sql`
    insert into interview_attempt_checkpoints(attempt_id,question_id,status,updated_at)
    values (${attemptId},${questionId},${status},${updatedAt})
    on conflict (attempt_id,question_id) do update set status=excluded.status, updated_at=excluded.updated_at
  `;
}

export async function checkpointStatuses(attemptId: number): Promise<Record<number, string>> {
  const rows = await sql`select question_id,status from interview_attempt_checkpoints where attempt_id=${attemptId}`;
  const result: Record<number, string> = {};
  for (const row of rows) result[Number(row.question_id)] = String(row.status ?? 'asked');
  return result;
}

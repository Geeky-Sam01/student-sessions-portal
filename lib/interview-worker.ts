import { sql } from './db';
import { INTERVIEW_AGENT_NAME } from './interview';

export const INTERVIEW_WORKER_HEARTBEAT_MAX_AGE_MS = 45_000;

export async function touchInterviewWorker(now = Date.now()): Promise<void> {
  await sql`
    insert into interview_worker_status(agent_name,heartbeat_at)
    values (${INTERVIEW_AGENT_NAME},${now})
    on conflict (agent_name) do update set heartbeat_at=excluded.heartbeat_at
  `;
}

export async function interviewWorkerIsReady(now = Date.now()): Promise<boolean> {
  const rows = await sql`select heartbeat_at from interview_worker_status where agent_name=${INTERVIEW_AGENT_NAME}`;
  return rows.length > 0 && now - Number(rows[0].heartbeat_at ?? 0) <= INTERVIEW_WORKER_HEARTBEAT_MAX_AGE_MS;
}

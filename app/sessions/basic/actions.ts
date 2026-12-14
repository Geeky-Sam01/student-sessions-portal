'use server';

import { revalidatePath } from 'next/cache';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive, todayInPortalTimezone } from '@/lib/student-access';
import { fmtDate, isoDate } from '@/lib/validate';

export type CompletionState = { error?: string };

export async function markSessionComplete(
  _prev: CompletionState,
  f: FormData,
): Promise<CompletionState> {
  const user = await need();
  if (user.role !== 'student') return { error: 'Only students can mark sessions complete.' };

  const sessionId = Number(f.get('session_id'));
  if (!Number.isInteger(sessionId) || sessionId < 1) return { error: 'Invalid session.' };
  if (!studentAccessIsActive(user.access_until)) {
    return { error: 'Your access has ended. Renew to continue.' };
  }

  const row = (await sql`
    select s.session_date
    from sessions s
    join session_access a on a.session_id = s.id
    where s.id = ${sessionId} and a.user_id = ${user.id} and s.track = 'basic'
  `)[0];
  if (!row) return { error: 'That session is not assigned to you.' };
  if (isoDate(row.session_date) > todayInPortalTimezone()) {
    return { error: `This session can be marked complete from ${fmtDate(row.session_date)}.` };
  }

  await sql`
    insert into session_completions(user_id, session_id, completed_at)
    values (${user.id}, ${sessionId}, ${Date.now()})
    on conflict (user_id, session_id) do nothing
  `;
  revalidatePath('/sessions/basic');
  revalidatePath('/sessions');
  return {};
}

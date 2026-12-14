'use server';

import { revalidatePath } from 'next/cache';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';

export type AdminCompletionState = { error?: string };

export async function setStudentSessionCompletion(
  _prev: AdminCompletionState,
  f: FormData,
): Promise<AdminCompletionState> {
  await need(true);

  const userId = Number(f.get('user_id'));
  const sessionId = Number(f.get('session_id'));
  const doneValue = String(f.get('done') ?? '');
  if (!Number.isInteger(userId) || userId < 1 || !Number.isInteger(sessionId) || sessionId < 1) {
    return { error: 'Invalid student or session.' };
  }
  if (doneValue !== '1' && doneValue !== '0') return { error: 'Invalid completion action.' };

  const assigned = (await sql`
    select 1
    from session_access a
    join users u on u.id = a.user_id
    where a.session_id = ${sessionId} and a.user_id = ${userId} and u.role = 'student'
  `)[0];
  if (!assigned) return { error: 'That student is not assigned to this session.' };

  if (doneValue === '1') {
    await sql`
      insert into session_completions(user_id, session_id, completed_at)
      values (${userId}, ${sessionId}, ${Date.now()})
      on conflict (user_id, session_id) do nothing
    `;
  } else {
    await sql`delete from session_completions where user_id = ${userId} and session_id = ${sessionId}`;
  }

  revalidatePath('/admin/sessions');
  revalidatePath('/admin/students');
  revalidatePath('/sessions/basic');
  revalidatePath('/sessions');
  return {};
}

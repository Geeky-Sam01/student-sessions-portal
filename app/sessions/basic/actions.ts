'use server';

import { need } from '@/lib/auth';

export type CompletionState = { error?: string };

export async function markSessionComplete(
  _prev: CompletionState,
  f: FormData,
): Promise<CompletionState> {
  const user = await need();
  void f;
  return user.role === 'student'
    ? { error: 'Your instructor marks sessions complete.' }
    : { error: 'Only admins can mark sessions complete.' };
}

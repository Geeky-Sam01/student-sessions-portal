'use client';

import { useActionState } from 'react';
import { FormButton } from '@/app/form-button';
import { setStudentSessionCompletion } from './actions';

export function AdminCompletionForm({
  sessionId,
  userId,
  completed,
}: {
  sessionId: number | string;
  userId: number | string;
  completed: boolean;
}) {
  const [result, action] = useActionState(setStudentSessionCompletion, {});
  return (
    <form action={action} className="admin-completion-form" data-admin-completion-form>
      <input type="hidden" name="session_id" value={sessionId} />
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="done" value={completed ? '0' : '1'} />
      <FormButton className="btn-secondary" pendingLabel={completed ? 'Undoing…' : 'Saving…'}>
        {completed ? 'Undo' : 'Mark complete'}
      </FormButton>
      {result.error && <p role="alert" className="alert-error">{result.error}</p>}
    </form>
  );
}

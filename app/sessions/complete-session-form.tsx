'use client';

import { useActionState } from 'react';
import { FormButton } from '@/app/form-button';
import { markSessionComplete } from './basic/actions';

export function CompleteSessionForm({
  sessionId,
  sessionNumber,
}: {
  sessionId: number | string;
  sessionNumber: number | string;
}) {
  const [result, action] = useActionState(markSessionComplete, {});
  return (
    <form action={action} className="completion-form" data-completion-form>
      <input type="hidden" name="session_id" value={sessionId} />
      <FormButton
        className="btn-secondary"
        pendingLabel="Saving…"
        confirmation={`Mark Session ${sessionNumber} complete? This can't be undone — ask your instructor to fix a mistake.`}
      >
        Mark complete
      </FormButton>
      {result.error && <p role="alert" className="alert-error">{result.error}</p>}
    </form>
  );
}

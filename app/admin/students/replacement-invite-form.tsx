'use client';

import { useActionState } from 'react';
import { CopyButton } from '@/app/copy-button';
import { FormButton } from '@/app/form-button';
import { currentStudentInvite, replaceStudentInvite } from './actions';

export function ReplacementInviteForm({ id }: { id: number }) {
  const [result, action] = useActionState(replaceStudentInvite, {});
  const [current, showCurrent] = useActionState(currentStudentInvite, {});
  return <div className="grid gap-2">
    <form action={showCurrent}><input type="hidden" name="id" value={id} /><FormButton className="btn-secondary" pendingLabel="Loading…">Show active invite</FormButton></form>
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <FormButton className="btn-secondary" pendingLabel="Creating…">Create replacement invite</FormButton>
    </form>
    {result.error && <p role="alert" className="alert-error">{result.error}</p>}
    {(result.url || current.url) && <div className="grid gap-2" role="status">
      <p className="alert-success">Replacement invite ready. Copy this one-time link and send it to the student within 24 hours. It stays available here until you leave this page.</p>
      <div className="flex gap-2"><input className="field-input min-w-0" aria-label="Invite link" readOnly value={result.url || current.url} onFocus={(e) => e.currentTarget.select()} /><CopyButton value={result.url || current.url!} label="Copy invite link" /></div>
    </div>}
  </div>;
}

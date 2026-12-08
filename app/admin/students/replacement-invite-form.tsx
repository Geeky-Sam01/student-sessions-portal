'use client';

import { useActionState } from 'react';
import { CopyButton } from '@/app/copy-button';
import { FormButton } from '@/app/form-button';
import { replaceStudentInvite } from './actions';

export function ReplacementInviteForm({ id }: { id: number }) {
  const [result, action] = useActionState(replaceStudentInvite, {});
  return <div className="grid gap-2">
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <FormButton className="btn-secondary" pendingLabel="Creating…">Create replacement invite</FormButton>
    </form>
    {result.error && <p role="alert" className="alert-error">{result.error}</p>}
    {result.url && <div className="grid gap-2" role="status">
      <p className="muted">This one-time link expires in 24 hours.</p>
      <div className="flex gap-2"><input className="field-input min-w-0" aria-label="Replacement invite link" readOnly value={result.url} onFocus={(e) => e.currentTarget.select()} /><CopyButton value={result.url} label="Copy invite link" /></div>
    </div>}
  </div>;
}

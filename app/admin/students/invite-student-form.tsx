'use client';

import { useActionState } from 'react';
import { FormButton } from '@/app/form-button';
import { createStudentInvite } from './actions';

export function InviteStudentForm() {
  const [result, action] = useActionState(createStudentInvite, {});
  return <>
    <form action={action} className="form-grid">
      <label className="field-label">Full name<input className="field-input" name="n" maxLength={100} required /></label>
      <label className="field-label">Username<input className="field-input" name="u" autoCapitalize="none" autoComplete="off" required /></label>
      <label className="field-label">Email address<input className="field-input" name="e" type="email" autoComplete="email" required /></label>
      <div className="form-grid-full"><FormButton pendingLabel="Creating invite…">Create invite link</FormButton></div>
    </form>
    {result.error && <p role="alert" className="alert-error mt-3">{result.error}</p>}
    {result.url && <div className="mt-4 grid gap-2" role="status">
      <p className="alert-success">Student created. Copy this one-time link and send it to the student within 24 hours.</p>
      <input className="field-input" aria-label="One-time invite link" readOnly value={result.url} onFocus={(e) => e.currentTarget.select()} />
    </div>}
  </>;
}

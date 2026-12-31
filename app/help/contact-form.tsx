'use client';

import { useActionState } from 'react';
import { contactSupport } from './contact-action';
import styles from '../student-onboarding.module.css';

export function ContactForm({ email }: { email: string }) {
  const [result, action, pending] = useActionState(contactSupport, {});
  return <section className={styles.editorBody} aria-labelledby="contact-title">
    <h2 id="contact-title">Contact me</h2>
    <form action={action} className={styles.form}>
      <label>Main issue<input className="field-input" name="issue" maxLength={120} required /></label>
      <label>Description<textarea name="description" rows={4} maxLength={4000} required /></label>
      <label>Email<input className="field-input" name="email" type="email" autoComplete="email" maxLength={254} defaultValue={email} readOnly={Boolean(email)} required /></label>
      {result.error && <p role="alert" className={styles.error}>{result.error}</p>}
      {result.success && <p role="status">{result.success}</p>}
      {result.mailto && <p role="status">Email delivery is not configured yet. <a className="text-link" href={result.mailto}>Open your email app to send this message</a>.</p>}
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? 'Submitting…' : 'Submit'}</button>
    </form>
  </section>;
}

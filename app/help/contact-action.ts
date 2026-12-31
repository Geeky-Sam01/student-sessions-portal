'use server';

import { needStudent } from '@/lib/student-profile';
import { sql } from '@/lib/db';
import { allowBucketAttempt, rateLimitBucketKey } from '@/lib/login-rate-limit';

export type ContactResult = { error?: string; success?: string; mailto?: string };

export async function contactSupport(_previous: ContactResult, form: FormData): Promise<ContactResult> {
  const user = await needStudent();
  const issue = String(form.get('issue') ?? '').trim();
  const description = String(form.get('description') ?? '').trim();
  const row = (await sql`select email from users where id=${user.id} and role='student'`)[0];
  const email = String(row?.email || form.get('email') || '').trim();
  if (!issue || issue.length > 120 || !description || description.length > 4000 ||
    email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Enter an issue, a description and a valid email address.' };
  }
  if (!(await allowBucketAttempt(rateLimitBucketKey('student-contact', String(user.id)), 6))) {
    return { error: 'Too many requests. Please try again in 15 minutes.' };
  }
  const subject = `Classroom support: ${issue.replace(/[\r\n]/g, ' ')}`;
  const body = `Issue: ${issue}\nStudent: ${user.name}\nEmail: ${email}\n\n${description}`;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.CONTACT_EMAIL_FROM;
  if (!key || !from) {
    return { mailto: `mailto:samannway1@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: ['samannway1@gmail.com'], reply_to: email, subject, text: body }),
      cache: 'no-store',
    });
    if (!response.ok) return { error: 'Email delivery failed. Please try again later.' };
    return { success: 'Your message was sent.' };
  } catch {
    return { error: 'Email delivery failed. Please try again later.' };
  }
}

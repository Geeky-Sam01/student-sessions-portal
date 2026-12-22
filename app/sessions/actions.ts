'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function joinAdvanceWaitlist() {
  const user = await need();
  if (user.role !== 'student') redirect('/sessions');
  const promo = (await sql`select progress,promo_active from track_progress where track_key='advance'`)[0];
  if (!promo || Number(promo.promo_active) !== 1 || Number(promo.progress) >= 100) return false;
  await sql`update users set advance_waitlist=1 where id=${user.id} and role='student'`;
  revalidatePath('/sessions');
  revalidatePath('/admin/students');
  return true;
}

export async function dismissAdvancePreview() {
  const user = await need();
  if (user.role !== 'student') return false;

  const [dismissal] = await sql`
    update users set advance_preview_dismissed=${1}
    where id=${user.id} and role=${'student'}
    returning id
  `;
  if (!dismissal) return false;

  revalidatePath('/sessions');
  return true;
}

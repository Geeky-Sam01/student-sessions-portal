'use server';

import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { needStudent } from '@/lib/student-profile';
import { validateLearningProfile } from '@/lib/student-profile-validation';

export type ProfileResult = { ok: boolean; error?: string };

export async function saveLearningProfile(form: FormData): Promise<ProfileResult> {
  const user = await needStudent();
  const parsed = validateLearningProfile(form);
  if (!parsed.ok) return parsed;
  const { level, goals, topics } = parsed.profile;
  await sql`update users set learning_level=${level || null}, learning_goals=${goals || null},
    learning_topics=${topics || null}, student_onboarding_pending=0 where id=${user.id} and role='student'`;
  revalidatePath('/profile');
  return { ok: true };
}

export async function skipLearningProfile(): Promise<ProfileResult> {
  const user = await needStudent();
  await sql`update users set student_onboarding_pending=0 where id=${user.id} and role='student'`;
  return { ok: true };
}

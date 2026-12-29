import 'server-only';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import type { LearningProfile } from '@/lib/student-profile-types';


export async function needStudent() {
  const user = await need();
  if (user.role !== 'student') {
    const { redirect } = await import('next/navigation');
    redirect('/sessions');
  }
  return user;
}

export async function getStudentProfile(id: number): Promise<LearningProfile> {
  const row = (await sql`select learning_level,learning_goals,learning_topics from users where id=${id} and role='student'`)[0];
  return {
    level: String(row?.learning_level ?? ''),
    goals: String(row?.learning_goals ?? ''),
    topics: String(row?.learning_topics ?? ''),
  };
}

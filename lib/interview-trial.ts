import { sql } from './db';

// Prior full interviews also prevent a new trial after deactivation.
export async function hasUsedInterview(studentId: number) {
  const rows = await sql`
    select id from interview_attempts where student_id=${studentId}
      and ended_at is not null and (end_reason is null or end_reason <> 'error')
    limit 1
  `;
  return rows.length > 0;
}

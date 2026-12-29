import { me } from '@/lib/auth';
import { sql } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await me();
  if (!user || user.role !== 'student') {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const rawId = new URL(request.url).searchParams.get('attemptId') ?? '';
  const attemptId = Number(rawId);
  if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(attemptId) || attemptId < 1) {
    return Response.json({ error: 'Invalid attempt' }, { status: 400 });
  }
  const attempt = (await sql`
    select id from interview_attempts
    where id=${attemptId} and student_id=${user.id} and ended_at is not null
  `)[0];
  if (!attempt) return Response.json({ error: 'Not found' }, { status: 404 });
  const rows = await sql`
    select seq, role, text from interview_messages where attempt_id=${attemptId} order by seq
  `;
  return Response.json({
    messages: rows.map(row => ({ seq: Number(row.seq), role: String(row.role), text: String(row.text) })),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

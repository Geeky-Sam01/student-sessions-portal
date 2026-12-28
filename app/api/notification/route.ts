import { me } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function GET() {
  const user = await me();
  if (user?.role !== 'student') return new Response(null, { status: 403 });
  const [notice] = await sql`select version, message, link from notifications n
    where not exists (select 1 from notification_dismissals d
      where d.student_id=${user.id} and d.version=n.version)`;
  return Response.json(notice ?? null, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  const user = await me();
  const sameOrigin = request.headers.get('sec-fetch-site') === 'same-origin'
    || request.headers.get('origin') === new URL(request.url).origin;
  if (user?.role !== 'student' || !sameOrigin)
    return new Response(null, { status: 403 });
  const version = request.headers.get('X-Notification-Version');
  if (!version || !/^[a-f0-9-]{36}$/.test(version)) return new Response(null, { status: 400 });
  await sql`insert into notification_dismissals (student_id, version)
    select ${user.id}, version from notifications where version=${version}
    on conflict(student_id) do update set version=excluded.version`;
  return new Response(null, { status: 204 });
}

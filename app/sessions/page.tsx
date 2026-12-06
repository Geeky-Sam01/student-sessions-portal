import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { fmtDate } from '@/lib/validate';

export const dynamic = 'force-dynamic';

const btn = 'block text-center rounded-lg border border-stone-900 py-3 font-medium active:bg-stone-100';

export default async function P() {
  const u = await need();
  const q =
    u.role === 'admin'
      ? await sql`select * from sessions order by session_number`
      : await sql`select s.* from sessions s join session_access a on a.session_id=s.id where a.user_id=${u.id} order by s.session_number`;

  if (!q.length) return <p className="text-stone-500 mt-8">No sessions have been shared with you yet.</p>;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {q.map((s) => (
        <article key={s.id} className="bg-white border rounded-xl p-4 flex flex-col gap-3">
          <div>
            <p className="text-sm text-stone-500">Session {s.session_number}</p>
            <h2 className="text-lg font-semibold">{s.title}</h2>
            <p className="text-sm text-stone-500">{fmtDate(s.session_date)}</p>
          </div>
          {s.presentation_url && (
            <a className={btn} href={s.presentation_url} target="_blank" rel="noreferrer">
              Presentation
            </a>
          )}
          {s.material_url && (
            <a className={btn} href={s.material_url} target="_blank" rel="noreferrer">
              Material
            </a>
          )}
          {s.booking_url && (
            <a className={btn + ' bg-stone-900 text-white'} href={s.booking_url} target="_blank" rel="noreferrer">
              Book appointment
            </a>
          )}
        </article>
      ))}
    </div>
  );
}

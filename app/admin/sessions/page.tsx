import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { cleanUrl, fail, fmtDate, isIsoDate, isUniqueViolation, isoDate, succeed } from '@/lib/validate';

export const dynamic = 'force-dynamic';

async function save(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id')) || 0;
  const n = Number(f.get('n'));
  const t = String(f.get('t') ?? '').trim();
  const d = String(f.get('d') ?? '').trim();
  const p = cleanUrl(f.get('p'));
  const m = cleanUrl(f.get('m'));
  const b = cleanUrl(f.get('b'));

  if (!Number.isInteger(n) || n < 1) fail('/admin/sessions', 'Session number must be a positive whole number.');
  if (!t) fail('/admin/sessions', 'Title is required.');
  if (t.length > 200) fail('/admin/sessions', 'Title must be 200 characters or fewer.');
  if (!isIsoDate(d)) fail('/admin/sessions', 'Enter a valid session date.');
  if (p === false) fail('/admin/sessions', 'Presentation link must be a valid http(s) URL.');
  if (m === false) fail('/admin/sessions', 'Material link must be a valid http(s) URL.');
  if (b === false) fail('/admin/sessions', 'Booking link must be a valid http(s) URL.');

  if (id) {
    const exists = await sql`select id from sessions where id=${id}`;
    if (!exists.length) fail('/admin/sessions', 'That session no longer exists.');
  }

  const students = new Set((await sql`select id from users where role='student'`).map((r) => Number(r.id)));
  const ids = [...new Set(f.getAll('st').map(Number).filter((studentId) => students.has(studentId)))];

  let sid = id;
  try {
    if (id) {
      await sql`update sessions set session_number=${n},title=${t},session_date=${d},presentation_url=${p},material_url=${m},booking_url=${b} where id=${id}`;
    } else {
      const inserted = await sql`insert into sessions(session_number,title,session_date,presentation_url,material_url,booking_url) values (${n},${t},${d},${p},${m},${b}) returning id`;
      sid = Number(inserted[0].id);
    }
    await sql`delete from session_access where session_id=${sid}`;
    for (const userId of ids) {
      await sql`insert into session_access(session_id,user_id) values (${sid},${userId}) on conflict do nothing`;
    }
  } catch (error) {
    if (isUniqueViolation(error)) fail('/admin/sessions', `Session number ${n} is already in use.`);
    throw error;
  }

  revalidatePath('/admin/sessions');
  succeed('/admin/sessions', id ? 'Session saved.' : 'Session added.');
}

async function del(f: FormData) {
  'use server';
  await need(true);
  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/sessions', 'Invalid session.');

  await sql`delete from session_access where session_id=${id}`;
  await sql`delete from sessions where id=${id}`;
  revalidatePath('/admin/sessions');
  succeed('/admin/sessions', 'Session deleted.');
}

const input = 'w-full border rounded-lg px-3 py-2 text-base';

function F({ s, st, on }: { s?: any; st: any[]; on: number[] }) {
  return (
    <form action={save} className="grid sm:grid-cols-2 gap-3">
      <input type="hidden" name="id" value={s?.id ?? ''} />
      <input
        className={input}
        name="n"
        type="number"
        min={1}
        step={1}
        placeholder="Session number"
        aria-label="Session number"
        defaultValue={s?.session_number}
        required
      />
      <input
        className={input}
        name="d"
        type="date"
        aria-label="Session date"
        defaultValue={s?.iso}
        required
      />
      <input
        className={input + ' sm:col-span-2'}
        name="t"
        placeholder="Title"
        aria-label="Session title"
        maxLength={200}
        defaultValue={s?.title}
        required
      />
      <input
        className={input}
        name="p"
        type="url"
        placeholder="Presentation link"
        aria-label="Presentation link"
        defaultValue={s?.presentation_url ?? ''}
      />
      <input
        className={input}
        name="m"
        type="url"
        placeholder="Material link"
        aria-label="Material link"
        defaultValue={s?.material_url ?? ''}
      />
      <input
        className={input}
        name="b"
        type="url"
        placeholder="Cal.com booking link"
        aria-label="Cal.com booking link"
        defaultValue={s?.booking_url ?? ''}
      />
      <fieldset className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <legend className="font-medium mb-1">Visible to</legend>
        {st.length === 0 && <span className="text-stone-500">Add students first.</span>}
        {st.map((x) => (
          <label key={x.id} className="flex items-center gap-2 py-1">
            <input type="checkbox" name="st" value={x.id} defaultChecked={on.includes(Number(x.id))} className="size-4" />
            {x.name}
          </label>
        ))}
      </fieldset>
      <button className="sm:col-span-2 bg-stone-900 text-white rounded-lg py-3">
        {s ? 'Save session' : 'Add session'}
      </button>
    </form>
  );
}

const th = 'px-4 py-3 font-medium';
const td = 'px-4 py-3 align-middle';

export default async function P({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; ok?: string; edit?: string }>;
}) {
  await need(true);
  const sp = await searchParams;
  const { err, ok } = sp;
  const editId = Number(sp.edit) || 0;

  const st = await sql`select id,name from users where role='student' order by name`;
  const ss: any[] = (await sql`select * from sessions order by session_number`).map((s) => ({
    ...s,
    iso: isoDate(s.session_date),
  }));
  const ac = await sql`select session_id,user_id from session_access`;
  const box = 'bg-white border rounded-xl p-4';

  const editing = editId ? ss.find((s) => Number(s.id) === editId) : undefined;
  const studentName = new Map(st.map((x) => [Number(x.id), String(x.name)]));
  const namesBySession = new Map<number, string[]>();
  for (const a of ac) {
    const sid = Number(a.session_id);
    const name = studentName.get(Number(a.user_id));
    if (!name) continue;
    const list = namesBySession.get(sid) ?? [];
    list.push(name);
    namesBySession.set(sid, list);
  }

  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">Manage sessions</h1>
      {err && <p className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{err}</p>}
      {ok && <p className="bg-green-50 border border-green-200 text-green-800 rounded-lg px-3 py-2 text-sm">{ok}</p>}

      {editing && (
        <section className={box}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-medium">
              Edit session {editing.session_number}: {editing.title}
            </h2>
            <Link href="/admin/sessions" className="text-sm underline">
              Cancel
            </Link>
          </div>
          <F
            s={editing}
            st={st}
            on={ac.filter((a) => Number(a.session_id) === Number(editing.id)).map((a) => Number(a.user_id))}
          />
        </section>
      )}

      <details className={box}>
        <summary className="font-medium cursor-pointer">New session</summary>
        <div className="mt-3">
          <F st={st} on={[]} />
        </div>
      </details>

      <div className="bg-white border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-stone-500 border-b bg-stone-50">
            <tr>
              <th className={th}>#</th>
              <th className={th}>Title</th>
              <th className={th}>Date</th>
              <th className={th}>Links</th>
              <th className={th}>Assigned to</th>
              <th className={th + ' text-right'}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {ss.map((s) => {
              const names = namesBySession.get(Number(s.id)) ?? [];
              const noLinks = !s.presentation_url && !s.material_url && !s.booking_url;
              return (
                <tr key={s.id} className="border-b last:border-0">
                  <td className={td + ' text-stone-500'}>{s.session_number}</td>
                  <td className={td + ' font-medium'}>{s.title}</td>
                  <td className={td + ' whitespace-nowrap text-stone-500'}>{fmtDate(s.session_date)}</td>
                  <td className={td}>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {s.presentation_url && (
                        <a className="underline" href={s.presentation_url} target="_blank" rel="noreferrer">
                          Presentation
                        </a>
                      )}
                      {s.material_url && (
                        <a className="underline" href={s.material_url} target="_blank" rel="noreferrer">
                          Material
                        </a>
                      )}
                      {s.booking_url && (
                        <a className="underline" href={s.booking_url} target="_blank" rel="noreferrer">
                          Booking
                        </a>
                      )}
                      {noLinks && <span className="text-stone-400">—</span>}
                    </div>
                  </td>
                  <td className={td}>
                    {names.length ? (
                      <span title={names.join(', ')}>
                        {names.length === 1 ? '1 student' : `${names.length} students`}
                      </span>
                    ) : (
                      <span className="text-stone-400">None</span>
                    )}
                  </td>
                  <td className={td + ' whitespace-nowrap text-right'}>
                    <div className="flex items-center justify-end gap-4">
                      <Link className="text-sm underline" href={`/admin/sessions?edit=${s.id}`}>
                        Edit
                      </Link>
                      <form action={del}>
                        <input type="hidden" name="id" value={s.id} />
                        <button className="text-red-600 text-sm">Delete</button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {ss.length === 0 && (
          <p className="text-stone-500 text-sm px-4 py-6">No sessions yet. Add the first one above.</p>
        )}
      </div>
    </div>
  );
}

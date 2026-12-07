import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { FormButton } from '@/app/form-button';
import { StudentAccessPicker } from '@/app/admin/student-access-picker';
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
  const description = String(f.get('desc') ?? '').trim();
  const d = String(f.get('d') ?? '').trim();
  const p = cleanUrl(f.get('p'));
  const m = cleanUrl(f.get('m'));
  const b = cleanUrl(f.get('b'));

  if (!Number.isInteger(n) || n < 1) fail('/admin/sessions', 'Session number must be a positive whole number.');
  if (!t) fail('/admin/sessions', 'Title is required.');
  if (t.length > 200) fail('/admin/sessions', 'Title must be 200 characters or fewer.');
  if (description.length > 1000) fail('/admin/sessions', 'Description must be 1,000 characters or fewer.');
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
      await sql`update sessions set session_number=${n},title=${t},description=${description},session_date=${d},presentation_url=${p},material_url=${m},booking_url=${b} where id=${id}`;
    } else {
      const inserted = await sql`insert into sessions(session_number,title,description,session_date,presentation_url,material_url,booking_url) values (${n},${t},${description},${d},${p},${m},${b}) returning id`;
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

async function saveSharedBooking(f: FormData) {
  'use server';
  await need(true);

  const url = cleanUrl(f.get('url'));
  if (url === false) fail('/admin/sessions', 'Shared booking link must be a valid http(s) URL.');

  await sql`insert into portal_settings(id,booking_url) values (1,${url}) on conflict (id) do update set booking_url=excluded.booking_url`;
  revalidatePath('/admin/sessions');
  revalidatePath('/sessions/basic');
  succeed('/admin/sessions', url ? 'Shared booking link saved.' : 'Shared booking link cleared.');
}

function SessionForm({ s, st, on }: { s?: any; st: any[]; on: number[] }) {
  return (
    <form action={save} className="form-grid">
      <input type="hidden" name="id" value={s?.id ?? ''} />
      <label className="field-label">
        Session number
        <input className="field-input" name="n" type="number" min={1} step={1} defaultValue={s?.session_number} required />
      </label>
      <label className="field-label">
        Session date
        <input className="field-input" name="d" type="date" defaultValue={s?.iso} required />
      </label>
      <label className="field-label form-grid-full">
        Title
        <input className="field-input" name="t" maxLength={200} defaultValue={s?.title} required />
      </label>
      <label className="field-label form-grid-full">
        Session description (optional)
        <span className="field-help">A short summary students will see on the session card.</span>
        <textarea className="field-input field-textarea" name="desc" rows={3} maxLength={1000} defaultValue={s?.description ?? ''} />
      </label>
      <label className="field-label">
        Presentation link (optional)
        <input className="field-input" name="p" type="url" defaultValue={s?.presentation_url ?? ''} />
      </label>
      <label className="field-label">
        Material link (optional)
        <input className="field-input" name="m" type="url" defaultValue={s?.material_url ?? ''} />
      </label>
      <label className="field-label">
        Legacy per-session booking URL (optional)
        <span className="field-help">The shared booking URL takes priority for all students.</span>
        <input className="field-input" name="b" type="url" defaultValue={s?.booking_url ?? ''} />
      </label>
      <StudentAccessPicker students={st} selectedIds={on} />
      <div className="form-grid-full">
        <FormButton pendingLabel="Saving…">{s ? 'Save session' : 'Add session'}</FormButton>
      </div>
    </form>
  );
}

export default async function ManageSessionsPage({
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
  const bookingSetting = await sql`select id,booking_url from portal_settings where id=1`;
  const sharedBookingUrl = bookingSetting.length
    ? bookingSetting[0].booking_url ?? ''
    : ss.find((session) => session.booking_url)?.booking_url ?? '';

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
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Manage sessions</h1>
          <p className="page-subtitle">Schedule classes, share resources, and choose who can see each session.</p>
        </div>
      </header>
      <div className="space-y-4">
      {err && <p role="alert" className="alert-error">{err}</p>}
      {ok && <p role="status" className="alert-success">{ok}</p>}

      <section className="editor-panel">
        <div className="editor-body">
          <form action={saveSharedBooking} className="form-grid">
            <div className="form-grid-full">
              <h2 className="font-semibold">Shared booking link</h2>
              <p className="page-subtitle">This single link appears for every student as “Book next session”.</p>
            </div>
            <label className="field-label form-grid-full">
              Cal.com booking URL
              <input className="field-input" name="url" type="url" defaultValue={sharedBookingUrl} placeholder="https://cal.com/…" />
            </label>
            <div className="form-grid-full">
              <FormButton pendingLabel="Saving…">Save shared booking link</FormButton>
            </div>
          </form>
        </div>
      </section>

      {editing && (
        <section id="edit-session" className="editor-panel p-4 animate-in">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-semibold wrap-anywhere">
              Edit session {editing.session_number}: {editing.title}
            </h2>
            <Link href="/admin/sessions" className="btn-secondary">
              Cancel
            </Link>
          </div>
          <SessionForm
            key={editing.id}
            s={editing}
            st={st}
            on={ac.filter((a) => Number(a.session_id) === Number(editing.id)).map((a) => Number(a.user_id))}
          />
        </section>
      )}

      <details className="editor-panel" open={err && !editing ? true : undefined}>
        <summary className="editor-summary">New session</summary>
        <div className="editor-body">
          <SessionForm st={st} on={[]} />
        </div>
      </details>

      <div className="table-panel" role="region" aria-label="Sessions list" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Title</th>
              <th scope="col">Date</th>
              <th scope="col">Links</th>
              <th scope="col">Assigned to</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {ss.map((s) => {
              const names = namesBySession.get(Number(s.id)) ?? [];
              const noLinks = !s.presentation_url && !s.material_url && !s.booking_url;
              return (
                <tr key={s.id}>
                  <td data-label="#" className="muted tabular-nums">{s.session_number}</td>
                  <td data-label="Session" className="min-w-28 font-medium wrap-anywhere">{s.title}</td>
                  <td data-label="Date" className="muted whitespace-nowrap">{fmtDate(s.session_date)}</td>
                  <td data-label="Resources">
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {s.presentation_url && (
                        <a className="text-link" href={s.presentation_url} target="_blank" rel="noreferrer">
                          Presentation
                        </a>
                      )}
                      {s.material_url && (
                        <a className="text-link" href={s.material_url} target="_blank" rel="noreferrer">
                          Material
                        </a>
                      )}
                      {s.booking_url && (
                        <a className="text-link" href={s.booking_url} target="_blank" rel="noreferrer">
                          Booking
                        </a>
                      )}
                      {noLinks && <span className="session-status session-status-missing">No links</span>}
                    </div>
                  </td>
                  <td data-label="Assigned to" className="whitespace-nowrap">
                    {names.length ? (
                      <span title={names.join(', ')}>
                        {names.length === 1 ? '1 student' : `${names.length} students`}
                      </span>
                    ) : (
                      <span className="session-status session-status-missing">No students</span>
                    )}
                  </td>
                  <td data-label="Actions">
                    <div className="flex items-center gap-2">
                      <Link className="btn-secondary" href={`/admin/sessions?edit=${s.id}#edit-session`} aria-label={`Edit ${s.title}`}>
                        Edit
                      </Link>
                      <form action={del}>
                        <input type="hidden" name="id" value={s.id} />
                        <FormButton className="btn-danger" pendingLabel="Deleting…" confirmation={`Delete “${s.title}”?`}>
                          Delete
                        </FormButton>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {ss.length === 0 && (
          <p className="muted px-4 py-6">No sessions yet. Use New session to add the first one.</p>
        )}
      </div>
      </div>
    </div>
  );
}

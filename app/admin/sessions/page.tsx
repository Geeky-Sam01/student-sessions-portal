import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { FormButton } from '@/app/form-button';
import { StudentAccessPicker } from '@/app/admin/student-access-picker';
import { AdminCompletionForm } from './admin-completion-form';
import { sql } from '@/lib/db';
import { need } from '@/lib/auth';
import { cleanUrl, fail, fmtDate, isIsoDate, isUniqueViolation, isoDate, succeed } from '@/lib/validate';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL, isTrackKey, trackLabel } from '@/lib/tracks';

export const dynamic = 'force-dynamic';

async function save(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id')) || 0;
  const n = Number(f.get('n'));
  const track = String(f.get('track') ?? 'basic');
  const t = String(f.get('t') ?? '').trim();
  const description = String(f.get('desc') ?? '').trim();
  const d = String(f.get('d') ?? '').trim();
  const p = cleanUrl(f.get('p'));
  const m = cleanUrl(f.get('m'));

  if (!Number.isInteger(n) || n < 1) fail('/admin/sessions', 'Session number must be a positive whole number.');
  if (!isTrackKey(track)) fail('/admin/sessions', 'Choose Core or Advance for the track.');
  if (!t) fail('/admin/sessions', 'Title is required.');
  if (t.length > 200) fail('/admin/sessions', 'Title must be 200 characters or fewer.');
  if (description.length > 1000) fail('/admin/sessions', 'Description must be 1,000 characters or fewer.');
  if (!isIsoDate(d)) fail('/admin/sessions', 'Enter a valid session date.');
  if (p === false) fail('/admin/sessions', 'Presentation link must be a valid http(s) URL.');
  if (m === false) fail('/admin/sessions', 'Material link must be a valid http(s) URL.');

  const trackLimit = track === 'advance' ? ADVANCE_TRACK_TOTAL : BASIC_TRACK_TOTAL;
  const trackCount = Number((await sql`select count(*) as n from sessions where track=${track} and id<>${id}`)[0]?.n ?? 0);
  if (trackCount >= trackLimit) fail('/admin/sessions', `${trackLabel(track)} track already has ${trackLimit} sessions.`);

  if (id) {
    const exists = await sql`select id from sessions where id=${id}`;
    if (!exists.length) fail('/admin/sessions', 'That session no longer exists.');
  }

  const students = new Set((await sql`select id from users where role='student'`).map((r) => Number(r.id)));
  const ids = [...new Set(f.getAll('st').map(Number).filter((studentId) => students.has(studentId)))];

  let sid = id;
  try {
    if (id) {
      await sql`update sessions set session_number=${n},track=${track},title=${t},description=${description},session_date=${d},presentation_url=${p},material_url=${m} where id=${id}`;
    } else {
      const inserted = await sql`insert into sessions(session_number,track,title,description,session_date,presentation_url,material_url) values (${n},${track},${t},${description},${d},${p},${m}) returning id`;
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

function SessionForm({ s, st, on }: { s?: any; st: any[]; on: number[] }) {
  return (
    <form action={save} className="form-grid">
      <input type="hidden" name="id" value={s?.id ?? ''} />
      <label className="field-label">
        Session number
        <input className="field-input" name="n" type="number" min={1} step={1} defaultValue={s?.session_number} required />
      </label>
      <label className="field-label">
        Track
        <select className="field-input" name="track" defaultValue={s?.track ?? 'basic'} required>
          <option value="basic">{`Core track (${BASIC_TRACK_TOTAL} sessions)`}</option>
          <option value="advance">{`Advance track (${ADVANCE_TRACK_TOTAL} sessions)`}</option>
        </select>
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
  const ss: any[] = (await sql`select id,session_number,track,title,description,session_date,presentation_url,material_url from sessions order by session_number`).map((s) => ({
    ...s,
    iso: isoDate(s.session_date),
  }));
  const ac = await sql`
    select a.session_id, a.user_id, u.name,
           case when c.user_id is null then 0 else 1 end as completed
    from session_access a
    join users u on u.id = a.user_id
    left join session_completions c on c.session_id = a.session_id and c.user_id = a.user_id
    where u.role = 'student'
    order by u.name
  `;
  const editing = editId ? ss.find((s) => Number(s.id) === editId) : undefined;
  const studentsBySession = new Map<number, { id: number; name: string; completed: boolean }[]>();
  for (const row of ac) {
    const sid = Number(row.session_id);
    const list = studentsBySession.get(sid) ?? [];
    list.push({ id: Number(row.user_id), name: String(row.name), completed: Boolean(Number(row.completed)) });
    studentsBySession.set(sid, list);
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

      {editing && (
        <section id="edit-session" className="editor-panel p-4 animate-in">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-semibold wrap-anywhere">
              Edit {trackLabel(editing.track)} session {editing.session_number}: {editing.title}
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
              <th scope="col">Track</th>
              <th scope="col">Title</th>
              <th scope="col">Date</th>
              <th scope="col">Links</th>
              <th scope="col">Assigned to</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {ss.map((s) => {
              const students = studentsBySession.get(Number(s.id)) ?? [];
              const completedCount = students.filter((student) => student.completed).length;
              const noLinks = !s.presentation_url && !s.material_url;
              return (
                <tr key={s.id}>
                  <td data-label="#" className="muted tabular-nums">{s.session_number}</td>
                  <td data-label="Track" className="muted whitespace-nowrap">{trackLabel(s.track)}</td>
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
                      {noLinks && <span className="session-status session-status-missing">No links</span>}
                    </div>
                  </td>
                  <td data-label="Assigned to">
                    {students.length ? (
                      <div className="admin-progress">
                        <span className="admin-progress-count" title={students.map((student) => student.name).join(', ')}>
                          {`${students.length} ${students.length === 1 ? 'student' : 'students'} · ${completedCount} completed`}
                        </span>
                        <details className="admin-progress-details">
                          <summary className="admin-progress-summary">Manage progress</summary>
                          <div className="admin-progress-roster">
                            {students.map((student) => (
                              <div key={student.id} className="admin-progress-row">
                                <span className="admin-progress-name">{student.name}</span>
                                {student.completed && <span className="completion-badge">✓ Completed</span>}
                                <AdminCompletionForm sessionId={s.id} userId={student.id} completed={student.completed} />
                              </div>
                            ))}
                          </div>
                        </details>
                      </div>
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

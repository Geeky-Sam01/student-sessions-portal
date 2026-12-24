import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { ADVANCE_TRACK_TOTAL, BASIC_TRACK_TOTAL } from '@/lib/tracks';

export const dynamic = 'force-dynamic';

async function saveProgress(formData: FormData) {
  'use server';
  await need(true);
  const progress = Number(formData.get('progress'));
  if (!Number.isInteger(progress) || progress < 10 || progress > 100 || progress % 10 !== 0) {
    redirect('/admin/tracks?err=Choose%20a%20progress%20value%20from%2010%25%20to%20100%25.');
  }
  await sql`insert into track_progress(track_key,progress) values ('advance',${progress}) on conflict (track_key) do update set progress=excluded.progress`;
  revalidatePath('/admin/tracks');
  revalidatePath('/sessions');
  redirect('/admin/tracks?ok=Advance%20track%20progress%20saved.');
}

async function setAdvancePromo(formData: FormData) {
  'use server';
  await need(true);
  const value = String(formData.get('promo_active') ?? '');
  if (value !== '0' && value !== '1') redirect('/admin/tracks?err=Invalid%20promo%20setting.');
  await sql`update track_progress set promo_active=${Number(value)} where track_key='advance'`;
  revalidatePath('/admin/tracks');
  revalidatePath('/sessions');
  redirect(`/admin/tracks?ok=Advance%20promo%20${value === '1' ? 'activated' : 'deactivated'}.`);
}

export default async function AdminTracksPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  await need(true);
  const [{ err, ok }, row, sessionCounts] = await Promise.all([
    searchParams,
    sql`select progress,promo_active from track_progress where track_key='advance'`,
    sql`select track, count(*) as n from sessions group by track`,
  ]);
  const progress = Math.max(0, Math.min(100, Number(row[0]?.progress ?? 0)));
  const promoActive = Number(row[0]?.promo_active ?? 1) === 1;
  const basicCount = Number(sessionCounts.find((entry: any) => entry.track === 'basic')?.n ?? 0);
  const advanceCount = Number(sessionCounts.find((entry: any) => entry.track === 'advance')?.n ?? 0);
  return <div>
    <header className="page-header"><div><h1 className="page-title">Tracks</h1><p className="page-subtitle">Manage the learning tracks shown to students.</p></div></header>
    {err && <p role="alert" className="alert-error">{err}</p>}
    {ok && <p role="status" className="alert-success">{ok}</p>}
    <section className="admin-section">
      <h2>Core</h2>
      <p className="muted">{`${basicCount} of ${BASIC_TRACK_TOTAL} sessions created.`}</p>
    </section>
    <section className="admin-section">
      <h2>Advance</h2>
      <p className="muted">{`${advanceCount} of ${ADVANCE_TRACK_TOTAL} sessions created. At 100% progress, students with active access can open their assigned Advance sessions.`}</p>
      <form action={saveProgress} className="form-grid">
        <label className="field-label" htmlFor="advance-progress">Progress</label>
        <select id="advance-progress" name="progress" className="field-input" defaultValue={progress < 10 ? 10 : progress}>
          {Array.from({ length: 10 }, (_, index) => (index + 1) * 10).map((value) => <option key={value} value={value}>{value}%</option>)}
        </select>
        <button className="btn-primary" type="submit">Save progress</button>
      </form>
      <div className="mt-5 border-t border-[var(--color-border)] pt-4">
        <p className="muted mb-3">{promoActive ? 'The preview popup is active for all students.' : 'The preview popup is hidden from all students.'}</p>
        <form action={setAdvancePromo}>
          <input type="hidden" name="promo_active" value={promoActive ? '0' : '1'} />
          <button className={promoActive ? 'btn-secondary' : 'btn-primary'} type="submit">{promoActive ? 'Deactivate promo' : 'Activate promo'}</button>
        </form>
      </div>
    </section>
  </div>;
}

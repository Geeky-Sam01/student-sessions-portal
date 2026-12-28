import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { cleanUrl, fail, succeed } from '@/lib/validate';
import { Banner } from '@/app/notification';

const path = '/admin/notifications';

async function publish(data: FormData) {
  'use server';
  await need(true);
  const raw = data.get('message');
  const message = typeof raw === 'string' ? raw.trim() : '';
  const link = cleanUrl(data.get('link'));
  if (!message || message.length > 500) fail(path, 'Enter a message of up to 500 characters.');
  if (link === false || (link && link.length > 2048)) fail(path, 'Enter a valid HTTP or HTTPS link.');
  await sql`insert into notifications (slot, version, message, link)
    values (${1}, ${crypto.randomUUID()}, ${message}, ${link})
    on conflict(slot) do update set version=excluded.version, message=excluded.message, link=excluded.link`;
  succeed(path, 'Published to all students.');
}

async function withdraw(version: string) {
  'use server';
  await need(true);
  if (typeof version !== 'string' || version.length !== 36) fail(path, 'Invalid notification.');
  const rows = await sql`delete from notifications where version=${version} returning version`;
  if (!rows.length) fail(path, 'The notification has already changed.');
  succeed(path, 'Notification removed.');
}

export default async function Notifications({ searchParams }: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await need(true);
  const { ok, err } = await searchParams;
  const [live] = await sql`select version, message, link from notifications`;
  return <>
    <header className="page-header"><div>
      <h1 className="page-title">Notifications</h1>
      <p className="page-subtitle">Publish a dismissible banner to all students. Each new message replaces the previous one.</p>
    </div></header>
    {err && <p role="alert" className="alert-error">{err}</p>}
    {ok && <p role="status" className="alert-success">{ok}</p>}
    {live && <section className="admin-section">
      <h2>Live notification</h2>
      <Banner message={live.message} link={live.link} />
      <form action={withdraw.bind(null, live.version)}>
        <button className="btn-secondary">Remove notification</button>
      </form>
    </section>}
    <section className="admin-section">
      <form className="form-grid" action={publish} key={live?.version ?? 'new'}>
        <label className="field-label" htmlFor="message">Message</label>
        <textarea className="field-input" style={{ minHeight: 120 }} id="message" name="message" required maxLength={500}
          defaultValue={live?.message} placeholder="**New session available** — catch up before Friday." />
        <p className="muted">Markdown supports **bold**, *italics* and lists. Use the button below for links.</p>
        <label className="field-label" htmlFor="link">Button link (optional)</label>
        <input className="field-input" type="url" id="link" name="link" maxLength={2048} defaultValue={live?.link ?? ''} placeholder="https://…" />
        <button className="btn-primary">{live ? 'Replace for all students' : 'Publish to all students'}</button>
      </form>
    </section>
  </>;
}

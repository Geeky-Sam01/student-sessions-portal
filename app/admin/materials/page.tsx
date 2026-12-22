import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { FormButton } from '@/app/form-button';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { cleanUrl, fail, succeed } from '@/lib/validate';
import { del as deleteBlob } from '@vercel/blob';
import { ResourceForm } from './resource-form';
import { ResourceTable } from './resource-table';

export const dynamic = 'force-dynamic';

async function save(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id')) || 0;
  const title = String(f.get('title') ?? '').trim();
  const category = String(f.get('category') ?? '').trim();
  const description = String(f.get('description') ?? '').trim();
  const rawUrl = String(f.get('url') ?? '').trim();
  const url = cleanUrl(f.get('url'));
  const kind = String(f.get('kind') ?? 'link');

  if (!title) fail('/admin/materials', 'Resource title is required.');
  if (title.length > 200) fail('/admin/materials', 'Title must be 200 characters or fewer.');
  if (category.length > 80) fail('/admin/materials', 'Type must be 80 characters or fewer.');
  if (description.length > 1000) fail('/admin/materials', 'Description must be 1,000 characters or fewer.');
  if (kind !== 'link') fail('/admin/materials', 'Choose Link or use the file upload control.');
  if (rawUrl.length > 2048 || !url) fail('/admin/materials', 'Enter a valid http(s) resource URL of 2,048 characters or fewer.');

  if (id) {
    const exists = await sql`select id from resources where id=${id}`;
    if (!exists.length) fail('/admin/materials', 'That resource no longer exists.');
    const old = (await sql`select blob_path from resources where id=${id}`)[0];
    await sql`update resources set title=${title},category=${category || null},description=${description || null},url=${url},blob_path=${null},file_type=${null} where id=${id}`;
    if (old?.blob_path) await deleteBlob(old.blob_path);
  } else {
    const max = Number((await sql`select max(sort_order) as value from resources`)[0]?.value ?? 0);
    await sql`insert into resources(title,category,description,url,sort_order,created_at) values (${title},${category || null},${description || null},${url},${max + 1},${Date.now()})`;
  }

  revalidatePath('/admin/materials');
  revalidatePath('/resources');
  succeed('/admin/materials', id ? 'Resource saved.' : 'Resource added.');
}

async function del(f: FormData) {
  'use server';
  await need(true);

  const id = Number(f.get('id'));
  if (!Number.isInteger(id) || id < 1) fail('/admin/materials', 'Invalid resource.');
  const existing = (await sql`select blob_path from resources where id=${id}`)[0];
  await sql`delete from resources where id=${id}`;
  if (existing?.blob_path) await deleteBlob(existing.blob_path);
  revalidatePath('/admin/materials');
  revalidatePath('/resources');
  succeed('/admin/materials', 'Resource deleted.');
}

export default async function ManageMaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; ok?: string; edit?: string }>;
}) {
  await need(true);
  const params = await searchParams;
  const resources: any[] = await sql`select id,title,category,description,url,blob_path,sort_order,created_at from resources order by sort_order,id`;
  const editingId = Number(params.edit) || 0;
  const editing = resources.find((resource) => Number(resource.id) === editingId);

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Manage Resources</h1>
          <p className="page-subtitle">Add useful links and learning materials for all students.</p>
        </div>
      </header>

      <div className="space-y-4">
        {params.err && <p role="alert" className="alert-error">{params.err}</p>}
        {params.ok && <p role="status" className="alert-success">{params.ok}</p>}

        {editing && (
          <section id="edit-material" className="editor-panel p-4 animate-in">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-semibold wrap-anywhere">Edit {editing.title}</h2>
              <Link className="btn-secondary" href="/admin/materials">Cancel</Link>
            </div>
            <ResourceForm key={editing.id} resource={editing} save={save} />
          </section>
        )}

        <details className="editor-panel" open={params.err && !editing ? true : undefined}>
          <summary className="editor-summary">Add resource</summary>
          <div className="editor-body"><ResourceForm save={save} /></div>
        </details>

        <ResourceTable resources={resources} removeAction={del} />
      </div>
    </div>
  );
}

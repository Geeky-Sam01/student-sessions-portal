import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { ExternalLink } from 'lucide-react';
import { FormButton } from '@/app/form-button';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { cleanUrl, fail, succeed } from '@/lib/validate';
import { del as deleteBlob } from '@vercel/blob';
import { FileUploadForm } from './file-upload-form';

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

  if (!title) fail('/admin/materials', 'Resource title is required.');
  if (title.length > 200) fail('/admin/materials', 'Title must be 200 characters or fewer.');
  if (category.length > 80) fail('/admin/materials', 'Type must be 80 characters or fewer.');
  if (description.length > 1000) fail('/admin/materials', 'Description must be 1,000 characters or fewer.');
  if (rawUrl.length > 2048 || !url) fail('/admin/materials', 'Enter a valid http(s) resource URL of 2,048 characters or fewer.');

  if (id) {
    const exists = await sql`select id from resources where id=${id}`;
    if (!exists.length) fail('/admin/materials', 'That resource no longer exists.');
    await sql`update resources set title=${title},category=${category || null},description=${description || null},url=${url} where id=${id}`;
  } else {
    await sql`insert into resources(title,category,description,url) values (${title},${category || null},${description || null},${url})`;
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

function ResourceForm({ resource }: { resource?: any }) {
  return (
    <form action={save} className="form-grid">
      <input type="hidden" name="id" value={resource?.id ?? ''} />
      <label className="field-label form-grid-full">
        Title
        <input className="field-input" name="title" maxLength={200} defaultValue={resource?.title ?? ''} required />
      </label>
      <label className="field-label">
        Type (optional)
        <span className="field-help">For example: article, video, or tool.</span>
        <input className="field-input" name="category" maxLength={80} defaultValue={resource?.category ?? ''} />
      </label>
      <label className="field-label">
        Link
        <input className="field-input" name="url" type="url" maxLength={2048} defaultValue={resource?.url ?? ''} required />
      </label>
      <label className="field-label form-grid-full">
        Description (optional)
        <textarea className="field-input field-textarea" name="description" rows={3} maxLength={1000} defaultValue={resource?.description ?? ''} />
      </label>
      <div className="form-grid-full flex flex-wrap items-center gap-2">
        <FormButton pendingLabel="Saving…">{resource ? 'Save material' : 'Add material'}</FormButton>
        {resource && <Link className="btn-secondary" href="/admin/materials">Cancel</Link>}
      </div>
    </form>
  );
}

export default async function ManageMaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; ok?: string; edit?: string }>;
}) {
  await need(true);
  const params = await searchParams;
  const resources = await sql`select id,title,category,description,url,blob_path from resources order by title`;
  const editingId = Number(params.edit) || 0;
  const editing = resources.find((resource) => Number(resource.id) === editingId);

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Manage materials</h1>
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
            {editing.blob_path && <FileUploadForm key={`file-${editing.id}`} id={String(editing.id)} />}
            <ResourceForm key={editing.id} resource={editing} />
          </section>
        )}

        <details className="editor-panel" open={params.err && !editing ? true : undefined}>
          <summary className="editor-summary">Add material</summary>
          <div className="editor-body"><ResourceForm /></div>
        </details>

        <details className="editor-panel"><summary className="editor-summary">Upload PNG or SVG</summary><div className="editor-body"><p className="field-help mb-3">Private file preview with zoom and pan. Maximum size: 10 MB.</p><FileUploadForm /></div></details>

        <div className="table-panel" role="region" aria-label="Materials management" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Material</th>
                <th scope="col">Type</th>
                <th scope="col">Description</th>
                <th scope="col">Link</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {resources.map((resource) => {
                const url = cleanUrl(resource.url);
                return (
                  <tr key={resource.id}>
                    <td data-label="Material" className="font-medium wrap-anywhere">{resource.title}</td>
                    <td data-label="Type" className="muted">{resource.category || '—'}</td>
                    <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
                    <td data-label="Link">
                      {resource.blob_path ? <Link className="text-link" href={`/resources/${resource.id}`}>Preview file</Link> : url ? <a className="text-link inline-flex items-center gap-1.5" href={url} target="_blank" rel="noopener noreferrer">Open <ExternalLink size={13} aria-hidden="true" /></a> : '—'}
                    </td>
                    <td data-label="Actions">
                      <div className="flex items-center gap-2">
                        <Link className="btn-secondary" href={`/admin/materials?edit=${resource.id}#edit-material`} aria-label={`Edit ${resource.title}`}>Edit</Link>
                        <form action={del}>
                          <input type="hidden" name="id" value={resource.id} />
                          <FormButton className="btn-danger" pendingLabel="Deleting…" confirmation={`Delete “${resource.title}”?`}>Delete</FormButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {resources.length === 0 && <p className="muted px-4 py-6">No materials yet. Add the first resource above.</p>}
        </div>
      </div>
    </div>
  );
}

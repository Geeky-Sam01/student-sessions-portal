'use client';

import Link from 'next/link';
import { useState } from 'react';
import { upload } from '@vercel/blob/client';
import { FormButton } from '@/app/form-button';

export function ResourceForm({ resource, save }: { resource?: any; save: (form: FormData) => void }) {
  const [mode, setMode] = useState(resource?.blob_path ? 'file' : 'link');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(form: FormData) {
    if (mode === 'link') return save(form);
    setPending(true); setError('');
    try {
      const file = form.get('file');
      if (!(file instanceof File) || !file.size) {
        if (resource?.blob_path) {
          const response = await fetch('/api/admin/resources/save-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: form.get('id'), title: form.get('title'), category: form.get('category'), description: form.get('description') }) });
          const result = await response.json();
          if (!response.ok) { setError(result.error || 'Save failed.'); return; }
          window.location.assign('/admin/materials?ok=Resource%20saved.'); return;
        }
        setError('Choose a PNG or SVG file.'); return;
      }
      if (file.size > 10 * 1024 * 1024) { setError('File must be 10 MB or smaller.'); return; }
      const ext = file.name.toLowerCase().split('.').pop();
      const type = ext === 'png' && file.type === 'image/png' ? 'image/png' : ext === 'svg' && (file.type === 'image/svg+xml' || file.type === 'text/xml') ? 'image/svg+xml' : '';
      if (!type) { setError('Only PNG and SVG files are supported.'); return; }
      const blob = await upload(`resources/${crypto.randomUUID()}.${ext}`, file, { access: 'private', handleUploadUrl: '/api/admin/resources/upload-token' });
      const response = await fetch('/api/admin/resources/save-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: form.get('id'), title: form.get('title'), category: form.get('category'), description: form.get('description'), pathname: blob.pathname, type }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error || 'Upload failed.'); return; }
      window.location.assign('/admin/materials?ok=Resource%20saved.');
    } catch { setError('Upload failed. Please try again.'); }
    finally { setPending(false); }
  }

  return <form action={submit} className="form-grid">
    <input type="hidden" name="id" value={resource?.id ?? ''} />
    <label className="field-label form-grid-full">Title<input className="field-input" name="title" maxLength={200} defaultValue={resource?.title ?? ''} required /></label>
    <label className="field-label">Type<select className="field-input" value={mode} onChange={(event) => setMode(event.target.value)}><option value="link">Link</option><option value="file">Upload PNG or SVG</option></select></label>
    <label className="field-label">Category (optional)<input className="field-input" name="category" maxLength={80} defaultValue={resource?.category ?? ''} /></label>
    {mode === 'link' ? <label className="field-label form-grid-full">Link<input className="field-input" name="url" type="url" maxLength={2048} defaultValue={resource?.url ?? ''} required /></label> : <label className="field-label form-grid-full">PNG or SVG file (max 10 MB)<input className="field-input" name="file" type="file" accept="image/png,image/svg+xml,.png,.svg" required={!(resource?.blob_path)} /></label>}
    <label className="field-label form-grid-full">Description (optional)<textarea className="field-input field-textarea" name="description" rows={3} maxLength={1000} defaultValue={resource?.description ?? ''} /></label>
    {error && <p role="alert" className="alert-error form-grid-full">{error}</p>}
    <div className="form-grid-full flex flex-wrap items-center gap-2">{mode === 'link' ? <FormButton pendingLabel="Saving…">{resource ? 'Save resource' : 'Add resource'}</FormButton> : <button className="btn-primary" disabled={pending}>{pending ? 'Uploading…' : resource ? 'Save resource' : 'Add resource'}</button>}{resource && <Link className="btn-secondary" href="/admin/materials">Cancel</Link>}</div>
  </form>;
}

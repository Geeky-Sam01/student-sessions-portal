'use client';

import { useState } from 'react';
import { upload } from '@vercel/blob/client';

export function FileUploadForm({ id = '' }: { id?: string }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(form: FormData) {
    setPending(true); setError('');
    try {
      const file = form.get('file');
      if (!(file instanceof File)) { setError('Choose a PNG or SVG file.'); return; }
      if (file.size < 1 || file.size > 10 * 1024 * 1024) { setError('File must be 10 MB or smaller.'); return; }
      const ext = file.name.toLowerCase().split('.').pop();
      const type = ext === 'png' && file.type === 'image/png' ? 'image/png' : ext === 'svg' && (file.type === 'image/svg+xml' || file.type === 'text/xml') ? 'image/svg+xml' : '';
      if (!type) { setError('Only PNG and SVG files are supported.'); return; }
      const blob = await upload(`resources/${crypto.randomUUID()}.${ext}`, file, { access: 'private', handleUploadUrl: '/api/admin/resources/upload-token' });
      const response = await fetch('/api/admin/resources/save-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title: form.get('title'), category: form.get('category'), description: form.get('description'), pathname: blob.pathname, type }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error || 'Upload failed.'); return; }
      window.location.assign('/admin/materials?ok=File%20resource%20saved.');
    } catch { setError('Upload failed. Please try again.'); }
    finally { setPending(false); }
  }
  return <form action={submit} className="form-grid">
    <input type="hidden" name="id" value={id} />
    <label className="field-label form-grid-full">Title<input className="field-input" name="title" maxLength={200} required /></label>
    <label className="field-label">Type (optional)<input className="field-input" name="category" maxLength={80} /></label>
    <label className="field-label form-grid-full">Description (optional)<textarea className="field-input field-textarea" name="description" rows={2} maxLength={1000} /></label>
    <label className="field-label form-grid-full">PNG or SVG file (max 10 MB)<input className="field-input" name="file" type="file" accept="image/png,image/svg+xml,.png,.svg" required /></label>
    {error && <p role="alert" className="alert-error form-grid-full">{error}</p>}
    <button className="btn-primary" disabled={pending}>{pending ? 'Uploading…' : 'Upload file'}</button>
  </form>;
}

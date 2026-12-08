'use client';

import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { FormButton } from '@/app/form-button';
import { cleanUrl } from '@/lib/validate';
import { reorderResource } from './actions';

type Resource = {
  id: number;
  title: string;
  category: string | null;
  description: string | null;
  url: string | null;
  blob_path: string | null;
};

export function ResourceTable({ resources, removeAction }: {
  resources: Resource[];
  removeAction: (form: FormData) => void;
}) {
  const [items, setItems] = useState(resources);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');

  async function move(id: number, direction: 'up' | 'down') {
    if (saving) return;
    const previous = items;
    const index = items.findIndex((item) => Number(item.id) === id);
    const nextIndex = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || nextIndex < 0 || nextIndex >= items.length) return;

    const optimistic = [...items];
    [optimistic[index], optimistic[nextIndex]] = [optimistic[nextIndex], optimistic[index]];
    setItems(optimistic);
    setSaving(true);
    setMessage('');
    setStatus('Saving resource order.');
    try {
      await reorderResource(id, direction);
      setStatus('Resource order saved.');
    } catch {
      setItems(previous);
      const failure = 'Could not save the new order. The previous order has been restored.';
      setMessage(failure);
      setStatus(failure);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="table-panel" role="region" aria-label="Resources management" tabIndex={0} aria-busy={saving}>
      {message && <p role="alert" className="alert-error m-3">{message}</p>}
      {saving && <p className="muted px-4 pt-3 text-xs">Saving order…</p>}
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Material</th>
            <th scope="col">Type</th>
            <th scope="col">Description</th>
            <th scope="col">Link</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((resource, index) => {
            const url = cleanUrl(resource.url);
            return <tr key={resource.id}>
              <td data-label="#" className="muted tabular-nums">{index + 1}</td>
              <td data-label="Material" className="font-medium wrap-anywhere">{resource.title}</td>
              <td data-label="Type" className="muted">{resource.category || '—'}</td>
              <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
              <td data-label="Link">
                {resource.blob_path ? <Link className="text-link" href={`/resources/${resource.id}`}>Preview file</Link> : url ? <a className="text-link inline-flex items-center gap-1.5" href={url} target="_blank" rel="noopener noreferrer">Open <ExternalLink size={13} aria-hidden="true" /></a> : '—'}
              </td>
              <td data-label="Actions">
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-secondary" disabled={saving || index === 0} aria-label={`Move ${resource.title} up`} onClick={() => move(Number(resource.id), 'up')}>↑</button>
                  <button type="button" className="btn-secondary" disabled={saving || index === items.length - 1} aria-label={`Move ${resource.title} down`} onClick={() => move(Number(resource.id), 'down')}>↓</button>
                  <Link className="btn-secondary" href={`/admin/materials?edit=${resource.id}#edit-material`} aria-label={`Edit ${resource.title}`}>Edit</Link>
                  <form action={removeAction}>
                    <input type="hidden" name="id" value={resource.id} />
                    <FormButton className="btn-danger" pendingLabel="Deleting…" confirmation={`Are you sure you want to delete “${resource.title}”?`}>Delete</FormButton>
                  </form>
                </div>
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      {items.length === 0 && <p className="muted px-4 py-6">No resources yet. Add the first resource above.</p>}
    </div>
    <p className="sr-only" role="status" aria-live="polite">{status}</p>
  </>;
}

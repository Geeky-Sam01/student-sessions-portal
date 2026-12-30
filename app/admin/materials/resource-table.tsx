'use client';

import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FormButton } from '@/app/form-button';
import { ResourceDate, ResourceDateSort, sortByResourceDate, type ResourceDateOrder } from '@/app/resources/resource-date';
import { cleanUrl } from '@/lib/validate';
import { reorderResource } from './actions';

type Resource = {
  id: number;
  title: string;
  category: string | null;
  description: string | null;
  url: string | null;
  blob_path: string | null;
  created_at: number | string | null;
};
const pageSizes = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function ResourceTable({ resources, removeAction }: {
  resources: Resource[];
  removeAction: (form: FormData) => void;
}) {
  const router = useRouter();
  const [items, setItems] = useState(resources);
  const itemsRef = useRef(resources);
  const savedItemsRef = useRef(resources);
  const queueRef = useRef<{ id: number; direction: 'up' | 'down'; result: Resource[] }[]>([]);
  const processingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [dateOrder, setDateOrder] = useState<ResourceDateOrder>('none');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (processingRef.current) return;
    itemsRef.current = resources;
    savedItemsRef.current = resources;
    setItems(resources);
  }, [resources]);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matching = query ? items.filter((resource) => [resource.title, resource.category, resource.description, resource.url]
      .some((value) => String(value ?? '').toLocaleLowerCase().includes(query))) : items;
    return sortByResourceDate(matching, dateOrder);
  }, [items, search, dateOrder]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const dateSorted = dateOrder !== 'none';
  const reorderDisabled = Boolean(search.trim()) || dateSorted;

  function changeDateOrder(order: ResourceDateOrder) {
    setDateOrder(order);
    setPage(1);
  }

  async function saveQueuedMoves() {
    try {
      while (queueRef.current.length) {
        const move = queueRef.current[0];
        await reorderResource(move.id, move.direction);
        savedItemsRef.current = move.result;
        queueRef.current.shift();
      }
      setStatus('Resource order saved.');
    } catch {
      queueRef.current = [];
      itemsRef.current = savedItemsRef.current;
      setItems(savedItemsRef.current);
      const failure = 'Could not save all moves. Refreshing the saved resource order.';
      setMessage(failure);
      setStatus(failure);
      router.refresh();
    } finally {
      processingRef.current = false;
      setSaving(false);
    }
  }

  function move(id: number, direction: 'up' | 'down') {
    const current = itemsRef.current;
    const index = current.findIndex((item) => Number(item.id) === id);
    const nextIndex = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return;

    const optimistic = [...current];
    [optimistic[index], optimistic[nextIndex]] = [optimistic[nextIndex], optimistic[index]];
    itemsRef.current = optimistic;
    setItems(optimistic);
    queueRef.current.push({ id, direction, result: optimistic });
    setMessage('');
    setStatus('Saving resource order.');
    if (!processingRef.current) {
      processingRef.current = true;
      setSaving(true);
      startTransition(async () => { await saveQueuedMoves(); });
    }
  }

  return <>
    <div className="resource-table-controls admin-resource-controls">
      <label className="field-label resource-search-label">Search resources
        <input className="field-input" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Title, type, description…" />
      </label>
      <label className="field-label resource-page-size">Rows per page
        <select className="field-input" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
          {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <ResourceDateSort mobile order={dateOrder} onChange={changeDateOrder} />
      {saving && <span className="muted text-xs">Saving order…</span>}
    </div>
    <div className="table-panel" role="region" aria-label="Resources management" tabIndex={0}>
      {message && <p role="alert" className="alert-error m-3">{message}</p>}
      {dateSorted && <p className="muted px-4 pt-3 text-xs">Restore the default order to move resources.</p>}
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Material</th>
            <th scope="col">Type</th>
            <th scope="col">Description</th>
            <th scope="col">Link</th>
            <th scope="col" aria-sort={dateSorted ? dateOrder : undefined}>
              <ResourceDateSort order={dateOrder} onChange={changeDateOrder} />
            </th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((resource, index) => {
            const url = cleanUrl(resource.url);
            const itemIndex = items.findIndex((item) => Number(item.id) === Number(resource.id));
            return <tr key={resource.id}>
              <td data-label="#" className="muted tabular-nums">{start + index + 1}</td>
              <td data-label="Material" className="font-medium wrap-anywhere">{resource.title}</td>
              <td data-label="Type" className="muted">{resource.category || '—'}</td>
              <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
              <td data-label="Link">
                {resource.blob_path ? <Link className="text-link" href={`/resources/${resource.id}`}>Preview file</Link> : url ? <a className="text-link inline-flex items-center gap-1.5" href={url} target="_blank" rel="noopener noreferrer">Open <ExternalLink size={13} aria-hidden="true" /></a> : '—'}
              </td>
              <td data-label="Date added" className="muted whitespace-nowrap"><ResourceDate timestamp={resource.created_at} /></td>
              <td data-label="Actions">
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-secondary" disabled={reorderDisabled || itemIndex === 0 || (index === 0 && currentPage > 1)} aria-label={`Move ${resource.title} up`} onClick={() => move(Number(resource.id), 'up')}>↑</button>
                  <button type="button" className="btn-secondary" disabled={reorderDisabled || itemIndex === items.length - 1 || (index === visible.length - 1 && currentPage < pageCount)} aria-label={`Move ${resource.title} down`} onClick={() => move(Number(resource.id), 'down')}>↓</button>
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
      {filtered.length === 0 && <p className="muted px-4 py-6">{items.length ? 'No resources match your search.' : 'No resources yet. Add the first resource above.'}</p>}
    </div>
    <div className="resource-pagination admin-resource-pagination" aria-label="Resource table pagination">
      <span className="muted" aria-live="polite">{filtered.length ? `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length}` : 'Showing 0 resources'}</span>
      <div className="flex items-center gap-2"><button className="btn-secondary" type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span className="muted">Page {currentPage} of {pageCount}</span><button className="btn-secondary" type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>
    </div>
    <p className="sr-only" role="status" aria-live="polite">{status}</p>
  </>;
}


'use client';

import { ExternalLink, Eye } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cleanUrl } from '@/lib/validate';

type Resource = { id: number; title: string; category: string | null; description: string | null; url: string | null; blob_path: string | null };
const pageSizes = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function ResourceTable({ resources }: { resources: Resource[] }) {
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query ? resources.filter((resource) => [resource.title, resource.category, resource.description, resource.url]
      .some((value) => String(value ?? '').toLocaleLowerCase().includes(query))) : resources;
  }, [resources, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);

  return <>
    <div className="resource-table-controls">
      <label className="field-label resource-search-label">Search resources
        <input className="field-input" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Title, type, description…" />
      </label>
      <label className="field-label resource-page-size">Rows per page
        <select className="field-input" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
          {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
    </div>
    <div className="table-panel" role="region" aria-label="Shared resources" tabIndex={0}>
      <table className="data-table">
        <thead><tr><th scope="col">#</th><th scope="col">Resource</th><th scope="col">Type</th><th scope="col">Description</th><th scope="col">Link</th></tr></thead>
        <tbody>{visible.map((resource, index) => {
          const url = cleanUrl(resource.url);
          return <tr key={resource.id}>
            <td data-label="#" className="muted tabular-nums">{start + index + 1}</td>
            <td data-label="Resource" className="font-medium wrap-anywhere">{resource.title}</td>
            <td data-label="Type" className="muted">{resource.category || '—'}</td>
            <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
            <td data-label="Link">{resource.blob_path ? <a className="text-link inline-flex items-center gap-1.5" href={`/resources/${resource.id}`}><Eye size={13} aria-hidden="true" /> Preview</a> : url ? <a className="text-link inline-flex items-center gap-1.5" href={url} target="_blank" rel="noopener noreferrer">Open resource <ExternalLink size={13} aria-hidden="true" /></a> : <span className="session-status session-status-missing">Unavailable</span>}</td>
          </tr>;
        })}</tbody>
      </table>
      {filtered.length === 0 && <p className="muted px-4 py-6">{resources.length ? 'No resources match your search.' : 'No resources have been added yet.'}</p>}
    </div>
    <div className="resource-pagination" aria-label="Resource table pagination">
      <span className="muted" aria-live="polite">{filtered.length ? `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length}` : 'Showing 0 resources'}</span>
      <div className="flex items-center gap-2"><button className="btn-secondary" type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span className="muted">Page {currentPage} of {pageCount}</span><button className="btn-secondary" type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>
    </div>
  </>;
}

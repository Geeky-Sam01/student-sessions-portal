'use client';

import { ExternalLink, Eye } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cleanUrl } from '@/lib/validate';
import { ResourceDate, ResourceDateSort, sortByResourceDate, type ResourceDateOrder } from './resource-date';

type Resource = { id: number; title: string; category: string | null; description: string | null; url: string | null; blob_path: string | null; created_at: number | string | null };
const pageSizes = [10, 20, 'all'] as const;

export function ResourceTable({ resources }: { resources: Resource[] }) {
  const [search, setSearch] = useState('');
  const [dateOrder, setDateOrder] = useState<ResourceDateOrder>('none');
  const [pageSize, setPageSize] = useState<number | 'all'>(10);
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matching = query ? resources.filter((resource) => [resource.title, resource.category, resource.description, resource.url]
      .some((value) => String(value ?? '').toLocaleLowerCase().includes(query))) : resources;
    return sortByResourceDate(matching, dateOrder);
  }, [resources, search, dateOrder]);
  const effectivePageSize = pageSize === 'all' ? Math.max(filtered.length, 1) : pageSize;
  const pageCount = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * effectivePageSize;
  const visible = filtered.slice(start, start + effectivePageSize);

  function changeDateOrder(order: ResourceDateOrder) {
    setDateOrder(order);
    setPage(1);
  }

  function resourceAction(resource: Resource, mobile = false) {
    const url = cleanUrl(resource.url);
    const className = mobile ? 'resource-card-action' : 'text-link inline-flex items-center gap-1.5';
    if (resource.blob_path) return <a className={className} href={`/resources/${resource.id}`}><Eye size={15} aria-hidden="true" /> Preview</a>;
    if (url) return <a className={className} href={url} target="_blank" rel="noopener noreferrer">Open <ExternalLink size={15} aria-hidden="true" /></a>;
    return <span className="session-status session-status-missing">Unavailable</span>;
  }

  return <>
    <header className="resource-table-controls">
      <h1 className="page-title">Resources</h1>
      <div className="resource-search-group">
      <label className="resource-search-label">
        <input data-tour="resources-content" className="field-input" type="search" aria-label="Search resources" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search resources…" />
      </label>
      <ResourceDateSort mobile order={dateOrder} onChange={changeDateOrder} />
      </div>
    </header>
    <div className="table-panel resource-table-scroll" role="region" aria-label="Shared resources" tabIndex={0}>
      <table className="data-table">
        <thead><tr>
          <th scope="col">#</th><th scope="col">Resource</th><th scope="col">Type</th><th scope="col">Description</th><th scope="col">Link</th>
          <th scope="col" aria-sort={dateOrder === 'none' ? undefined : dateOrder}><ResourceDateSort order={dateOrder} onChange={changeDateOrder} /></th>
        </tr></thead>
        <tbody>{visible.map((resource, index) => {
          return <tr key={resource.id}>
            <td data-label="#" className="muted tabular-nums">{start + index + 1}</td>
            <td data-label="Resource" className="resource-title-cell font-medium wrap-anywhere">{resource.title}</td>
            <td data-label="Type" className="muted">{resource.category || '—'}</td>
            <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
            <td data-label="Link">{resourceAction(resource)}</td>
            <td data-label="Date added" className="muted whitespace-nowrap"><ResourceDate timestamp={resource.created_at} /></td>
          </tr>;
        })}</tbody>
      </table>
      {filtered.length === 0 && <p className="muted px-4 py-6">{resources.length ? 'No resources match your search.' : 'No resources have been added yet.'}</p>}
    </div>
    <section className="resource-mobile-cards" aria-label="Shared resource cards">
      {visible.map((resource, index) => {
        const prefix = resource.title.match(/^\s*(?:S[- ]?|Session\s+)(\d+)\s*[:.\-–]?\s*/i);
        const title = prefix ? resource.title.slice(prefix[0].length) : resource.title;
        return <article className="resource-mobile-card" key={resource.id}>
          <h2>{prefix ? prefix[1] : start + index + 1}. {title}</h2>
          {resource.description && <p>{resource.description}</p>}
          {resourceAction(resource, true)}
        </article>;
      })}
      {filtered.length === 0 && <p className="muted">{resources.length ? 'No resources match your search.' : 'No resources have been added yet.'}</p>}
    </section>
    {filtered.length > pageSizes[0] && <div className="resource-pagination" aria-label="Resource table pagination">
      <label className="field-label resource-page-size">Rows per page
        <select className="field-input" value={pageSize} onChange={(event) => { const value = event.target.value; setPageSize(value === 'all' ? 'all' : Number(value)); setPage(1); }}>
          {pageSizes.map((size) => <option key={size} value={size}>{size === 'all' ? 'All' : size}</option>)}
        </select>
      </label>
      <span className="muted" aria-live="polite">{filtered.length ? `Showing ${start + 1}–${Math.min(start + effectivePageSize, filtered.length)} of ${filtered.length}` : 'Showing 0 resources'}</span>
      {pageCount > 1 && <div className="flex items-center gap-2"><button className="btn-secondary" type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span className="muted">Page {currentPage} of {pageCount}</span><button className="btn-secondary" type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>}
    </div>}
  </>;
}

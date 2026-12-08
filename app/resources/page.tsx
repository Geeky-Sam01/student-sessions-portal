import { ExternalLink, Eye } from 'lucide-react';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { cleanUrl } from '@/lib/validate';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../student-access-status';

export const dynamic = 'force-dynamic';

export default async function ResourcesPage() {
  const user = await need();
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} />;
  const resources = await sql`select id,title,category,description,url,blob_path,sort_order from resources order by sort_order,id`;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Resources</h1>
          <p className="page-subtitle">Helpful links, articles, and materials shared for everyone.</p>
        </div>
      </header>

      <div className="table-panel" role="region" aria-label="Shared resources" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Resource</th>
              <th scope="col">Type</th>
              <th scope="col">Description</th>
              <th scope="col">Link</th>
            </tr>
          </thead>
          <tbody>
            {resources.map((resource) => {
              const url = cleanUrl(resource.url);
              return (
                <tr key={resource.id}>
                  <td data-label="#" className="muted tabular-nums">{resources.indexOf(resource) + 1}</td>
                  <td data-label="Resource" className="font-medium wrap-anywhere">{resource.title}</td>
                  <td data-label="Type" className="muted">{resource.category || '—'}</td>
                  <td data-label="Description" className="muted min-w-40">{resource.description || '—'}</td>
                  <td data-label="Link">
                      {resource.blob_path ? <a className="text-link inline-flex items-center gap-1.5" href={`/resources/${resource.id}`}><Eye size={13} aria-hidden="true" /> Preview</a> : url ? (
                      <a className="text-link inline-flex items-center gap-1.5" href={url} target="_blank" rel="noopener noreferrer">
                        Open resource <ExternalLink size={13} aria-hidden="true" />
                      </a>
                    ) : <span className="session-status session-status-missing">Unavailable</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {resources.length === 0 && (
          <p className="muted px-4 py-6">No resources have been added yet.</p>
        )}
      </div>
    </div>
  );
}

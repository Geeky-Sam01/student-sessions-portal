import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../student-access-status';
import { ResourceTable } from './resource-table';

export const dynamic = 'force-dynamic';

export default async function ResourcesPage() {
  const user = await need();
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} />;
  const resources: any[] = await sql`select id,title,category,description,url,blob_path,sort_order from resources order by sort_order,id`;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Resources</h1>
          <p className="page-subtitle">Helpful links, articles, and materials shared for everyone.</p>
        </div>
      </header>

      <ResourceTable resources={resources} />
    </div>
  );
}

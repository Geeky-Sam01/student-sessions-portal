import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '../student-access-status';
import { ResourceTable } from './resource-table';

export const dynamic = 'force-dynamic';

export default async function ResourcesPage() {
  const user = await need();
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return <div data-tour="resources-content"><AccessRestrictedPage accessUntil={user.access_until} username={user.username} /></div>;
  const resources: any[] = await sql`select id,title,category,description,url,blob_path,sort_order,created_at from resources order by sort_order,id`;

  return (
    <div className="resource-page">
      <ResourceTable resources={resources} />
    </div>
  );
}

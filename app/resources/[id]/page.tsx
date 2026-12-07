import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ImagePreview } from '@/app/resources/image-preview';
import { need } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';
import { AccessRestrictedPage } from '@/app/student-access-status';

export const dynamic = 'force-dynamic';
export default async function ResourcePreview({ params }: { params: Promise<{ id: string }> }) {
  const user = await need();
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return <AccessRestrictedPage accessUntil={user.access_until} username={user.username} />;
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const item = (await sql`select id,title,blob_path from resources where id=${id}`)[0];
  if (!item?.blob_path) notFound();
  return <div><header className="page-header"><div><h1 className="page-title">{item.title}</h1><p className="page-subtitle">In-app image preview</p></div><Link className="btn-secondary" href="/resources">Back to resources</Link></header><ImagePreview id={id} title={item.title} /></div>;
}

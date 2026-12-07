import { me } from '@/lib/auth';
import { ResourcesTableSkeleton } from '../loading-skeletons';

export default async function Loading() {
  const user = await me();
  return user?.role === 'student' ? <ResourcesTableSkeleton /> : null;
}

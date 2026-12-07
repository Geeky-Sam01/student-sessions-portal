import { me } from '@/lib/auth';
import { SessionCardsSkeleton } from '../../loading-skeletons';

export default async function Loading() {
  const user = await me();
  return user?.role === 'student' ? <SessionCardsSkeleton /> : null;
}

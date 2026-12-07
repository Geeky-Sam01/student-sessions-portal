import { me } from '@/lib/auth';
import { TrackChooserSkeleton } from '../loading-skeletons';

export default async function Loading() {
  const user = await me();
  return user?.role === 'student' ? <TrackChooserSkeleton /> : null;
}

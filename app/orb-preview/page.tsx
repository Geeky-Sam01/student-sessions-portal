import { notFound } from 'next/navigation';
import { OrbPreview } from './preview';

export default function OrbPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <OrbPreview />;
}

import type { MetadataRoute } from 'next';
import logoVersion from '@/lib/brand-logo-version.json';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: "Sam's Classroom",
    short_name: 'Classroom',
    description: 'Your sessions and shared learning materials.',
    start_url: '/sessions',
    scope: '/',
    related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest', id: '/' }],
    protocol_handlers: [{ protocol: 'web+samclassroom', url: '/sessions?appLaunch=%s' }],
    display: 'standalone',
    background_color: '#111111',
    theme_color: '#111111',
    icons: [
      { src: `/app-icon-192.png?v=${logoVersion.version}`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/app-icon-512.png?v=${logoVersion.version}`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `/app-maskable-512.png?v=${logoVersion.version}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

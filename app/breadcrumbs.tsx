'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';

type Role = 'admin' | 'student';

export function Breadcrumbs({ role }: { role: Role }) {
  const pathname = usePathname();
  const crumbs = pathname === '/sessions/basic'
    ? [{ label: 'Tracks', href: '/sessions' }, { label: 'Core track' }]
    : pathname === '/sessions/advance'
      ? [{ label: 'Tracks', href: '/sessions' }, { label: 'Advance track' }]
    : pathname === '/admin/sessions'
      ? [{ label: 'Manage sessions' }]
      : pathname === '/admin/students'
        ? [{ label: 'Students' }]
        : pathname === '/admin/materials'
          ? [{ label: 'Manage materials' }]
        : pathname === '/admin/notifications' ? [{ label: 'Notifications' }]
        : pathname === '/admin/interview-questions'
          ? [{ label: 'Interview questions' }]
        : pathname === '/sessions'
          ? [{ label: role === 'admin' ? 'Sessions' : 'Tracks' }]
          : pathname === '/resources'
            ? [{ label: 'Resources' }]
            : pathname === '/profile' ? [{ label: 'Learning profile' }]
            : pathname === '/help' ? [{ label: 'Help' }]
            : pathname === '/interview'
              ? [{ label: 'AI Interview' }]
            : pathname === '/progress'
              ? [{ label: 'Progress' }]
            : pathname.startsWith('/resources/')
              ? [{ label: 'Resources', href: '/resources' }, { label: 'Preview' }]
          : [];

  if (!crumbs.length) return null;

  return (
    <>
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link className="breadcrumb-home" href="/sessions">Home</Link>
      {crumbs.map((crumb, index) => (
        <span className="breadcrumb-step" key={crumb.label}>
          <ChevronRight size={13} aria-hidden="true" />
          {crumb.href && index !== crumbs.length - 1
            ? <Link className="breadcrumb-link" href={crumb.href}>{crumb.label}</Link>
            : <span className="breadcrumb-current" aria-current="page">{crumb.label}</span>}
        </span>
      ))}
    </nav>
    </>
  );
}

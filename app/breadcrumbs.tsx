'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';

type Role = 'admin' | 'student';

export function Breadcrumbs({ role, name }: { role: Role; name: string }) {
  const pathname = usePathname();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = name.trim().split(/\s+/)[0] || name;
  const crumbs = pathname === '/sessions/basic'
    ? [{ label: 'Tracks', href: '/sessions' }, { label: 'Basic track' }]
    : pathname === '/admin/sessions'
      ? [{ label: 'Manage sessions' }]
      : pathname === '/admin/students'
        ? [{ label: 'Students' }]
        : pathname === '/admin/materials'
          ? [{ label: 'Manage materials' }]
        : pathname === '/sessions'
          ? [{ label: role === 'admin' ? 'Sessions' : 'Tracks' }]
          : pathname === '/resources'
            ? [{ label: 'Resources' }]
            : pathname.startsWith('/resources/')
              ? [{ label: 'Resources', href: '/resources' }, { label: 'Preview' }]
          : [];

  if (!crumbs.length) return null;

  return (
    <>
    {(pathname === '/sessions/basic' || pathname === '/resources') && <p className="page-greeting">{greeting}, {firstName}</p>}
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

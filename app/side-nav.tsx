'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Link2, Settings, Users, Wrench } from 'lucide-react';
import { studentAccessIsActive } from '@/lib/student-access';

export function SideNav({ role, accessUntil }: { role: 'admin' | 'student'; accessUntil?: unknown }) {
  const pathname = usePathname();
  const studentHasAccess = role === 'admin' || studentAccessIsActive(accessUntil);

  const links = [
    { href: '/sessions', label: role === 'admin' ? 'Sessions' : 'Tracks', icon: BookOpen, admin: false },
    { href: '/resources', label: 'Resources', icon: Link2, admin: false },
    { href: '/admin/sessions', label: 'Manage sessions', icon: Settings, admin: true },
    { href: '/admin/materials', label: 'Manage materials', icon: Wrench, admin: true },
    { href: '/admin/students', label: 'Students', icon: Users, admin: true },
  ].filter((l) => (role === 'admin' || !l.admin) && (studentHasAccess || l.href !== '/resources'));

  return (
    <nav id="portal-navigation" className="portal-nav" aria-label="Main navigation">
        {links.map((link) => {
          const active = pathname === link.href || pathname.startsWith(link.href + '/');
          return (
            <Link
              key={link.href}
              href={link.href}
              className="nav-link"
              aria-label={link.label}
              title={link.label}
              aria-current={active ? 'page' : undefined}
            >
              <link.icon className="nav-icon" aria-hidden="true" strokeWidth={1.8} />
              <span>{link.label}</span>
            </Link>
          );
        })}
    </nav>
  );
}

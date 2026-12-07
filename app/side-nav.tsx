'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Settings, Users } from 'lucide-react';

export function SideNav({ role }: { role: 'admin' | 'student' }) {
  const pathname = usePathname();

  const links = [
    { href: '/sessions', label: role === 'admin' ? 'Sessions' : 'Tracks', icon: BookOpen, admin: false },
    { href: '/admin/sessions', label: 'Manage sessions', icon: Settings, admin: true },
    { href: '/admin/students', label: 'Students', icon: Users, admin: true },
  ].filter((l) => role === 'admin' || !l.admin);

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

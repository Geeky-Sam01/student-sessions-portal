'use client';

import Link from 'next/link';
import { BookOpen, ChartNoAxesColumnIncreasing, Link2, Mic } from 'lucide-react';
import { studentAccessIsActive } from '@/lib/student-access';
import { usePathname } from 'next/navigation';
import { LogoutButton } from './logout-button';
import type { CSSProperties } from 'react';

export function MobileStudentNav({ accessUntil, logoutAction }: { accessUntil?: unknown; logoutAction: () => void }) {
  const pathname = usePathname();
  const hasAccess = studentAccessIsActive(accessUntil);
  const links = [
    { href: '/sessions', label: 'Tracks', icon: BookOpen },
    ...(hasAccess ? [{ href: '/resources', label: 'Resources', icon: Link2 }] : []),
    { href: '/interview', label: 'AI Interview', icon: Mic },
    { href: '/progress', label: 'Progress', icon: ChartNoAxesColumnIncreasing },
  ];

  const activeIndex = links.findIndex(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  const indicatorStyle = { '--nav-count': links.length + 1, '--nav-index': Math.max(0, activeIndex) } as CSSProperties;

  return <nav className="mobile-student-nav" aria-label="Student shortcuts" style={indicatorStyle}>
    <span className="mobile-nav-indicator" aria-hidden="true" data-hidden={activeIndex < 0} />
    {links.map(({ href, label, icon: Icon }) => {
      const active = pathname === href || pathname.startsWith(`${href}/`);
      return <Link key={href} href={href} className="mobile-student-nav-link" aria-current={active ? 'page' : undefined}>
        <span className={href === '/interview' ? 'nav-icon-wrap interview-indicator' : 'nav-icon-wrap'}><Icon size={18} strokeWidth={1.8} aria-hidden="true" /></span>
        <span>{label}</span>
      </Link>;
    })}
    <div className="mobile-student-nav-logout"><LogoutButton action={logoutAction} /></div>
  </nav>;
}

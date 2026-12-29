'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, ChartNoAxesColumnIncreasing, Link2, ListChecks, Mic, Settings, Users, Wrench, Layers3, Bell, CircleHelp, UserRound } from 'lucide-react';
import { studentAccessIsActive } from '@/lib/student-access';

export function SideNav({ role, accessUntil }: { role: 'admin' | 'student'; accessUntil?: unknown }) {
  const pathname = usePathname();
  const studentHasAccess = role === 'admin' || studentAccessIsActive(accessUntil);

  const links = [
    { href: '/sessions', label: role === 'admin' ? 'Sessions' : 'Tracks', icon: BookOpen },
    { href: '/resources', label: 'Resources', icon: Link2 },
    ...(role === 'student' ? [
      { href: '/interview', label: 'AI Interview', icon: Mic },
      { href: '/progress', label: 'Progress', icon: ChartNoAxesColumnIncreasing },
    ] : []),
  ].filter((l) => studentHasAccess || l.href !== '/resources');

  return (
    <nav id="portal-navigation" className={`portal-nav${role === 'student' ? ' student-primary-nav' : ''}`} aria-label="Main navigation">
        {role === 'admin' && <div className="nav-heading">View</div>}
        {links.map((link) => {
          const active = pathname === link.href || pathname.startsWith(link.href + '/');
          return (
            <Link
              key={link.href}
              href={link.href}
              className="nav-link"
              data-tour={role === 'student' ? ({ '/sessions': 'tracks', '/resources': 'resources', '/interview': 'interview', '/progress': 'progress' } as Record<string, string>)[link.href] : undefined}
              aria-label={link.label}
              aria-current={active ? 'page' : undefined}
            >
              <span className={link.href === '/interview' ? 'nav-icon-wrap interview-indicator' : 'nav-icon-wrap'}><link.icon className="nav-icon" aria-hidden="true" strokeWidth={1.8} /></span>
              <span>{link.label}</span>
            </Link>
          );
        })}
        {role === 'student' && <>
          <Link href="/profile" className="nav-link" data-tour="profile" aria-current={pathname === '/profile' ? 'page' : undefined}>
            <UserRound className="nav-icon" aria-hidden="true" strokeWidth={1.8} /><span>Learning profile</span>
          </Link>
          <Link href="/help" className="nav-link" aria-current={pathname === '/help' ? 'page' : undefined}>
            <CircleHelp className="nav-icon" aria-hidden="true" strokeWidth={1.8} /><span>Help</span>
          </Link>
        </>}
        {role === 'admin' && <>
          <div className="nav-heading nav-heading-spaced">Admin</div>
          {[
            { href: '/admin/sessions', label: 'Manage sessions', icon: Settings },
            { href: '/admin/materials', label: 'Manage Resources', icon: Wrench },
            { href: '/admin/tracks', label: 'Tracks', icon: Layers3 },
            { href: '/admin/students', label: 'Students', icon: Users },
            { href: '/admin/notifications', label: 'Notifications', icon: Bell },
            { href: '/admin/interview-questions', label: 'Interview questions', icon: ListChecks },
          ].map((link) => {
            const active = pathname === link.href || pathname.startsWith(link.href + '/');
            return <Link key={link.href} href={link.href} className="nav-link" aria-label={link.label} aria-current={active ? 'page' : undefined}>
              <link.icon className="nav-icon" aria-hidden="true" strokeWidth={1.8} /><span>{link.label}</span>
            </Link>;
          })}
        </>}
    </nav>
  );
}

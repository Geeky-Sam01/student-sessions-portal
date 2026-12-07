import './globals.css';
import './ui-enhancements.css';
import Link from 'next/link';
import Image from 'next/image';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { GeistSans } from 'geist/font/sans';
import { LogOut } from 'lucide-react';
import { me } from '@/lib/auth';
import { SideNav } from './side-nav';
import { SidebarToggle } from './sidebar-toggle';
import { Breadcrumbs } from './breadcrumbs';
import { NavigationProgress } from './navigation-progress';
import { StudentAccessStatus } from './student-access-status';

export const metadata = {
  title: "Sam's Classroom",
  description: "Sam's Classroom: your sessions and shared learning materials.",
  icons: {
    icon: [{ url: '/logo-mark.svg', type: 'image/svg+xml' }],
    shortcut: ['/logo-mark.svg'],
  },
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'S';
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await me();
  return (
    <html lang="en" className={GeistSans.variable}>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>

        {user ? (
          <div className="app-shell">
            {user.role === 'student' && <NavigationProgress />}
            <aside className="portal-sidebar">
              <div className="sidebar-brand-row">
                <Link href="/sessions" className="brand-lockup" aria-label="Sam's Classroom home">
                  <Image className="brand-mark" src="/logo-mark.svg" alt="" width={34} height={34} priority />
                  <span className="brand-copy">
                    <span className="brand-name">Sam's Classroom</span>
                    <span className="brand-sub">Your learning space</span>
                  </span>
                </Link>
                <SidebarToggle />
              </div>

              <SideNav role={user.role} accessUntil={user.access_until} />

              <div className="account-row">
                <span className="avatar" aria-hidden="true">{initials(user.name)}</span>
                <div className="account-info">
                  <span className="account-name">{user.name}</span>
                  <span className="account-role">
                    {user.role === 'admin' ? 'Administrator' : 'Student account'}
                  </span>
                </div>
                <form
                  action={async () => {
                    'use server';
                    (await cookies()).delete('s');
                    redirect('/login');
                  }}
                >
                  <button className="logout-btn" title="Log out">
                    <LogOut size={15} aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </form>
              </div>
            </aside>

            <div className="portal-main">
              <main className="page-container" id="main-content">
                {user.role === 'student' && <StudentAccessStatus accessUntil={user.access_until} username={user.username} />}
                <Breadcrumbs role={user.role} />
                {children}
              </main>
            </div>
          </div>
        ) : (
          <main className="login-layout" id="main-content">{children}</main>
        )}
      </body>
    </html>
  );
}

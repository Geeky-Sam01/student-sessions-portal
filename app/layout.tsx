import './globals.css';
import { StudentNotification } from './notification';
import './ui-enhancements.css';
import './navigation.css';
import './mobile-portal.css';
import './student-account.css';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { GeistSans } from 'geist/font/sans';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';
import { securityAudit } from '@/lib/security-audit';
import { SideNav } from './side-nav';
import { SidebarToggle } from './sidebar-toggle';
import { Breadcrumbs } from './breadcrumbs';
import { NavigationProgress } from './navigation-progress';
import { StudentAccessStatus } from './student-access-status';
import { LogoutButton } from './logout-button';
import { BrandLogo } from './brand-logo';
import logoVersion from '@/lib/brand-logo-version.json';
import { UserRound } from 'lucide-react';
import { MobileStudentNav } from './mobile-student-nav';
import { MobileStudentAccount } from './mobile-student-account';
import { StudentOnboarding } from './student-onboarding';
import { StudentWelcomePrompts } from './student-welcome-prompts';
import { MobilePageSwipe } from './mobile-page-swipe';
import './install-app-prompt.css';
import './app-splash.css';

async function logoutAction() {
  'use server';
  const user = await me();
  if (user) {
    await sql`update users set token_version=token_version+1 where id=${user.id}`;
    securityAudit('sessions_revoked', { userId: Number(user.id) });
  }
  (await cookies()).delete('s');
  redirect('/login');
}

export const metadata = {
  title: "Sam's Classroom",
  description: "Sam's Classroom: your sessions and shared learning materials.",
  icons: {
    icon: [
      { url: `/logo-mark.svg?v=${logoVersion.version}`, type: 'image/svg+xml' },
      { url: `/favicon-32.png?v=${logoVersion.version}`, sizes: '32x32', type: 'image/png' },
      { url: `/favicon-16.png?v=${logoVersion.version}`, sizes: '16x16', type: 'image/png' },
    ],
    shortcut: [`/favicon-32.png?v=${logoVersion.version}`],
    apple: [{ url: `/apple-touch-icon.png?v=${logoVersion.version}`, sizes: '180x180', type: 'image/png' }],
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await me();
  const onboarding = user?.role === 'student'
    ? (await sql`select student_onboarding_pending from users where id=${user.id} and role='student'`)[0]
    : null;
  return (
    <html lang="en" className={GeistSans.variable}>
      <body>
        <div className="app-splash" aria-hidden="true">
          <div className="app-splash-content">
            <div className="app-splash-logo"><BrandLogo /></div>
            <span className="app-splash-name">Sam's Classroom</span>
            <span className="app-splash-tagline">Your learning space</span>
          </div>
        </div>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>

        {user ? (
          <div className={`app-shell app-shell-${user.role}`}>
            {user.role === 'student' && <NavigationProgress />}
            <aside className="portal-sidebar">
              <div className="sidebar-brand-row">
                <Link href="/sessions" className="brand-lockup" aria-label="Sam's Classroom home">
                  <BrandLogo className="brand-mark" />
                  <span className="brand-copy">
                    <span className="brand-name">Sam's Classroom</span>
                    <span className="brand-sub">Your learning space</span>
                  </span>
                </Link>
                <SidebarToggle />
              </div>

              <SideNav role={user.role} accessUntil={user.access_until} />

              {user.role === 'student' ? <div className="account-row">
                <MobileStudentAccount desktop name={user.name} logoutAction={logoutAction}>
                  <Link href="/profile">Learning profile</Link>
                  <Link href="/help">Help</Link>
                </MobileStudentAccount>
              </div> : <div className="account-row">
                <span className="avatar" aria-hidden="true"><UserRound size={17} strokeWidth={1.8} /></span>
                <div className="account-info">
                  <span className="account-name">{user.name}</span>
                  <span className="account-role">
                    {user.role === 'admin' ? 'Administrator' : 'Student account'}
                  </span>
                </div>
                <LogoutButton action={logoutAction} />
              </div>}
            </aside>

            <div className="portal-main">
              <main className="page-container" id="main-content">
                <div className="page-sticky-header">
                  <Link href="/sessions" className="mobile-header-brand brand-lockup" aria-label="Sam's Classroom home">
                    <BrandLogo className="brand-mark mobile-brand-mark" />
                    <span className="brand-copy"><span className="brand-name">Sam's Classroom</span></span>
                  </Link>
                  {user.role === 'student' && <MobileStudentAccount name={user.name} logoutAction={logoutAction}>
                    <StudentAccessStatus accessUntil={user.access_until} username={user.username} name={user.name} />
                    <Link href="/profile">Learning profile</Link>
                    <Link href="/help">Help</Link>
                  </MobileStudentAccount>}
                  <Breadcrumbs role={user.role} />
                  {user.role === 'student' && <StudentAccessStatus accessUntil={user.access_until} username={user.username} name={user.name} />}
                </div>
                {user.role === 'student' && <StudentNotification />}
                {children}
              </main>
            </div>
            {user.role === 'student' && <MobileStudentNav accessUntil={user.access_until} />}
            {user.role === 'student' && <MobilePageSwipe accessUntil={user.access_until} />}
            {user.role === 'student' && <StudentOnboarding key={String(user.id)} pending={Number(onboarding?.student_onboarding_pending) === 1} />}
            {user.role === 'student' && <StudentWelcomePrompts key={String(user.id)} studentId={String(user.id)} />}
          </div>
        ) : (
          <main className="login-layout" id="main-content">{children}</main>
        )}
      </body>
    </html>
  );
}

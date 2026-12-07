import './globals.css';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { GeistSans } from 'geist/font/sans';
import { me } from '@/lib/auth';
import { SideNav } from './side-nav';

export const metadata = {
  title: "Sam's Classroom",
  description: "Sam's Classroom: your sessions and shared learning materials.",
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
            <aside className="portal-sidebar">
              <Link href="/sessions" className="brand-lockup" aria-label="Sam's Classroom home">
                <span className="brand-mark" aria-hidden="true">S</span>
                <span>
                  <span className="brand-name">Sam's Classroom</span>
                  <span className="brand-sub">Your learning space</span>
                </span>
              </Link>

              <SideNav role={user.role} />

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
                  <button className="logout-btn">Log out</button>
                </form>
              </div>
            </aside>

            <div className="portal-main">
              <main className="page-container" id="main-content">{children}</main>
            </div>
          </div>
        ) : (
          <main className="login-layout" id="main-content">{children}</main>
        )}
      </body>
    </html>
  );
}

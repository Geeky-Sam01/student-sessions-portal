import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { authSecret } from './lib/env';

export async function proxy(r: NextRequest) {
  const token = r.cookies.get('s')?.value;

  // Public/auth-handled paths: the token route verifies the session itself and returns 401 JSON.
  if (
    r.nextUrl.pathname === '/landingpage' ||
    r.nextUrl.pathname === '/manifest.webmanifest' ||
    r.nextUrl.pathname === '/mentorship.html' ||
    ['/mentorship/syllabus.html', '/mentorship/style.css', '/mentorship/page.js', '/mentorship/gsap.min.js'].includes(r.nextUrl.pathname) ||
    r.nextUrl.pathname.startsWith('/login') ||
    r.nextUrl.pathname.startsWith('/invite') ||
    r.nextUrl.pathname === '/api/interview/token'
  ) return NextResponse.next();

  try {
    await jwtVerify(token || '', authSecret(), { algorithms: ['HS256'] });
    return NextResponse.next();
  } catch {
    return NextResponse.redirect(new URL('/login', r.url));
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)'],
};

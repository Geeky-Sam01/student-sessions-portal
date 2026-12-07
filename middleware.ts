import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { authSecret } from './lib/env';

export async function middleware(r: NextRequest) {
  const token = r.cookies.get('s')?.value;

  if (r.nextUrl.pathname.startsWith('/login') || r.nextUrl.pathname.startsWith('/invite')) return NextResponse.next();

  try {
    await jwtVerify(token || '', authSecret());
    return NextResponse.next();
  } catch {
    return NextResponse.redirect(new URL('/login', r.url));
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)'],
};

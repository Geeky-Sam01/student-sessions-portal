import { get } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';
import { studentAccessIsActive } from '@/lib/student-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await me();
  if (!user) return new NextResponse('Unauthorized', { status: 401 });
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return new NextResponse('Forbidden', { status: 403 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new NextResponse('Not found', { status: 404 });
  const row = (await sql`select blob_path,file_type from resources where id=${id}`)[0];
  if (!row?.blob_path || !['image/png', 'image/svg+xml'].includes(row.file_type)) return new NextResponse('Not found', { status: 404 });
  const blob = await get(row.blob_path, { access: 'private' });
  if (!blob || blob.statusCode !== 200) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(blob.stream, { headers: {
    'Content-Type': row.file_type === 'image/svg+xml' ? 'image/svg+xml' : 'image/png',
    'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store, max-age=0', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  } });
}

export async function HEAD(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await me();
  if (!user) return new NextResponse(null, { status: 401 });
  if (user.role === 'student' && !studentAccessIsActive(user.access_until)) return new NextResponse(null, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new NextResponse(null, { status: 404 });
  const row = (await sql`select blob_path,file_type from resources where id=${id}`)[0];
  if (!row?.blob_path || !['image/png', 'image/svg+xml'].includes(row.file_type)) return new NextResponse(null, { status: 404 });
  return new NextResponse(null, { status: 200, headers: {
    'Content-Type': row.file_type === 'image/svg+xml' ? 'image/svg+xml' : 'image/png',
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store, max-age=0',
  } });
}

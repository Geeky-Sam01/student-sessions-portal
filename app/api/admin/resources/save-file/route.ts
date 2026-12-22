import { del } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function POST(request: Request) {
  const user = await me();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const data = await request.json();
  const { title, category, description, id, pathname, type } = data;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || (category != null && (typeof category !== 'string' || category.length > 80)) || (description != null && (typeof description !== 'string' || description.length > 1000))) return NextResponse.json({ error: 'Invalid resource details.' }, { status: 400 });
  const resourceId = Number(id);
  if (id && (!Number.isInteger(resourceId) || resourceId < 1)) return NextResponse.json({ error: 'Invalid resource.' }, { status: 400 });
  const old = id ? (await sql`select blob_path from resources where id=${Number(id)}`)[0] : null;
  if (id && !old) return NextResponse.json({ error: 'Resource not found.' }, { status: 404 });
  // Editing metadata without choosing a replacement file should retain the existing upload.
  if (!pathname) {
    if (!old?.blob_path) return NextResponse.json({ error: 'Choose a PNG or SVG file.' }, { status: 400 });
    await sql`update resources set title=${title.trim()},category=${category || null},description=${description || null} where id=${resourceId}`;
    return NextResponse.json({ ok: true });
  }
  if (typeof pathname !== 'string' || !/^resources\/[\w-]+\.(png|svg)$/i.test(pathname) || !['image/png','image/svg+xml'].includes(type) || (type === 'image/png') !== pathname.toLowerCase().endsWith('.png')) return NextResponse.json({ error: 'Invalid resource details.' }, { status: 400 });
  if (id) await sql`update resources set title=${title.trim()},category=${category || null},description=${description || null},url=${''},blob_path=${pathname},file_type=${type} where id=${resourceId}`;
  else {
    const max = Number((await sql`select max(sort_order) as value from resources`)[0]?.value ?? 0);
    await sql`insert into resources(title,category,description,url,blob_path,file_type,sort_order,created_at) values (${title.trim()},${category || null},${description || null},${''},${pathname},${type},${max + 1},${Date.now()})`;
  }
  if (old?.blob_path) await del(old.blob_path);
  return NextResponse.json({ ok: true });
}

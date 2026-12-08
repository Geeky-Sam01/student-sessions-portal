import { del } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function POST(request: Request) {
  const user = await me();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const data = await request.json();
  const { title, category, description, id, pathname, type } = data;
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || typeof pathname !== 'string' || !/^resources\/[\w-]+\.(png|svg)$/i.test(pathname) || !['image/png','image/svg+xml'].includes(type) || (type === 'image/png') !== pathname.toLowerCase().endsWith('.png') || (category && category.length > 80) || (description && description.length > 1000)) return NextResponse.json({ error: 'Invalid resource details.' }, { status: 400 });
  const old = id ? (await sql`select blob_path from resources where id=${Number(id)}`)[0] : null;
  if (id && !old) return NextResponse.json({ error: 'Resource not found.' }, { status: 404 });
  if (id) await sql`update resources set title=${title.trim()},category=${category || null},description=${description || null},url=${''},blob_path=${pathname},file_type=${type} where id=${Number(id)}`;
  else {
    const max = Number((await sql`select max(sort_order) as value from resources`)[0]?.value ?? 0);
    await sql`insert into resources(title,category,description,url,blob_path,file_type,sort_order) values (${title.trim()},${category || null},${description || null},${''},${pathname},${type},${max + 1})`;
  }
  if (old?.blob_path) await del(old.blob_path);
  return NextResponse.json({ ok: true });
}

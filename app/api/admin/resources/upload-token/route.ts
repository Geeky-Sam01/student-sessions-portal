import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { me } from '@/lib/auth';

export async function POST(request: Request) {
  const user = await me();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json() as HandleUploadBody;
  try {
    const result = await handleUpload({ body, request, onBeforeGenerateToken: async (pathname) => {
      if (!/^resources\/[\w-]+\.(png|svg)$/i.test(pathname)) throw new Error('Invalid file path.');
      return { allowedContentTypes: ['image/png', 'image/svg+xml'], maximumSizeInBytes: 10 * 1024 * 1024, addRandomSuffix: false };
    } });
    return NextResponse.json(result);
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Upload authorization failed.' }, { status: 400 }); }
}

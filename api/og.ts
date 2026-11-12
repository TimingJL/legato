// GET /api/og?title=十三次阿們&composer=…  →  the PNG LINE uses as the preview.
import { ogImage } from '../server/ogImage.js';

const clip = (v: string | null) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

export async function GET(request: Request): Promise<Response> {
  try {
    const q = new URL(request.url).searchParams;
    const image = await ogImage(clip(q.get('title')) || 'Legato', clip(q.get('composer')));
    const headers = new Headers(image.headers);
    headers.set('Cache-Control', 'public, max-age=86400');
    return new Response(image.body, { status: image.status, headers });
  } catch (e) {
    console.error('og image failed', e);
    return new Response('preview image failed', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

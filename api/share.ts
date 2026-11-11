// Vercel Function: short share links.
//   POST /api/share  {"src": "<score>", "expiry": "1h" | "1d" | "1w"}
//                    →  {"id": "k7Qm2pXa9bC1ht3k0", "expiresAt": <ms>}
//   GET  /api/share?id=k7Qm2pXa9bC1ht3k0  →  the score (text/plain), or 410 once the link has closed
import { loadScore, saveScore, ShareError } from '../server/shareStore.js';
import { expiryOf } from '../src/legato/shareExpiry.js';

function cacheFor(id: string): string {
  const closes = expiryOf(id);
  if (closes === null) return 'public, max-age=31536000, immutable';
  return `private, max-age=${Math.max(0, Math.floor((closes - Date.now()) / 1000))}`;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const fail = (e: unknown) =>
  e instanceof ShareError ? json(e.status, { error: e.message }) : json(500, { error: '分享服務暫時無法使用，請稍後再試。' });

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json().catch(() => null)) as { src?: unknown; expiry?: unknown } | null;
    return json(200, await saveScore(body?.src, { allowLocal: false, expiry: body?.expiry }));
  } catch (e) {
    if (!(e instanceof ShareError)) console.error('share: save failed', e);
    return fail(e);
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const id = new URL(request.url).searchParams.get('id') ?? '';
    const src = await loadScore(id, { allowLocal: false });
    if (src === null) return json(404, { error: '找不到這份分享的譜，連結可能打錯了。' });
    return new Response(src, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        // An id always means the same contents; cache it no longer than the link stays open.
        'Cache-Control': cacheFor(id),
      },
    });
  } catch (e) {
    if (!(e instanceof ShareError)) console.error('share: load failed', e);
    return fail(e);
  }
}

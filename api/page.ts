// GET /api/page?id=…  →  the app, with this score's title and preview picture
// in the HTML. /s/:id rewrites here (vercel.json). LINE reads those tags;
// it does not run the script that boots the app.
import { loadScore, ShareError } from '../server/shareStore.js';
import { imageUrl, previewText, withPreview } from '../server/shareHtml.js';
import { scoreHeading } from '../src/legato/scoreHeading.js';

const shells = new Map<string, Promise<string>>();

function shell(origin: string): Promise<string> {
  const hit = shells.get(origin);
  if (hit) return hit;
  const pending = fetch(new URL('/', origin), { headers: { accept: 'text/html' } }).then(async (res) => {
    if (!res.ok) throw new Error(`app shell ${res.status}`);
    const html = await res.text();
    if (!html.includes('<title>')) throw new Error('app shell was not html');
    return html;
  });
  shells.set(origin, pending);
  pending.catch(() => shells.delete(origin));
  return pending;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') ?? '';
  let src = '';
  try {
    src = (await loadScore(id, { allowLocal: false })) ?? '';
  } catch (e) {
    if (!(e instanceof ShareError)) console.error('share page', e);
  }
  const heading = scoreHeading(src);
  const preview = previewText(heading);
  try {
    const html = withPreview(await shell(url.origin), {
      ...preview,
      image: imageUrl(url.origin, preview.title, heading.composer),
    });
    return new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  } catch (e) {
    console.error('share page shell', e);
    return new Response('這份分享連結暫時打不開。', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

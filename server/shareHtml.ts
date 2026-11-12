// The tags LINE reads when someone pastes a short link. LINE does not run the
// page, so these have to be in the HTML it receives.

const FALLBACK = '用 Legato 打開這份譜';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export function previewText(heading: { title: string; composer: string }): { title: string; description: string } {
  const title = heading.title.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Legato';
  const description = (heading.composer || FALLBACK).replace(/\s+/g, ' ').trim().slice(0, 80);
  return { title, description };
}

/** Absolute URL of the preview picture for this title. */
export function imageUrl(origin: string, title: string, composer: string): string {
  const u = new URL('/api/og', origin);
  u.searchParams.set('title', title);
  const by = composer.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (by) u.searchParams.set('composer', by);
  return u.toString();
}

/** The app's HTML, with this score's title and picture in the head. */
export function withPreview(html: string, meta: { title: string; description: string; image: string }): string {
  const tags = [
    `<title>${esc(meta.title)} – Legato</title>`,
    `<meta property="og:title" content="${esc(meta.title)}">`,
    `<meta property="og:description" content="${esc(meta.description)}">`,
    `<meta property="og:image" content="${esc(meta.image)}">`,
  ].join('');
  if (/<title>[^<]*<\/title>/.test(html)) return html.replace(/<title>[^<]*<\/title>/, tags);
  return html.replace('</head>', `${tags}</head>`);
}

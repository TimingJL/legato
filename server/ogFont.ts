// A small Traditional Chinese font for just the characters on the card.
// Google's CSS endpoint subsets Noto Sans TC when `text` is set; an old
// browser user agent makes it return a TrueType file, which the image
// renderer can use.

const FONT_UA =
  'Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1';

const cache = new Map<string, Promise<ArrayBuffer>>();

export function loadFont(text: string): Promise<ArrayBuffer> {
  const chars = [...new Set(text)].sort().join('');
  const hit = cache.get(chars);
  if (hit) return hit;
  const pending = fetchFont(chars);
  cache.set(chars, pending);
  pending.catch(() => cache.delete(chars));
  return pending;
}

async function fetchFont(text: string): Promise<ArrayBuffer> {
  const cssUrl = `https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@600&text=${encodeURIComponent(text)}`;
  const cssRes = await fetch(cssUrl, { headers: { 'User-Agent': FONT_UA } });
  if (!cssRes.ok) throw new Error(`font css ${cssRes.status}`);
  const file = (await cssRes.text()).match(/url\((https:[^)]+)\)/)?.[1];
  if (!file) throw new Error('font css had no file');
  const fileRes = await fetch(file);
  if (!fileRes.ok) throw new Error(`font file ${fileRes.status}`);
  const buf = await fileRes.arrayBuffer();
  const sig = new TextDecoder().decode(new Uint8Array(buf).slice(0, 4));
  if (sig === 'wOF2' || sig === 'wOFF') throw new Error('font was not a ttf');
  return buf;
}

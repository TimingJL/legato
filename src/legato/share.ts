// Encode a score into the URL hash so a link carries the whole piece.
// New links are deflate-compressed (#z=…, about half the length); plain
// base64 links (#s=…) from before still open.

/** Links longer than this may get cut off when pasted into chat apps like LINE. */
export const LONG_LINK = 4000;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): Uint8Array {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const canCompress = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

export function encodeScore(src: string): string {
  return toBase64Url(new TextEncoder().encode(src));
}

export function decodeScore(code: string): string | null {
  try {
    return new TextDecoder().decode(fromBase64Url(code));
  } catch {
    return null;
  }
}

/** The hash part of a share link: compressed when the browser can. */
async function encodeHash(src: string): Promise<string> {
  if (!canCompress()) return `s=${encodeScore(src)}`;
  try {
    const packed = await pipe(new TextEncoder().encode(src), new CompressionStream('deflate-raw'));
    return `z=${toBase64Url(packed)}`;
  } catch {
    return `s=${encodeScore(src)}`;
  }
}

/** Is there a shared score in the address bar? */
export function hasSharedScore(): boolean {
  return /^#[sz]=./.test(window.location.hash);
}

/** Read the shared score from the address bar, if any. */
export async function scoreFromLocation(): Promise<string | null> {
  const m = window.location.hash.match(/^#([sz])=(.+)$/);
  if (!m) return null;
  if (m[1] === 's') return decodeScore(m[2]);
  if (!canCompress()) return null;
  try {
    const bytes = await pipe(fromBase64Url(m[2]), new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export async function shareUrl(src: string): Promise<string> {
  const url = new URL(window.location.href);
  url.hash = await encodeHash(src);
  return url.toString();
}

/**
 * Copy the share link. The clipboard gets a pending link right away, because
 * Safari refuses clipboard writes that start after an await.
 */
export async function copyShareUrl(src: string): Promise<string> {
  const pending = shareUrl(src);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': pending.then((u) => new Blob([u], { type: 'text/plain' })) }),
      ]);
      return pending;
    } catch {
      // Fall through to writeText (older Chrome without promise support in ClipboardItem).
    }
  }
  const url = await pending;
  await navigator.clipboard.writeText(url);
  return url;
}

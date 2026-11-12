// Share links: the score is stored on the site (Vercel Blob, see api/share.ts)
// and the link is just /s/<id>. If that fails, the score goes inside the link
// itself, in the URL hash (#z=…, deflate-compressed); those links, and plain
// base64 #s=… ones from before, still open.

import { scoreHeading } from './scoreHeading';
import {
  DEFAULT_EXPIRY,
  expiryOf,
  expiryTime,
  isShareExpiry,
  shareId,
  type ShareExpiry,
} from './shareExpiry';
import { t as tr } from '../i18n';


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

const SHORT_PATH = /^\/s\/([A-Za-z0-9_-]{8,24})\/?$/;

/** The id of a short link (/s/<id>) in the address bar, if any. */
export function sharedScoreId(): string | null {
  return window.location.pathname.match(SHORT_PATH)?.[1] ?? null;
}

// Links this browser has already made (their ids). An id comes from the
// contents and the rounded closing time (as on the server, shareExpiry.ts), so
// sharing the same score for the same time again needs no request at all.
const SHARED_KEY = 'legato:shared-ids';
const EXPIRY_KEY = 'legato:share-expiry';

export interface SharedLink {
  url: string;
  /** What goes on the clipboard: the song title, then the url, so a paste shows which score it is. */
  text: string;
  /** When the link closes (ms), or null for a link carrying the score itself (never closes). */
  expiresAt: number | null;
}

function pasted(src: string, url: string): string {
  const title = scoreHeading(src).title;
  return title ? `${title}\n${url}` : url;
}

/** The link lifetime chosen last time. */
export function savedExpiry(): ShareExpiry {
  try {
    const x = localStorage.getItem(EXPIRY_KEY);
    return isShareExpiry(x) ? x : DEFAULT_EXPIRY;
  } catch {
    return DEFAULT_EXPIRY;
  }
}

export function saveExpiry(x: ShareExpiry) {
  try {
    localStorage.setItem(EXPIRY_KEY, x);
  } catch {
    // Only a convenience.
  }
}

async function idOf(src: string, expiresAt: number): Promise<string | null> {
  if (!crypto?.subtle) return null;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src)));
  return shareId(toBase64Url(digest), expiresAt);
}

function sharedIds(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(SHARED_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function rememberShared(id: string) {
  try {
    // Keep the ones still open, newest first.
    const open = sharedIds().filter((x) => x !== id && (expiryOf(x) ?? Infinity) > Date.now());
    localStorage.setItem(SHARED_KEY, JSON.stringify([id, ...open].slice(0, 300)));
  } catch {
    // Storage full or blocked: only means asking the server next time.
  }
}

const linkTo = (id: string) => new URL(`/s/${id}`, window.location.origin).toString();

/** Store the score on the site; returns its short link. */
async function shortUrl(src: string, expiry: ShareExpiry): Promise<SharedLink> {
  const known = await idOf(src, expiryTime(expiry));
  if (known && sharedIds().includes(known)) {
    const url = linkTo(known);
    return { url, text: pasted(src, url), expiresAt: expiryOf(known) };
  }
  const res = await fetch('/api/share', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ src, expiry }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; expiresAt?: number; error?: string };
  if (!res.ok || !body.id) throw new Error(body.error || tr("分享服務回應 {status}", { status: res.status }));
  rememberShared(body.id);
  const url = linkTo(body.id);
  return { url, text: pasted(src, url), expiresAt: body.expiresAt ?? expiryOf(body.id) };
}

/** Fetch the score behind a short link. */
export async function scoreFromShortLink(id: string): Promise<string> {
  const closes = expiryOf(id);
  if (closes !== null && Date.now() > closes) throw new Error(tr("這個分享連結已經過期了，請對方重新分享一次。"));
  const res = await fetch(`/api/share?id=${encodeURIComponent(id)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || tr("這個分享連結打不開。"));
  }
  return res.text();
}

/** Link to the score with it in the hash. */
async function hashUrl(src: string): Promise<string> {
  const url = new URL('/', window.location.origin);
  url.hash = await encodeHash(src);
  return url.toString();
}

/**
 * The share link: a short link to a copy stored for `expiry`. If the site
 * can't store it (offline, or the service is down), a link carrying the score
 * itself.
 */
export function shareUrl(src: string, expiry: ShareExpiry = savedExpiry()): Promise<SharedLink> {
  // Pressing share again while the link is still being made waits for the same one.
  const key = `${expiry}\0${src}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const p = shortUrl(src, expiry)
    .catch(async (e) => {
      console.warn('[share] short link failed, using a link with the score in it:', e);
      const url = await hashUrl(src);
      return { url, text: pasted(src, url), expiresAt: null };
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}
const inFlight = new Map<string, Promise<SharedLink>>();

/**
 * Copy the share link. The clipboard gets a pending link right away, because
 * Safari refuses clipboard writes that start after an await.
 */
export async function copyShareUrl(src: string, expiry: ShareExpiry = savedExpiry()): Promise<SharedLink> {
  const pending = shareUrl(src, expiry);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': pending.then((l) => new Blob([l.text], { type: 'text/plain' })) }),
      ]);
      return pending;
    } catch {
      // Fall through to writeText (older Chrome without promise support in ClipboardItem).
    }
  }
  const link = await pending;
  await navigator.clipboard.writeText(link.text);
  return link;
}

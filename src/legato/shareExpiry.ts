// How long a short share link stays open. Shared by the site (choosing) and the
// server (storing and checking), so both work out the same link.
//
// The Vercel function loads this file as Node ESM. Don't import the UI i18n
// module here: that import has no .js extension, and the function then crashes
// on every request (the site falls back to a link with the score in the hash).
//
// A link's id is the score's content hash followed by its expiry time, rounded
// up to a step: sharing the same score for the same time again within that
// step gives the same link, so it's stored only once.

export type ShareExpiry = '1h' | '1d' | '1w';

export const SHARE_EXPIRIES: { id: ShareExpiry; label: string }[] = [
  { id: '1h', label: '1 小時' },
  { id: '1d', label: '1 天' },
  { id: '1w', label: '1 週' },
];

export const DEFAULT_EXPIRY: ShareExpiry = '1h';

const MINUTE = 60_000;
// Length, and the step its end is rounded up to (minutes).
const RULES: Record<ShareExpiry, { length: number; step: number }> = {
  '1h': { length: 60, step: 10 },
  '1d': { length: 24 * 60, step: 60 },
  '1w': { length: 7 * 24 * 60, step: 24 * 60 },
};

/** Characters of the content hash at the start of an id. */
export const HASH_LENGTH = 12;

export function isShareExpiry(x: unknown): x is ShareExpiry {
  return x === '1h' || x === '1d' || x === '1w';
}

/** When a link made now for `expiry` closes (ms since 1970). */
export function expiryTime(expiry: ShareExpiry, now = Date.now()): number {
  const { length, step } = RULES[expiry];
  const minutes = Math.ceil((now / MINUTE + length) / step) * step;
  return minutes * MINUTE;
}

/** The id for a score's content hash and its expiry time. */
export function shareId(hash: string, expiresAt: number): string {
  return hash.slice(0, HASH_LENGTH) + Math.round(expiresAt / MINUTE).toString(36);
}

/** When the link with this id closes, or null for links from before expiry existed (they don't). */
export function expiryOf(id: string): number | null {
  if (id.length <= HASH_LENGTH) return null;
  const minutes = parseInt(id.slice(HASH_LENGTH), 36);
  return Number.isFinite(minutes) ? minutes * MINUTE : null;
}

/** "11/18 13:00" style, for telling people when a link closes. */
export function formatExpiry(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

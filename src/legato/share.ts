// Encode a score into the URL hash so a link carries the whole piece.
export function encodeScore(src: string): string {
  const bytes = new TextEncoder().encode(src);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeScore(code: string): string | null {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function scoreFromLocation(): string | null {
  const m = window.location.hash.match(/^#s=(.+)$/);
  return m ? decodeScore(m[1]) : null;
}

export function shareUrl(src: string): string {
  const url = new URL(window.location.href);
  url.hash = `s=${encodeScore(src)}`;
  return url.toString();
}

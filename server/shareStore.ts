// Short share links: a score is stored under an id made from its contents, so
// sharing the same score twice gives the same link and stores it once.
//
// On Vercel the scores live in Vercel Blob (a store connected to the project).
// Without one, as in local development, they go to a folder on disk instead.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export class ShareError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A choir score is a few KB; this leaves room for a whole oratorio. */
export const MAX_SCORE_BYTES = 512 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{8,24}$/;
const LOCAL_DIR = join(process.cwd(), '.share-store');
// Stores are private by default (only this site can read them); set BLOB_ACCESS=public for a public store.
const ACCESS = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';

// Connected to a Vercel project, a store gives its functions BLOB_STORE_ID and
// the SDK signs in with the deployment's own OIDC token; a read-write token
// (BLOB_READ_WRITE_TOKEN) works too, e.g. from outside Vercel.
const useBlob = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const pathOf = (id: string) => `scores/${id}.txt`;

export function isShareId(id: string): boolean {
  return ID_RE.test(id);
}

function idOf(src: string): string {
  return createHash('sha256').update(src).digest('base64url').slice(0, 12);
}

/** Store a score; returns its id. */
export async function saveScore(src: unknown, { allowLocal }: { allowLocal: boolean }): Promise<string> {
  if (typeof src !== 'string' || !src.trim()) throw new ShareError(400, '沒有收到譜的內容。');
  if (Buffer.byteLength(src, 'utf8') > MAX_SCORE_BYTES) throw new ShareError(413, '這份譜太大，無法用短網址分享。');
  // Only scores: a title line or a voice heading.
  if (!/^#{1,2} /m.test(src)) throw new ShareError(400, '這不是 Legato 的譜。');

  const id = idOf(src);
  if (useBlob()) {
    const { put } = await import('@vercel/blob');
    await put(pathOf(id), src, {
      access: ACCESS,
      addRandomSuffix: false,
      allowOverwrite: true, // same contents, same id: rewriting it is harmless
      contentType: 'text/plain; charset=utf-8',
    });
    return id;
  }
  if (!allowLocal) throw new ShareError(503, '短網址分享還沒設定好（缺少 Vercel Blob）。');
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(join(LOCAL_DIR, `${id}.txt`), src, 'utf8');
  return id;
}

/** Read a stored score, or null if there is none with this id. */
export async function loadScore(id: string, { allowLocal }: { allowLocal: boolean }): Promise<string | null> {
  if (!isShareId(id)) return null;
  if (useBlob()) {
    const { get } = await import('@vercel/blob');
    const found = await get(pathOf(id), { access: ACCESS }).catch(() => null);
    if (!found || found.statusCode !== 200) return null;
    return await new Response(found.stream).text();
  }
  if (!allowLocal) throw new ShareError(503, '短網址分享還沒設定好（缺少 Vercel Blob）。');
  try {
    return await readFile(join(LOCAL_DIR, `${id}.txt`), 'utf8');
  } catch {
    return null;
  }
}

// Short share links: a score is stored under an id made from its contents, so
// sharing the same score twice gives the same link and stores it once.
//
// On Vercel the scores live in Vercel Blob (a store connected to the project).
// Without one, as in local development, they go to a folder on disk instead.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_EXPIRY, expiryOf, expiryTime, isShareExpiry, shareId } from '../src/legato/shareExpiry.js';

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
const blobEnabled = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const pathOf = (id: string) => `scores/${id}.txt`;

export function isShareId(id: string): boolean {
  return ID_RE.test(id);
}

const DAY = 24 * 60 * 60 * 1000;

/** Store a score for a while (1h / 1d / 1w); returns its id and when the link closes. */
export async function saveScore(
  src: unknown,
  { allowLocal, expiry }: { allowLocal: boolean; expiry?: unknown },
): Promise<{ id: string; expiresAt: number }> {
  if (typeof src !== 'string' || !src.trim()) throw new ShareError(400, '沒有收到譜的內容。');
  if (Buffer.byteLength(src, 'utf8') > MAX_SCORE_BYTES) throw new ShareError(413, '這份譜太大，無法用短網址分享。');
  // Only scores: a title line or a voice heading.
  if (!/^#{1,2} /m.test(src)) throw new ShareError(400, '這不是 Legato 的譜。');

  // The id comes from the contents and the (rounded) closing time: if it's
  // stored already, it's this very score, open just as long.
  const expiresAt = expiryTime(isShareExpiry(expiry) ? expiry : DEFAULT_EXPIRY);
  const id = shareId(createHash('sha256').update(src).digest('base64url'), expiresAt);
  // Blob deletes it by itself a day after the link closes (whole days, 1 at least).
  const ttlDays = Math.min(730, Math.max(1, Math.ceil((expiresAt - Date.now()) / DAY) + 1));
  if (blobEnabled()) {
    const { head, put, BlobNotFoundError } = await import('@vercel/blob');
    try {
      await head(pathOf(id));
      return { id, expiresAt }; // shared before: don't store it again
    } catch (e) {
      if (!(e instanceof BlobNotFoundError)) throw e;
    }
    try {
      await put(pathOf(id), src, {
        access: ACCESS,
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: 'text/plain; charset=utf-8',
        ttlDays,
      });
    } catch (e) {
      // Two people sharing the same score at the same moment: the other one stored it.
      if (!/already exists/i.test((e as Error).message)) throw e;
    }
    return { id, expiresAt };
  }
  if (!allowLocal) throw new ShareError(503, '短網址分享還沒設定好（缺少 Vercel Blob）。');
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(join(LOCAL_DIR, `${id}.txt`), src, { encoding: 'utf8', flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EEXIST') throw e;
  });
  return { id, expiresAt };
}

/** Read a stored score, or null if there is none with this id. */
export async function loadScore(id: string, { allowLocal }: { allowLocal: boolean }): Promise<string | null> {
  if (!isShareId(id)) return null;
  const closes = expiryOf(id);
  if (closes !== null && Date.now() > closes) throw new ShareError(410, '這個分享連結已經過期了，請對方重新分享一次。');
  if (blobEnabled()) {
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

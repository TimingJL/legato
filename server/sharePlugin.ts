// Vite plugin: serves /api/share, the preview picture, and /s/<id> on the dev
// and preview servers, the way the Vercel Functions do in production. Without
// a Blob token the scores are kept in .share-store/ on this machine.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Connect, Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { scoreHeading } from '../src/legato/scoreHeading';
import { ogImage } from './ogImage';
import { imageUrl, previewText, withPreview } from './shareHtml';
import { loadScore, MAX_SCORE_BYTES, saveScore, ShareError } from './shareStore';

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_SCORE_BYTES * 2) {
        reject(new ShareError(413, '這份譜太大，無法用短網址分享。'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: string, type = 'application/json; charset=utf-8') {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.end(body);
}

const SHARE_PATH = /^\/s\/([A-Za-z0-9_-]{8,24})\/?$/;

function originOf(req: IncomingMessage): string {
  const host = req.headers.host ?? 'localhost';
  const proto = req.headers['x-forwarded-proto'];
  const scheme = (Array.isArray(proto) ? proto[0] : proto) || 'http';
  return `${scheme}://${host}`;
}

const middleware: Connect.NextHandleFunction = async (req, res, next) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const shareId = url.pathname.match(SHARE_PATH)?.[1];
  if (url.pathname !== '/api/share' && url.pathname !== '/api/og' && !shareId) return next();
  try {
    if (url.pathname === '/api/og') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'Method not allowed' }));
      const clip = (v: string | null) => (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const image = await ogImage(clip(url.searchParams.get('title')) || 'Legato', clip(url.searchParams.get('composer')));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(Buffer.from(await image.arrayBuffer()));
      return;
    }
    if (shareId && req.method === 'GET') {
      let src = '';
      try {
        src = (await loadScore(shareId, { allowLocal: true })) ?? '';
      } catch (e) {
        if (!(e instanceof ShareError)) throw e;
      }
      const heading = scoreHeading(src);
      const preview = previewText(heading);
      const shell = await readFile(join(process.cwd(), 'index.html'), 'utf8');
      return send(res, 200, withPreview(shell, {
        ...preview,
        image: imageUrl(originOf(req), preview.title, heading.composer),
      }), 'text/html; charset=utf-8');
    }
    if (url.pathname !== '/api/share') return next();
    if (req.method === 'POST') {
      const body = JSON.parse(await readBody(req)) as { src?: unknown; expiry?: unknown };
      return send(res, 200, JSON.stringify(await saveScore(body?.src, { allowLocal: true, expiry: body?.expiry })));
    }
    if (req.method === 'GET') {
      const src = await loadScore(url.searchParams.get('id') ?? '', { allowLocal: true });
      if (src === null) return send(res, 404, JSON.stringify({ error: '找不到這份分享的譜，連結可能打錯了。' }));
      return send(res, 200, src, 'text/plain; charset=utf-8');
    }
    send(res, 405, JSON.stringify({ error: 'Method not allowed' }));
  } catch (e) {
    if (e instanceof ShareError) return send(res, e.status, JSON.stringify({ error: e.message }));
    console.error('[share]', e);
    send(res, 500, JSON.stringify({ error: '分享服務暫時無法使用，請稍後再試。' }));
  }
};

export function sharePlugin(): Plugin {
  return {
    name: 'legato-share',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

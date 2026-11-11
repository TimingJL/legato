// Vite plugin: serves /api/share on the dev and preview servers, the way the
// Vercel Function in api/share.ts does in production. Without a Blob token the
// scores are kept in .share-store/ on this machine.
import type { Connect, Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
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

const middleware: Connect.NextHandleFunction = async (req, res, next) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/api/share') return next();
  try {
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

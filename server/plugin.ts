// Vite plugin: serves POST /api/recognize from the dev and preview servers,
// so the API key stays on the server and never reaches the browser.
import type { Plugin, Connect } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { recognize, RecognizeError, type RecognizeInput } from './recognize';

const MAX_BODY = 32 * 1024 * 1024; // the API's request limit

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new RecognizeError(413, '檔案太大（上限約 24 MB）。'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function middleware(getKey: () => string | undefined): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if (req.url !== '/api/recognize') return next();
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    try {
      const input = JSON.parse(await readBody(req)) as RecognizeInput;
      if (!input?.data || !input?.mediaType) throw new RecognizeError(400, '缺少檔案內容。');
      const result = await recognize(input, getKey());
      send(res, 200, result);
    } catch (err) {
      if (err instanceof RecognizeError) return send(res, err.status, { error: err.message });
      const msg = (err as Error).message ?? String(err);
      if (/authentication|api.?key|credentials/i.test(msg)) {
        return send(res, 401, {
          error: '還沒設定 Anthropic API 金鑰。請在專案根目錄的 .env 加上 ANTHROPIC_API_KEY=...，再重新啟動 npm run dev。',
        });
      }
      console.error('[recognize]', err);
      send(res, 500, { error: `辨識失敗：${msg}` });
    }
  };
}

export function recognizePlugin(getKey: () => string | undefined): Plugin {
  return {
    name: 'legato-recognize',
    configureServer(server) {
      server.middlewares.use(middleware(getKey));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(getKey));
    },
  };
}

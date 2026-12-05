// PDF / image → MusicXML recognition service, running Audiveris
// (https://github.com/Audiveris/audiveris, AGPL-3.0) unmodified, as a separate command-line process.
//
//   POST   /jobs             body: PDF, JPG, PNG or HEIC → 202 { id }
//   GET    /jobs/:id         → { state, ahead, page, pages, eta (seconds), error }
//   GET    /jobs/:id/result  → the .mxl file (once state is "done")
//   DELETE /jobs/:id         → cancel (also POST /jobs/:id/cancel)
//   GET    /health
//
// Jobs wait in a queue and at most CONCURRENCY run at once. A job nobody has
// asked about for ABANDON_SEC seconds (the page was closed) is cancelled so it
// doesn't hold up the queue. Files are deleted JOB_TTL_MIN minutes after a job ends.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { attachLyrics, parseBbox } from './lyrics.mjs';
import { checkMeasureNumbers, recordChecks } from './check.mjs';
import { dropUnprintedFermatas, dropUnprintedMarks, dropUnprintedTrills, markTrillsChecked, recordFixes, repairRhythm } from './repair.mjs';

const env = (name, fallback) => process.env[name] ?? fallback;
const PORT = Number(env('PORT', 8080));
const AUDIVERIS = env('AUDIVERIS', '/opt/audiveris/bin/Audiveris');
const WORK = env('WORK_DIR', '/tmp/omr');
const CONCURRENCY = Number(env('CONCURRENCY', 1));
const MAX_MB = Number(env('MAX_MB', 40));
const MAX_QUEUE = Number(env('MAX_QUEUE', 20));
const PER_IP = Number(env('PER_IP', 2));
const TIMEOUT_MIN = Number(env('TIMEOUT_MIN', 30));
const JOB_TTL_MIN = Number(env('JOB_TTL_MIN', 60));
// Browsers slow timers in background tabs to about once a minute, so allow a few missed polls.
const ABANDON_SEC = Number(env('ABANDON_SEC', 180));
const OCR_LANGS = env('OCR_LANGS', 'eng');
const ORIGINS = env('ALLOWED_ORIGINS', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/**
 * @typedef {{
 *   id: string, ip: string, kind: string, input: string,
 *   state: 'queued'|'running'|'done'|'failed'|'cancelled',
 *   page: number, pages: number, error?: string, result?: string,
 *   seenAt: number, startedAt?: number, endedAt?: number,
 *   proc?: import('node:child_process').ChildProcess,
 * }} Job
 */
/** @type {Map<string, Job>} */
const jobs = new Map();
/** @type {Job[]} */
const queue = [];
/** @type {Set<Job>} */
const active = new Set();

// Seconds per page, learned from finished jobs (Audiveris' start-up is folded in).
let secPerPage = Number(env('SEC_PER_PAGE', 45));

const log = (...a) => console.log(new Date().toISOString(), ...a);

// Jobs live in memory only, so files left from before a restart are orphans.
await rm(WORK, { recursive: true, force: true });
await mkdir(WORK, { recursive: true });

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && (ORIGINS.includes('*') || ORIGINS.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function clientIp(req) {
  // Behind nginx the real address is in X-Forwarded-For (nginx overwrites it).
  return String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error(`檔案太大（上限 ${MAX_MB} MB）`), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function pump() {
  while (active.size < CONCURRENCY && queue.length) {
    const job = queue.shift();
    active.add(job);
    run(job).finally(() => {
      active.delete(job);
      job.endedAt = Date.now();
      delete job.proc;
      pump();
    });
  }
}

/** What the upload is, from its first bytes (the name and Content-Type can't be trusted). */
function sniff(buf) {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // ISO-BMFF "ftyp" box with an HEIF brand (iPhone photos).
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(buf.subarray(8, 12).toString('latin1'))) return 'heic';
  return null;
}

/** Run a helper tool; resolves with its exit code and output. */
function exec(cmd, args, timeoutMs, cwd) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], cwd });
    let out = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out = (out + d).slice(-4000)));
    p.stderr.on('data', (d) => (out = (out + d).slice(-4000)));
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: e.message });
    });
    p.on('close', (c) => {
      clearTimeout(timer);
      resolve({ code: c ?? -1, out });
    });
  });
}

async function pageCount(job) {
  if (job.kind !== 'pdf') return 1;
  const { out } = await exec('pdfinfo', [job.input], 15_000);
  return Number(out.match(/^Pages:\s+(\d+)/m)?.[1]) || 1;
}

/** Get the upload into a form Audiveris reads: HEIC → JPG, and photos turned upright. */
async function prepare(job, dir) {
  if (job.kind === 'heic') {
    const jpg = join(dir, 'score.jpg');
    const r = await exec('heif-convert', ['-q', '95', job.input, jpg], 120_000);
    if (r.code !== 0) throw new Error('無法讀取這張 HEIC 照片');
    job.input = jpg;
    job.kind = 'jpg';
  }
  // Phones store rotation as EXIF metadata, which Audiveris ignores.
  if (job.kind === 'jpg') await exec('exiftran', ['-ai', job.input], 60_000);
}

async function run(job) {
  job.state = 'running';
  job.startedAt = Date.now();
  const dir = join(WORK, job.id);
  const out = join(dir, 'out');
  log('start', job.id, job.kind, `${job.pages}p`);
  try {
    await prepare(job, dir);
  } catch (e) {
    job.state = 'failed';
    job.error = e.message;
    log('failed', job.id, e.message);
    return;
  }
  if (job.state === 'cancelled') return;

  const args = [
    '-batch',
    '-export',
    '-option',
    `org.audiveris.omr.text.Language.defaultSpecification=${OCR_LANGS}`,
    '-output',
    out,
    job.input,
  ];
  const code = await new Promise((resolve) => {
    const p = spawn(AUDIVERIS, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.proc = p;
    const timer = setTimeout(() => {
      job.error = `辨識超過 ${TIMEOUT_MIN} 分鐘，已停止`;
      p.kill('SIGKILL');
    }, TIMEOUT_MIN * 60_000);
    let tail = '';
    p.stdout.on('data', (d) => {
      tail = (tail + d).slice(-4000);
      // "13 sheets in …score.pdf", then "Loaded image #3 …" as each page starts.
      for (const m of String(d).matchAll(/(\d+) sheets? in /g)) job.pages = Number(m[1]);
      for (const m of String(d).matchAll(/Loaded image #(\d+)/g)) job.page = Number(m[1]);
    });
    p.stderr.on('data', (d) => (tail = (tail + d).slice(-4000)));
    p.on('error', (e) => {
      job.error = `無法啟動 Audiveris：${e.message}`;
      resolve(-1);
    });
    p.on('close', (c) => {
      clearTimeout(timer);
      if (job.state === 'cancelled') return resolve(-1);
      if (c !== 0) log('audiveris exit', c, tail.slice(-800));
      // Java ran out of its heap, or the container's memory cap killed it (exit 137 / no code).
      if (/OutOfMemoryError/.test(tail) || ((c === 137 || c === null) && !job.error)) {
        job.error = '這份譜太大，辨識伺服器記憶體不夠。可以把 PDF 分成幾段再上傳';
      }
      resolve(c ?? -1);
    });
  });
  const seconds = (Date.now() - job.startedAt) / 1000;
  if (job.state === 'cancelled') return log('cancelled', job.id, `${Math.round(seconds)}s`);

  const files = await readdir(out).catch(() => []);
  // A score with several movements comes out as score.mvt1.mxl, score.mvt2.mxl…: use the first.
  const mxl = files.filter((f) => f.endsWith('.mxl')).sort()[0];
  if (mxl) {
    const result = join(out, mxl);
    await refine(job, result, dir);
    job.state = 'done';
    job.result = result;
    secPerPage = 0.7 * secPerPage + 0.3 * (seconds / Math.max(1, job.pages));
  } else {
    job.state = 'failed';
    job.error ??=
      job.kind === 'pdf'
        ? code === 0
          ? '辨識不出任何五線譜'
          : `辨識失敗（Audiveris 結束代碼 ${code}）`
        : '辨識不出五線譜。照片太歪、太暗、有陰影或解析度不夠都會這樣，可以改用 AI 轉換試試';
  }
  log(job.state, job.id, `${Math.round(seconds)}s`, `${secPerPage.toFixed(0)}s/page`, job.error ?? '');
}

/**
 * When the score has no lyrics, read the words on the page and attach a line
 * only when its syllable count matches that staff. A mismatch leaves the file
 * as recognition produced it.
 */
/**
 * After recognition: repair rhythms that don't add up (see repair.mjs), then,
 * when the score has no lyrics, read the words on the page and put each
 * line under the voice it belongs to (see lyrics.mjs).
 */
async function refine(job, mxlPath, dir) {
  if (job.state === 'cancelled') return;
  try {
    const unpacked = join(dir, 'mxl');
    await rm(unpacked, { recursive: true, force: true });
    const unzipped = await exec('unzip', ['-o', '-q', mxlPath, '-d', unpacked], 30_000);
    if (unzipped.code !== 0) return log('refine', job.id, 'unzip', unzipped.out.slice(-200));
    const container = await readFile(join(unpacked, 'META-INF/container.xml'), 'utf8').catch(() => '');
    const root = container.match(/full-path="([^"]+)"/)?.[1] ?? 'score.xml';
    const xmlPath = join(unpacked, root);
    const xml = await readFile(xmlPath, 'utf8');
    // A PDF exported from notation software carries its lyrics (and its music
    // font) as text with exact positions; read that and skip OCR. Scans have no
    // text layer and go to OCR.
    let pages = job.kind === 'pdf' ? await pdfTextPages(job.input, dir) : null;
    if (pages) log('refine', job.id, 'text layer');
    else pages = await ocrPages(job, dir);

    const repaired = repairRhythm(xml, pages);
    if (repaired.fixes.length) log('refine', job.id, 'rhythm fixes', repaired.fixes.length);
    const trills = dropUnprintedTrills(repaired.xml, pages);
    if (trills.fixes.length) log('refine', job.id, 'trills dropped', trills.fixes.length);
    const fermatas = dropUnprintedFermatas(trills.xml, pages);
    if (fermatas.fixes.length) log('refine', job.id, 'fermatas dropped', fermatas.fixes.length);
    const marks = dropUnprintedMarks(fermatas.xml, pages);
    if (marks.fixes.length) log('refine', job.id, 'marks dropped', marks.fixes.length);
    let next = recordFixes(marks.xml, [...repaired.fixes, ...trills.fixes, ...fermatas.fixes, ...marks.fixes]);
    if (trills.checked) next = markTrillsChecked(next);
    if (pages) {
      const checks = checkMeasureNumbers(next, pages);
      const withLyrics = attachLyrics(next, pages, checks);
      log('refine', job.id, 'lyrics attached', withLyrics.split('<lyric ').length - next.split('<lyric ').length);
      next = recordChecks(withLyrics, checks);
      if (checks.length) log('refine', job.id, 'checks', checks.length);
    }
    if (next === xml) return;
    await writeFile(xmlPath, next);
    const packed = `${mxlPath}.refined.mxl`;
    const zipped = await exec('zip', ['-q', '-r', '-X', packed, '.'], 30_000, unpacked);
    if (zipped.code !== 0) return log('refine', job.id, 'zip', zipped.out.slice(-200));
    await rename(packed, mxlPath);
  } catch (e) {
    log('refine', job.id, 'skipped', e.message);
  }
}

/** Words read by OCR on each page image, or null when the pages can't be read. */
async function ocrPages(job, dir) {
  const images = await pageImages(job, dir);
  if (!images.length) return null;
  const pages = [];
  for (let i = 0; i < images.length; i++) {
    const size = imageSize(await readFile(images[i]));
    if (!size) return null;
    const words = await lyricWords(images[i], dir, i);
    if (!words) return null;
    pages.push({ ...size, words });
  }
  return pages;
}

async function lyricWords(image, dir, index) {
  // Several languages at once make Traditional Chinese disappear. Read the
  // page once per script and keep the reading that actually found letters.
  const passes = [
    ['chi_tra', /[\u3400-\u9fff]/u],
    ['kor', /[\uac00-\ud7af]/u],
  ];
  let best = null;
  let bestScore = -1;
  for (const [lang, script] of passes) {
    const base = join(dir, `lyric-${index}-${lang}`);
    const ocr = await exec('tesseract', [image, base, '-l', lang, '--psm', '6', 'tsv'], 90_000);
    if (ocr.code !== 0) {
      log('lyrics', 'ocr', lang, ocr.out.slice(-200));
      continue;
    }
    const words = parseTsv(await readFile(`${base}.tsv`, 'utf8'));
    let score = 0;
    for (const word of words) {
      if ((word.conf ?? 0) < 20) continue;
      score += [...word.text].filter((ch) => script.test(ch)).length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = words;
    }
  }
  return best ?? [];
}

/**
 * Words and their boxes from the PDF's own text, one entry per page, in PDF
 * points. Null when the PDF has no usable text (a scan).
 */
async function pdfTextPages(pdf, dir) {
  const out = join(dir, 'text.html');
  const run = await exec('pdftotext', ['-bbox', pdf, out], 60_000);
  if (run.code !== 0) return null;
  const pages = parseBbox(await readFile(out, 'utf8'));
  const letters = pages
    .flatMap((p) => p.words)
    .reduce((n, w) => n + [...w.text].filter((ch) => /[㐀-鿿가-힯A-Za-z]/u.test(ch)).length, 0);
  return letters >= 20 ? pages : null;
}

async function pageImages(job, dir) {
  if (job.kind !== 'pdf') return [job.input];
  const imgDir = join(dir, 'lyric-pages');
  await mkdir(imgDir, { recursive: true });
  const rendered = await exec('pdftoppm', ['-png', '-r', '144', job.input, join(imgDir, 'p')], 120_000);
  if (rendered.code !== 0) return [];
  const names = (await readdir(imgDir)).filter((name) => name.endsWith('.png'));
  names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return names.map((name) => join(imgDir, name));
}

function imageSize(buf) {
  if (buf.length > 24 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xc2) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

function parseTsv(text) {
  const words = [];
  for (const line of text.split('\n').slice(1)) {
    const col = line.split('\t');
    if (col.length < 12 || col[0] !== '5') continue;
    const text = col.slice(11).join('\t').trim();
    if (!text) continue;
    words.push({
      text,
      x: Number(col[6]),
      y: Number(col[7]),
      w: Number(col[8]),
      h: Number(col[9]),
      conf: Number(col[10]),
    });
  }
  return words;
}

/** Stop a job: take it out of the queue, or kill it if it is running. */
function cancel(job, why) {
  if (job.state !== 'queued' && job.state !== 'running') return false;
  const i = queue.indexOf(job);
  if (i >= 0) queue.splice(i, 1);
  const wasRunning = job.state === 'running';
  job.state = 'cancelled';
  job.error = '已取消';
  job.endedAt = Date.now();
  job.proc?.kill('SIGKILL');
  log('cancel', job.id, why, wasRunning ? 'running' : 'queued');
  // A queued job never reached run(), so nothing else will free its slot.
  if (!wasRunning) pump();
  return true;
}

/** Seconds until `job` is done, from the pages ahead of it and the learned speed. */
function eta(job) {
  const left = (j) => Math.max(5, j.pages * secPerPage - (j.startedAt ? (Date.now() - j.startedAt) / 1000 : 0));
  if (job.state === 'running') return Math.round(left(job));
  if (job.state !== 'queued') return 0;
  // Work ahead is shared by CONCURRENCY workers.
  const ahead = [...active].reduce((s, j) => s + left(j), 0) + queue.slice(0, queue.indexOf(job)).reduce((s, j) => s + left(j), 0);
  return Math.round(ahead / CONCURRENCY + left(job));
}

async function create(req, res) {
  const ip = clientIp(req);
  const mine = [...jobs.values()].filter((j) => j.ip === ip && (j.state === 'queued' || j.state === 'running'));
  if (mine.length >= PER_IP) return send(res, 429, { error: '你已經有檔案在辨識了，請等它完成再上傳' });
  if (queue.length >= MAX_QUEUE) return send(res, 503, { error: '辨識服務現在太忙，請稍後再試' });

  const body = await readBody(req, MAX_MB * 1024 * 1024);
  const kind = sniff(body);
  if (!kind) return send(res, 415, { error: '只接受 PDF、JPG、PNG 或 HEIC' });

  const id = randomUUID();
  const input = join(WORK, id, `score.${kind}`);
  await mkdir(join(WORK, id), { recursive: true });
  await writeFile(input, body);
  /** @type {Job} */
  const job = { id, ip, kind, input, state: 'queued', page: 0, pages: 1, seenAt: Date.now() };
  job.pages = await pageCount(job);
  jobs.set(id, job);
  queue.push(job);
  log('queued', id, kind, `${job.pages}p`, `${(body.length / 1048576).toFixed(1)}MB`, ip);
  pump();
  send(res, 202, { id });
}

function status(res, job) {
  job.seenAt = Date.now();
  // Jobs that will finish before this one starts: the running ones plus those queued in front.
  const ahead = job.state === 'queued' ? active.size + queue.indexOf(job) : 0;
  send(res, 200, { state: job.state, ahead, page: job.page, pages: job.pages, eta: eta(job), error: job.error });
}

async function result(res, job) {
  if (job.state !== 'done' || !job.result) return send(res, 409, { error: '還沒辨識完成' });
  const { size } = await stat(job.result);
  res.writeHead(200, {
    'Content-Type': 'application/vnd.recordare.musicxml',
    'Content-Length': size,
    'Content-Disposition': 'attachment; filename="score.mxl"',
  });
  createReadStream(job.result).pipe(res);
}

createServer(async (req, res) => {
  cors(req, res);
  try {
    const url = new URL(req.url ?? '/', 'http://x');
    const m = url.pathname.match(/^\/jobs\/([\w-]+)(\/result|\/cancel)?$/);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true, running: active.size, queued: queue.length, secPerPage: Math.round(secPerPage) });
    }
    if (req.method === 'POST' && url.pathname === '/jobs') return await create(req, res);
    if (!m) return send(res, 404, { error: 'not found' });
    const job = jobs.get(m[1]);
    if (!job) return send(res, 404, { error: '找不到這個辨識工作（可能已經過期）' });
    if (req.method === 'DELETE' || (req.method === 'POST' && m[2] === '/cancel')) {
      cancel(job, 'asked');
      return send(res, 200, { state: job.state });
    }
    if (req.method === 'GET') return m[2] === '/result' ? await result(res, job) : status(res, job);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) send(res, e.status ?? 500, { error: e.status ? e.message : '伺服器錯誤' });
    if (!e.status) log('error', e);
  }
}).listen(PORT, () => log(`listening on ${PORT}, concurrency ${CONCURRENCY}, origins ${ORIGINS.join(' ') || '(none)'}`));

// Cancel jobs whose page stopped asking about them.
setInterval(() => {
  const cutoff = Date.now() - ABANDON_SEC * 1000;
  for (const job of jobs.values()) if (job.seenAt < cutoff) cancel(job, 'abandoned');
}, 15_000).unref();

// Forget finished jobs and their files after a while.
setInterval(() => {
  const cutoff = Date.now() - JOB_TTL_MIN * 60_000;
  for (const job of jobs.values()) {
    if (job.endedAt && job.endedAt < cutoff) {
      jobs.delete(job.id);
      rm(join(WORK, job.id), { recursive: true, force: true }).catch(() => {});
    }
  }
}, 5 * 60_000).unref();

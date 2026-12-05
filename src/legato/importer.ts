import { abcToLegato, isAbc } from './abc';
// Turn a dropped/selected file into Legato text: text files are read as-is,
// PDFs and images go to the server's recognizer.
import { checkScore, type ScoreIssue } from './validate';
import { isMusicXmlFile, musicXmlToLegato, readMusicXml } from './musicxml';
import { OMR_URL, pendingJob, recognizeScore, waitForJob, type PendingJob } from './omr';
import { t as tr } from '../i18n';


export interface ImportOutcome {
  text: string;
  message: string;
}

const RECOGNIZABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function isText(file: File): boolean {
  return /\.(txt|legato|abc)$/i.test(file.name) || (file.type === 'text/plain' && !/\.xml$/i.test(file.name));
}

/** A plain .xml file is MusicXML if its root element says so. */
async function looksLikeMusicXml(file: File): Promise<boolean> {
  if (isMusicXmlFile(file)) return true;
  if (!/\.xml$/i.test(file.name) && !file.type.includes('xml')) return false;
  const head = await file.slice(0, 2048).text();
  return /<score-(partwise|timewise)/.test(head);
}

const CACHE_PREFIX = 'legato:recognized:';

async function fileHash(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function cacheGet(hash: string): { text: string; issues: ScoreIssue[] } | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + hash);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function cacheSet(hash: string, value: { text: string; issues: ScoreIssue[] }) {
  try {
    localStorage.setItem(CACHE_PREFIX + hash, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: just don't cache */
  }
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error(tr("讀取檔案失敗")));
    reader.readAsDataURL(file);
  });
}

/** Put measures that need a human check at the top of the score as comments. */
export function withIssueNotes(text: string, issues: ScoreIssue[], header: string): string {
  if (issues.length === 0) return text;
  const notes = issues.map((i) => `//   ${i.voice ? `${i.voice}：` : ''}${i.message}`);
  return [`// ${header}`, ...notes, '', text].join('\n');
}

/** iPhone photos; browsers often leave `type` empty for them. */
function isHeic(file: File): boolean {
  return /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** A photo or scanned image (not a PDF): these can go to Audiveris or to an AI. */
export function isScoreImage(file: File): boolean {
  return file.type.startsWith('image/') || isHeic(file);
}

/** Where an image is recognized: the Audiveris server, or the AI recognizer. */
export type Route = 'omr' | 'ai';

// Older results were saved before the server read lyrics line by line (and from
// the PDF's own text). A new prefix makes the next import of the same file ask
// the server again instead of replaying that copy.
const OMR_CACHE = 'omr:10:';

/** What the recognition server found when it compared the result with the PDF (omr/check.mjs). */
function pdfChecks(xml: string): ScoreIssue[] {
  const decode = (t: string) => t.replace(/&(amp|lt|gt);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>' })[e] ?? '');
  return [...xml.matchAll(/<miscellaneous-field name="legato-check">([^<]*)<\/miscellaneous-field>/g)].map((m) => ({
    message: tr("對照原譜：{text}", { text: decode(m[1]) }),
  }));
}

/** Turn Audiveris' MusicXML into a score, and remember it for this file. */
async function fromRecognized(mxl: File, name: string, hash: string): Promise<ImportOutcome> {
  const xml = await readMusicXml(mxl);
  const text = musicXmlToLegato(xml, name.replace(/\.[^.]+$/, ''));
  const issues = [...pdfChecks(xml), ...checkScore(text)];
  cacheSet(`${OMR_CACHE}${hash}`, { text, issues });
  return {
    text: withIssueNotes(text, issues, tr("自動辨識：下列地方需要對照原譜確認")),
    message: issues.length
      ? tr("辨識完成，有 {length} 個地方需要對照原譜確認", { length: issues.length })
      : tr("辨識完成。建議播放聽一次，再對照原譜檢查"),
  };
}

/** A recognition still running on the server from before a reload, if any. */
export function pendingRecognition(): PendingJob | null {
  return OMR_URL ? pendingJob() : null;
}

/** Keep waiting for that recognition. */
export async function resumeRecognition(
  job: PendingJob,
  onProgress: (text: string) => void,
  signal?: AbortSignal,
): Promise<ImportOutcome> {
  return fromRecognized(await waitForJob(job, onProgress, signal), job.name, job.hash);
}

export async function importFile(
  file: File,
  onProgress: (text: string) => void = () => {},
  route: Route = 'ai',
  signal?: AbortSignal,
): Promise<ImportOutcome> {
  if (isText(file)) {
    const raw = await file.text();
    // Standard ABC (.abc files, or ABC saved as .txt) is converted to Legato.
    const text = isAbc(raw) ? abcToLegato(raw.slice(raw.search(/^\s*X:/m))) : raw;
    const issues = checkScore(text);
    return {
      text: withIssueNotes(text, issues, tr("匯入檢查：下列地方需要確認")),
      message: issues.length ? tr("已匯入，有 {length} 個地方需要確認", { length: issues.length }) : tr("已匯入"),
    };
  }

  if (await looksLikeMusicXml(file)) {
    const text = musicXmlToLegato(await readMusicXml(file), file.name.replace(/\.[^.]+$/, ''));
    const issues = checkScore(text);
    return {
      text: withIssueNotes(text, issues, tr("MusicXML 匯入檢查：下列地方需要確認")),
      message: issues.length ? tr("已從 MusicXML 匯入，有 {length} 個地方需要確認", { length: issues.length }) : tr("已從 MusicXML 匯入"),
    };
  }

  if (!RECOGNIZABLE.includes(file.type) && !isHeic(file)) {
    throw new Error(tr("只能匯入文字檔（.txt）、MusicXML（.musicxml、.mxl、.xml）、PDF 或圖片（JPG、PNG、HEIC、WebP）"));
  }

  // The same file is never sent for recognition twice.
  const hash = await fileHash(file);

  if (OMR_URL && (file.type === 'application/pdf' || route === 'omr')) {
    const key = `${OMR_CACHE}${hash}`;
    const done = cacheGet(key);
    if (done) {
      return {
        text: withIssueNotes(done.text, done.issues, tr("自動辨識：下列地方需要對照原譜確認")),
        message: tr("這個檔案辨識過了，直接使用上次的結果"),
      };
    }
    return fromRecognized(await recognizeScore(file, hash, onProgress, signal), file.name, hash);
  }

  if (isHeic(file)) throw new Error(tr("AI 辨識讀不了 HEIC 照片，請先轉成 JPG，或改用自動辨識"));

  const cached = cacheGet(hash);
  if (cached) {
    return {
      text: withIssueNotes(cached.text, cached.issues, tr("自動辨識：下列小節拍數不對，請對照原譜修正")),
      message: tr("這個檔案辨識過了，直接使用上次的結果（沒有再花費 token）"),
    };
  }

  const res = await fetch('/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, mediaType: file.type, data: await toBase64(file) }),
    signal,
  }).catch((e) => {
    if (signal?.aborted) throw e;
    throw new Error(tr("連不到辨識服務。請確認是用 npm run dev 啟動的。"));
  });

  const body = (await res.json().catch(() => ({}))) as {
    text?: string;
    issues?: ScoreIssue[];
    error?: string;
  };
  // The deployed site has no recognition server (it runs with `npm run dev` / `preview`).
  if (res.status === 404 || res.status === 405) {
    throw new Error(tr("線上版還沒開放用 AI 直接辨識照片／PDF。"));
  }
  if (!res.ok || !body.text) throw new Error(body.error ?? tr("辨識失敗（{status}）", { status: res.status }));

  const issues = body.issues ?? [];
  cacheSet(hash, { text: body.text, issues });
  return {
    text: withIssueNotes(body.text, issues, tr("自動辨識：下列小節拍數不對，請對照原譜修正")),
    message: issues.length
      ? tr("辨識完成，有 {length} 個地方需要對照原譜確認", { length: issues.length })
      : tr("辨識完成。建議播放聽一次，再對照原譜檢查"),
  };
}

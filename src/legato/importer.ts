import { abcToLegato, isAbc } from './abc';
// Turn a dropped/selected file into Legato text: text files are read as-is,
// PDFs and images go to the server's recognizer.
import { checkScore, type ScoreIssue } from './validate';
import { isMusicXmlFile, musicXmlToLegato, readMusicXml } from './musicxml';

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
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

/** Put measures that need a human check at the top of the score as comments. */
export function withIssueNotes(text: string, issues: ScoreIssue[], header: string): string {
  if (issues.length === 0) return text;
  const notes = issues.map((i) => `//   ${i.voice ? `${i.voice}：` : ''}${i.message}`);
  return [`// ${header}`, ...notes, '', text].join('\n');
}

export async function importFile(file: File): Promise<ImportOutcome> {
  if (isText(file)) {
    const raw = await file.text();
    // Standard ABC (.abc files, or ABC saved as .txt) is converted to Legato.
    const text = isAbc(raw) ? abcToLegato(raw.slice(raw.search(/^\s*X:/m))) : raw;
    const issues = checkScore(text);
    return {
      text: withIssueNotes(text, issues, '匯入檢查：下列地方需要確認'),
      message: issues.length ? `已匯入，有 ${issues.length} 個地方需要確認` : '已匯入',
    };
  }

  if (await looksLikeMusicXml(file)) {
    const text = musicXmlToLegato(await readMusicXml(file), file.name.replace(/\.[^.]+$/, ''));
    const issues = checkScore(text);
    return {
      text: withIssueNotes(text, issues, 'MusicXML 匯入檢查：下列地方需要確認'),
      message: issues.length ? `已從 MusicXML 匯入，有 ${issues.length} 個地方需要確認` : '已從 MusicXML 匯入',
    };
  }

  if (!RECOGNIZABLE.includes(file.type)) {
    throw new Error('只能匯入文字檔（.txt）、MusicXML（.musicxml、.mxl、.xml）、PDF 或圖片（JPG、PNG、WebP）');
  }

  // The same file is never sent for recognition twice.
  const hash = await fileHash(file);
  const cached = cacheGet(hash);
  if (cached) {
    return {
      text: withIssueNotes(cached.text, cached.issues, '自動辨識：下列小節拍數不對，請對照原譜修正'),
      message: '這個檔案辨識過了，直接使用上次的結果（沒有再花費 token）',
    };
  }

  const res = await fetch('/api/recognize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, mediaType: file.type, data: await toBase64(file) }),
  }).catch(() => {
    throw new Error('連不到辨識服務。請確認是用 npm run dev 啟動的。');
  });

  const body = (await res.json().catch(() => ({}))) as {
    text?: string;
    issues?: ScoreIssue[];
    error?: string;
  };
  // The deployed site has no recognition server (it runs with `npm run dev` / `preview`).
  if (res.status === 404 || res.status === 405) {
    throw new Error('線上版還沒開放直接辨識照片／PDF。請改用譜庫裡的「用 ChatGPT／Gemini 轉換照片」。');
  }
  if (!res.ok || !body.text) throw new Error(body.error ?? `辨識失敗（${res.status}）`);

  const issues = body.issues ?? [];
  cacheSet(hash, { text: body.text, issues });
  return {
    text: withIssueNotes(body.text, issues, '自動辨識：下列小節拍數不對，請對照原譜修正'),
    message: issues.length
      ? `辨識完成，有 ${issues.length} 個地方需要對照原譜確認`
      : '辨識完成。建議播放聽一次，再對照原譜檢查',
  };
}

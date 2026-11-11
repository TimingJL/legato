import { t as tr } from '../i18n';
// PDF / image recognition on the Audiveris server (omr/): upload, wait in its queue,
// then fetch the MusicXML it produced. The job id is kept in localStorage so a
// reload picks the wait back up instead of uploading (and queueing) again.

/** The recognition server, e.g. https://1-2-3-4.sslip.io; empty when not configured. */
export const OMR_URL = (import.meta.env.VITE_OMR_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

const POLL_MS = 3000;
const PENDING_KEY = 'legato:omrJob';
// The server forgets finished jobs after an hour; don't try to resume older ones.
const PENDING_MAX_MS = 50 * 60_000;

interface JobStatus {
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  ahead: number;
  page: number;
  pages: number;
  eta: number;
  error?: string;
}

/** A recognition started on the server and not yet collected. */
export interface PendingJob {
  id: string;
  /** The uploaded file's name. */
  name: string;
  /** SHA-256 of the file, for the result cache. */
  hash: string;
  at: number;
}

export function pendingJob(): PendingJob | null {
  try {
    const job = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as PendingJob | null;
    if (job && Date.now() - job.at < PENDING_MAX_MS) return job;
  } catch {
    /* unreadable: treat as none */
  }
  clearPending();
  return null;
}

function savePending(job: PendingJob) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(job));
  } catch {
    /* storage unavailable: a reload just won't resume */
  }
}

function clearPending() {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? tr("辨識服務錯誤（{status}）", { status: res.status }));
  return body;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });
}

function minutes(seconds: number): string {
  return seconds < 60 ? tr("不到 1 分鐘") : tr(" {round} 分鐘", { round: Math.round(seconds / 60) });
}

/** The server takes PDF, JPG, PNG and HEIC; other images (WebP, GIF) are redrawn as PNG first. */
async function uploadable(file: File): Promise<Blob> {
  if (!/^image\/(webp|gif)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const g = canvas.getContext('2d')!;
  // Transparent pixels would turn black: put the score on white paper.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr("無法讀取這張圖片")))), 'image/png'),
  );
}

/** Upload a PDF or image and wait for it; `onProgress` gets a short status line. Resolves with the .mxl file. */
export async function recognizeScore(
  file: File,
  hash: string,
  onProgress: (text: string) => void,
  signal?: AbortSignal,
): Promise<File> {
  onProgress(tr("上傳中…"));
  const body = await uploadable(file);
  const res = await fetch(`${OMR_URL}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': body.type || 'application/octet-stream' },
    body,
    signal,
  }).catch((e) => {
    if (signal?.aborted) throw e;
    throw new Error(tr("連不到辨識伺服器，請稍後再試"));
  });
  const { id } = await json<{ id: string }>(res);
  const job = { id, name: file.name, hash, at: Date.now() };
  savePending(job);
  return waitForJob(job, onProgress, signal);
}

/** Wait for a job already on the server (also after a reload). Aborting cancels it there. */
export async function waitForJob(
  job: PendingJob,
  onProgress: (text: string) => void,
  signal?: AbortSignal,
): Promise<File> {
  const onAbort = () => {
    clearPending();
    // keepalive: the request still goes out if the page is closing.
    void fetch(`${OMR_URL}/jobs/${job.id}`, { method: 'DELETE', keepalive: true }).catch(() => {});
  };
  signal?.addEventListener('abort', onAbort);
  try {
    for (let first = true; ; first = false) {
      if (!first) await sleep(POLL_MS, signal);
      const res = await fetch(`${OMR_URL}/jobs/${job.id}`, { signal }).catch((e) => {
        if (signal?.aborted) throw e;
        return null; // a dropped connection while polling is not fatal: try again next round
      });
      if (!res) continue;
      if (res.status === 404) {
        clearPending();
        throw new Error(tr("辨識伺服器找不到這份工作（可能已經過期或伺服器重新啟動），請重新匯入"));
      }
      const s = await json<JobStatus>(res);
      if (s.state === 'failed' || s.state === 'cancelled') {
        clearPending();
        throw new Error(s.error ?? tr("辨識失敗"));
      }
      if (s.state === 'done') break;
      onProgress(
        s.state === 'queued'
          ? tr("排隊中，前面還有 {ahead} 份，大概還要{p1}…", { ahead: s.ahead, p1: minutes(s.eta) })
          : tr("辨識第 {max}／{pages} 頁，大概還要{p2}…", { max: Math.max(1, s.page), pages: s.pages, p2: minutes(s.eta) }),
      );
    }

    const out = await fetch(`${OMR_URL}/jobs/${job.id}/result`, { signal });
    if (!out.ok) await json(out);
    const file = new File([await out.blob()], job.name.replace(/\.[^.]+$/, '') + '.mxl', {
      type: 'application/vnd.recordare.musicxml',
    });
    clearPending();
    return file;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

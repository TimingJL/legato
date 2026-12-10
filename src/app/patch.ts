// Replacing or inserting measures from a re-import: reading the form, and describing the job.
import { t as tr } from '../i18n';

function wholeNumber(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

export function patchJob(
  mode: 'replace' | 'insert',
  fromRaw: string,
  toRaw: string,
  where: 'start' | 'before' | 'end',
  beforeRaw: string,
  total: number,
): { ok: true; job: PatchJob } | { ok: false; reason: string } {
  if (mode === 'replace') {
    const from = wholeNumber(fromRaw);
    const to = wholeNumber(toRaw);
    if (from === null || to === null) return { ok: false, reason: tr("請填要取代第幾小節到第幾小節。") };
    if (total < 1) return { ok: false, reason: tr("這份譜還沒有小節，可以改成插入。") };
    if (from < 1 || to > total) return { ok: false, reason: tr("這份譜只有 {total} 小節。", { total: total }) };
    if (to < from) return { ok: false, reason: tr("開始的小節要在結束的小節前面。") };
    return { ok: true, job: { mode: 'replace', from, to } };
  }
  if (where === 'start') return { ok: true, job: { mode: 'insert', at: 1, where } };
  if (where === 'end') return { ok: true, job: { mode: 'insert', at: total + 1, where } };
  const at = wholeNumber(beforeRaw);
  if (at === null) return { ok: false, reason: tr("請填要插在第幾小節之前。") };
  if (at < 1 || at > total + 1) return { ok: false, reason: tr("請填 1 到 {p0}。{p1} 就是最後面。", { p0: total + 1, p1: total + 1 }) };
  return { ok: true, job: { mode: 'insert', at, where } };
}

export type PatchJob =
  | { mode: 'replace'; from: number; to: number }
  | { mode: 'insert'; at: number; where: 'start' | 'before' | 'end' };

export type VoiceMapPrompt = {
  text: string;
  job: PatchJob;
  reason: string;
  base: { name: string; clef: string }[];
  incoming: { name: string; clef: string }[];
  mapping: number[];
};

const CLEF_LABEL: Record<string, string> = {
  treble: tr("高音譜號"),
  bass: tr("低音譜號"),
  alto: tr("中音譜號"),
  tenor: tr("次中音譜號"),
  'treble-8': tr("高音譜號（低八度）"),
  'bass-8': tr("低音譜號（低八度）"),
  perc: tr("打擊"),
};

export function clefLabel(clef: string): string {
  return CLEF_LABEL[clef] ?? clef;
}

export function patchWhere(job: PatchJob): string {
  if (job.mode === 'replace') {
    return tr("取代{p0}", { p0: job.from === job.to ? tr("第 {from} 小節", { from: job.from }) : tr("第 {from}–{to} 小節", { from: job.from, to: job.to }) });
  }
  if (job.where === 'start') return tr("插在最前面");
  if (job.where === 'end') return tr("插在最後面");
  return tr("插在第 {at} 小節之前", { at: job.at });
}

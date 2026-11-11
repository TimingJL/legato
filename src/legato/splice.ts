// Replace one span of an existing score with another score (a re-import of the
// bad pages). Voices pair up in page order. A different clef, or a melody that
// sits more than an octave away, refuses the splice so a mismatched scan is
// kept as its own score instead of overwriting the wrong part.
import { parseLegato, type Voice } from './format';
import { restsAt } from './beam';
import { fraction, lenMul, tokenize } from './tokens';
import { t as tr } from '../i18n';


export type SpliceResult =
  | { ok: true; src: string; brought: number }
  | { ok: false; reason: string; mappable?: boolean };

/** Patch voice index → score voice index. -1 leaves that imported voice out. */
export type VoiceMapping = number[];

export function scoreVoices(src: string): { name: string; clef: string }[] {
  return parseLegato(src).score.voices.map((v) => ({ name: v.name, clef: v.clef }));
}

interface Measure {
  body: string;
  bar: string;
  lyrics: string[];
}

const STEP: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const PER_LINE = 4;

export function spliceScore(
  baseSrc: string,
  patchSrc: string,
  from: number,
  to: number,
  mapping?: VoiceMapping | null,
): SpliceResult {
  if (mapping) return rewrite(baseSrc, patchSrc, { kind: 'replace', from, to }, mapping);
  const prepared = prepare(baseSrc, patchSrc);
  if (!prepared.ok) return prepared;
  const { baseMeasures, patchMeasures, prelude, heads, voices } = prepared;
  const brought = patchMeasures[0]?.length ?? 0;
  const total = baseMeasures[0].length;
  if (from < 1 || to < from || from > total) return { ok: false, reason: tr("選取的小節不在這份譜裡。") };
  if (to > total) return { ok: false, reason: tr("這份譜只有 {total} 小節。", { total: total }) };

  const blocks = voices.map((voice, i) => {
    const next = baseMeasures[i].slice();
    while (next.length < to) next.push(REST);
    next.splice(from - 1, to - from + 1, ...patchMeasures[i]);
    return renderVoice(heads[i] ?? `## ${voice.name}`, next);
  });
  return { ok: true, src: written(prelude, blocks), brought };
}

/** Insert the imported measures before `at` (1-based). `at === measureCount + 1` appends. */
export function insertScore(baseSrc: string, patchSrc: string, at: number, mapping?: VoiceMapping | null): SpliceResult {
  if (mapping) return rewrite(baseSrc, patchSrc, { kind: 'insert', at }, mapping);
  const prepared = prepare(baseSrc, patchSrc);
  if (!prepared.ok) return prepared;
  const { baseMeasures, patchMeasures, prelude, heads, voices } = prepared;
  const brought = patchMeasures[0]?.length ?? 0;
  const total = baseMeasures[0].length;
  if (at < 1 || at > total + 1) return { ok: false, reason: tr("插入的位置不在這份譜裡。") };

  const blocks = voices.map((voice, i) => {
    const next = baseMeasures[i].slice();
    while (next.length < at - 1) next.push(REST);
    next.splice(at - 1, 0, ...patchMeasures[i]);
    return renderVoice(heads[i] ?? `## ${voice.name}`, next);
  });
  return { ok: true, src: written(prelude, blocks), brought };
}

/** Remove an inclusive run of measures from every voice. */
export function deleteMeasures(src: string, from: number, to: number): SpliceResult {
  const score = parseLegato(src).score;
  if (score.voices.length === 0) return { ok: false, reason: tr("這份譜還沒有聲部。") };
  const lists = score.voices.map(measuresOf);
  const total = Math.max(...lists.map((list) => list.length));
  if (from < 1 || to < from || from > total) return { ok: false, reason: tr("選取的小節不在這份譜裡。") };
  const end = Math.min(to, total);
  const prelude = preludeOf(src);
  const heads = headLines(src);
  const nexts = score.voices.map((_, i) => {
    const next = lists[i].slice();
    const start = from - 1;
    if (start < next.length) next.splice(start, end - start);
    return next;
  });
  // A voice that lost every bar, while others still have music, keeps one rest
  // so that staff does not disappear. Clearing the whole score leaves it empty.
  const anyLeft = nexts.some((list) => list.length > 0);
  const blocks = score.voices.map((voice, i) => {
    const next = nexts[i];
    if (!next.length && anyLeft) next.push({ ...REST });
    return renderVoice(heads[i] ?? `## ${voice.name}`, next);
  });
  return { ok: true, src: written(prelude, blocks), brought: end - from + 1 };
}

/** Apply an explicit voice mapping. Unmapped score voices keep their notes, padded or trimmed so the bars still line up. */
function rewrite(
  baseSrc: string,
  patchSrc: string,
  place: { kind: 'replace'; from: number; to: number } | { kind: 'insert'; at: number },
  mapping: VoiceMapping,
): SpliceResult {
  const base = parseLegato(baseSrc);
  const patch = parseLegato(patchSrc);
  if (base.score.voices.length === 0) return { ok: false, reason: tr("這份譜還沒有聲部。") };
  if (patch.score.voices.length === 0) return { ok: false, reason: tr("匯入的內容裡沒有聲部。") };
  if (mapping.length !== patch.score.voices.length) return { ok: false, reason: tr("聲部對應不完整。") };
  const used = new Set<number>();
  for (const target of mapping) {
    if (target === -1) continue;
    if (!Number.isInteger(target) || target < 0 || target >= base.score.voices.length || used.has(target)) {
      return { ok: false, reason: tr("同一個聲部不能對到兩次。") };
    }
    used.add(target);
  }
  if (used.size === 0) return { ok: false, reason: tr("請至少對上一個聲部。") };

  const baseMeasures = base.score.voices.map(measuresOf);
  const patchMeasures = patch.score.voices.map(measuresOf);
  const brought = Math.max(...mapping.map((target, i) => (target < 0 ? 0 : patchMeasures[i].length)));
  if (brought < 1) return { ok: false, reason: tr("對上的聲部裡沒有小節。") };
  const unit = fraction(base.score.unit);
  const full = fraction(base.score.meter) || 1;
  const slots = Array.from({ length: brought }, (_, i) => {
    let longest = 0;
    mapping.forEach((target, voice) => {
      if (target < 0) return;
      const measure = patchMeasures[voice][i];
      if (measure) longest = Math.max(longest, bodyLength(measure.body, unit));
    });
    return barRest(longest > 1e-9 ? longest : full, base.score.meter, unit);
  });
  const gap = barRest(full, base.score.meter, unit);
  const total = baseMeasures[0].length;
  if (place.kind === 'replace') {
    if (place.from < 1 || place.to < place.from || place.from > total) return { ok: false, reason: tr("選取的小節不在這份譜裡。") };
    if (place.to > total) return { ok: false, reason: tr("這份譜只有 {total} 小節。", { total: total }) };
  } else if (place.at < 1 || place.at > total + 1) {
    return { ok: false, reason: tr("插入的位置不在這份譜裡。") };
  }

  const heads = headLines(baseSrc);
  const blocks = base.score.voices.map((voice, i) => {
    const next = baseMeasures[i].slice();
    const patchIndex = mapping.indexOf(i);
    const incoming = patchIndex < 0 ? null : fit(patchMeasures[patchIndex], slots);
    if (place.kind === 'replace') {
      while (next.length < place.to) next.push(gap);
      const kept = fit(next.slice(place.from - 1, place.to), slots);
      next.splice(place.from - 1, place.to - place.from + 1, ...(incoming ?? kept));
    } else {
      while (next.length < place.at - 1) next.push(gap);
      next.splice(place.at - 1, 0, ...(incoming ?? slots));
    }
    return renderVoice(heads[i] ?? `## ${voice.name}`, next);
  });
  return { ok: true, src: written(preludeOf(baseSrc), blocks), brought };
}

function fit(measures: Measure[], pads: Measure[]): Measure[] {
  const out = measures.slice(0, pads.length);
  for (let i = out.length; i < pads.length; i++) out.push(pads[i]);
  return out;
}

/** How long a measure's notes are, in whole notes, once the score's unit is applied. */
function bodyLength(body: string, unit: number): number {
  let len = 0;
  let tupletLeft = 0;
  let tupletMul = 1;
  for (const t of tokenize(body)) {
    if (t.kind === 'tuplet' && t.p) {
      tupletLeft = t.p;
      tupletMul = t.p === 3 ? 2 / 3 : t.p === 2 ? 3 / 2 : 1;
      continue;
    }
    if (t.kind !== 'note' && t.kind !== 'rest' && t.kind !== 'chord') continue;
    let mul = lenMul(t.len);
    if (t.kind === 'chord') {
      const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
      if (first) mul *= lenMul(first.len);
    }
    len += mul * unit * (tupletLeft > 0 ? tupletMul : 1);
    if (tupletLeft > 0) tupletLeft--;
  }
  return len;
}

function barRest(whole: number, meter: string, unit: number): Measure {
  const tokens = restsAt(0, whole, meter, unit);
  return { body: tokens.join(' ') || 'z', bar: '|', lyrics: [] };
}

const REST: Measure = { body: 'z', bar: '|', lyrics: [] };

function prepare(baseSrc: string, patchSrc: string):
  | { ok: false; reason: string; mappable?: boolean }
  | {
      ok: true;
      voices: Voice[];
      baseMeasures: Measure[][];
      patchMeasures: Measure[][];
      prelude: string;
      heads: string[];
    } {
  const base = parseLegato(baseSrc);
  const patch = parseLegato(patchSrc);
  if (base.score.voices.length === 0) return { ok: false, reason: tr("這份譜還沒有聲部。") };
  if (patch.score.voices.length === 0) return { ok: false, reason: tr("匯入的內容裡沒有聲部。") };
  if (base.score.voices.length !== patch.score.voices.length) {
    return {
      ok: false,
      mappable: true,
      reason: tr("聲部數量不一樣（這份 {length} 部，匯入 {length2} 部）。", { length: base.score.voices.length, length2: patch.score.voices.length }),
    };
  }
  for (let i = 0; i < base.score.voices.length; i++) {
    const reason = mismatch(base.score.voices[i], patch.score.voices[i]);
    if (reason) return { ok: false, mappable: true, reason };
  }
  const patchMeasures = patch.score.voices.map(measuresOf);
  if ((patchMeasures[0]?.length ?? 0) === 0) return { ok: false, reason: tr("匯入的內容裡沒有小節。") };
  return {
    ok: true,
    voices: base.score.voices,
    baseMeasures: base.score.voices.map(measuresOf),
    patchMeasures,
    prelude: preludeOf(baseSrc),
    heads: headLines(baseSrc),
  };
}

function written(prelude: string, blocks: string[]): string {
  return `${prelude ? `${prelude}\n\n` : ''}${blocks.join('\n\n')}\n`;
}

/** Put several imports one after another. Each file is the next page, in the order given. */
export function joinScores(sources: string[]): SpliceResult {
  if (sources.length === 0) return { ok: false, reason: tr("沒有匯入內容。") };
  if (sources.length === 1) {
    const n = parseLegato(sources[0]).score.voices[0];
    return { ok: true, src: sources[0], brought: n ? measuresOf(n).length : 0 };
  }
  let voices = parseLegato(sources[0]).score.voices;
  if (voices.length === 0) return { ok: false, reason: tr("第 1 個檔案裡沒有聲部。") };
  let measures = voices.map(measuresOf);
  const comments = commentLines(sources[0]);
  for (let n = 1; n < sources.length; n++) {
    const extra = parseLegato(sources[n]).score.voices;
    const label = tr("第 {p0} 個檔案", { p0: n + 1 });
    if (extra.length === 0) return { ok: false, reason: tr("{label}裡沒有聲部。", { label: label }) };
    if (extra.length !== voices.length) {
      return { ok: false, reason: tr("{label}的聲部數量不一樣（前面 {length} 部，這個 {length2} 部）。", { label: label, length: voices.length, length2: extra.length }) };
    }
    for (let i = 0; i < voices.length; i++) {
      const reason = mismatch(voices[i], extra[i]);
      if (reason) return { ok: false, reason: `${label}：${reason}` };
    }
    const added = extra.map(measuresOf);
    if ((added[0]?.length ?? 0) === 0) return { ok: false, reason: tr("{label}裡沒有小節。", { label: label }) };
    measures = measures.map((list, i) => [...list, ...added[i]]);
    for (const line of commentLines(sources[n])) {
      if (!comments.includes(line)) comments.push(line);
    }
    voices = extra;
  }
  const prelude = [preludeOf(sources[0]), ...comments.filter((line) => !preludeOf(sources[0]).includes(line))]
    .filter(Boolean)
    .join('\n');
  const heads = headLines(sources[0]);
  const blocks = voices.map((voice, i) => renderVoice(heads[i] ?? `## ${voice.name}`, measures[i]));
  return {
    ok: true,
    src: `${prelude ? `${prelude}\n\n` : ''}${blocks.join('\n\n')}\n`,
    brought: measures[0]?.length ?? 0,
  };
}

function mismatch(base: Voice, patch: Voice): string | null {
  if (base.clef !== patch.clef) {
    return tr("「{name}」和匯入的「{name2}」譜號不一樣，沒有換。", { name: base.name, name2: patch.name });
  }
  const a = median(base);
  const b = median(patch);
  if (a !== null && b !== null && Math.abs(a - b) > 8) {
    return tr("「{name}」和匯入的「{name2}」音高差太多，沒有換。", { name: base.name, name2: patch.name });
  }
  return null;
}

function median(voice: Voice): number | null {
  const pitches: number[] = [];
  for (const line of voice.lines) {
    if (line.startsWith('w:')) continue;
    for (const t of tokenize(line)) {
      if (t.kind === 'note') pitches.push(pitch(t.letter, t.oct));
    }
  }
  if (!pitches.length) return null;
  pitches.sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)];
}

function pitch(letter: string, oct: string): number {
  let o = letter === letter.toLowerCase() ? 1 : 0;
  for (const c of oct) {
    if (c === "'") o++;
    else if (c === ',') o--;
  }
  return o * 7 + (STEP[letter.toUpperCase()] ?? 0);
}

function measuresOf(voice: Voice): Measure[] {
  const out: Measure[] = [];
  let batch: Measure[] = [];
  for (const line of voice.lines) {
    if (line.startsWith('w:')) {
      assignLyrics(batch, line.slice(2).trim().split(/\s+/).filter(Boolean));
      continue;
    }
    batch = splitMusic(line);
    out.push(...batch);
  }
  return out;
}

function splitMusic(line: string): Measure[] {
  const measures: Measure[] = [];
  let start = 0;
  for (const t of tokenize(line)) {
    if (t.kind !== 'bar') continue;
    measures.push({ body: line.slice(start, t.start).trim(), bar: t.bar || '|', lyrics: [] });
    start = t.end;
  }
  const tail = line.slice(start).trim();
  if (tail) measures.push({ body: tail, bar: '|', lyrics: [] });
  return measures;
}

/** One lyric token per note or chord. Leftover tokens stay on the line's last measure. */
function assignLyrics(measures: Measure[], tokens: string[]) {
  let i = 0;
  for (const m of measures) {
    const n = tokenize(m.body).filter((t) => t.kind === 'note' || t.kind === 'chord').length;
    m.lyrics = tokens.slice(i, i + n);
    i += n;
  }
  if (i < tokens.length && measures.length) measures[measures.length - 1].lyrics.push(...tokens.slice(i));
}

function renderVoice(header: string, measures: Measure[]): string {
  const lines = [header];
  for (let i = 0; i < measures.length; i += PER_LINE) {
    const chunk = measures.slice(i, i + PER_LINE);
    lines.push(chunk.map((m) => (m.body ? `${m.body} ${m.bar}` : m.bar)).join(' '));
    const lyrics = chunk.flatMap((m) => m.lyrics);
    if (lyrics.length) lines.push(`> ${lyrics.join(' ')}`);
  }
  return lines.join('\n');
}

function preludeOf(src: string): string {
  const lines = src.split('\n');
  const first = lines.findIndex((l) => l.trim().startsWith('## '));
  return (first < 0 ? src : lines.slice(0, first).join('\n')).replace(/\s*$/, '');
}

function commentLines(src: string): string[] {
  return preludeOf(src)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().startsWith('//'));
}

function headLines(src: string): string[] {
  return src
    .split('\n')
    .filter((l) => l.trim().startsWith('## '))
    .map((l) => l.trimEnd());
}

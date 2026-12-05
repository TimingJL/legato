// Legato text format (v0) → ABC notation.
//
//   # Title
//   composer: Beethoven
//   key: C          meter: 4/4       tempo: 100      transpose: 0
//
//   ## Soprano {instrument: choir}
//   E E F G | G F E D |
//   > Freu-de schö-ner Göt-ter-fun-ken
//
// - Header lines are `name: value` before the first voice.
// - `## Name {clef: bass, instrument: trumpet, in: Bb}` starts a voice.
//   `in:` marks a transposing instrument; its part is shown at written pitch.
// - Note lines use ABC note syntax; the default note length is a quarter note.
// - `> ...` is a lyric line for the music line above it.
// - `//` starts a comment.
import abcjs from 'abcjs';
import { DEFAULT_INSTRUMENT, findInstrument } from './instruments';
import { findTransposition } from './transpositions';
import { isDrums, percmapDirectives } from './drums';
import { beamVoice } from './beam';
import { tokenize } from './tokens';
import { t as tr } from '../i18n';


export interface Voice {
  name: string;
  clef: string;
  instrument: string;
  /** Transposing-instrument id from transpositions.ts, e.g. 'Bb'. */
  transposition: string;
  lines: string[];
  /** Offset in the source of each entry in `lines` (-1 for lyric lines). */
  sources?: number[];
}

export interface Score {
  title: string;
  meta: Record<string, string>;
  key: string;
  meter: string;
  tempo: number;
  unit: string;
  transpose: number;
  voices: Voice[];
}

export interface ParseResult {
  score: Score;
  abc: string;
  /** Per voice: semitones the displayed part is above concert pitch. */
  writtenOffsets: number[];
  /** Where each note line of the source landed in `abc`, for mapping clicks back. */
  lineMap: LineRef[];
  errors: string[];
}

export interface LineRef {
  voice: number;
  abcStart: number;
  abcText: string;
  srcStart: number;
  srcText: string;
}

export type BarNumbers = 'every' | 'line' | 'none';

export interface RenderOptions {
  /** Show every part at concert pitch, ignoring `in:`. */
  concert?: boolean;
  /** Where to print measure numbers. Defaults to every measure. */
  barNumbers?: BarNumbers;
  /** Semitones to move every pitched part by in the ABC itself (for export). */
  shift?: number;
  /** Voice indexes to draw, in this order. Omit to draw the whole score. */
  voices?: number[];
}

const CLEFS = new Set(['treble', 'bass', 'alto', 'tenor', 'treble-8', 'bass-8', 'perc']);

/** Cut at `//`, but not inside quoted text (`"^//"` is a mark, not a comment). */
function stripComment(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (!quoted && line[i] === '/' && line[i + 1] === '/') return line.slice(0, i);
  }
  return line;
}

export function parseLegato(src: string, opts: RenderOptions = {}): ParseResult {
  const errors: string[] = [];
  const score: Score = {
    title: '',
    meta: {},
    key: 'C',
    meter: '4/4',
    tempo: 100,
    unit: '1/4',
    transpose: 0,
    voices: [],
  };

  let current: Voice | null = null;
  let offset = 0;
  src.split('\n').forEach((rawLine, idx) => {
    const lineStart = offset;
    offset += rawLine.length + 1;
    const raw = rawLine.replace(/\r$/, '');
    const lineNo = idx + 1;
    const code = stripComment(raw);
    const line = code.trim();
    const contentStart = lineStart + (code.length - code.trimStart().length);
    if (!line) return;

    if (line.startsWith('## ')) {
      const m = line.slice(3).match(/^(.*?)\s*(?:\{(.*)\})?\s*$/);
      const name = (m?.[1] ?? '').trim() || tr("聲部 {p0}", { p0: score.voices.length + 1 });
      const voice: Voice = {
        name,
        clef: 'treble',
        instrument: DEFAULT_INSTRUMENT,
        transposition: 'C',
        lines: [],
        sources: [],
      };
      for (const pair of (m?.[2] ?? '').split(',')) {
        if (!pair.trim()) continue;
        const [k, ...rest] = pair.split(':');
        const key = k.trim().toLowerCase();
        const val = rest.join(':').trim();
        if (key === 'clef') {
          if (CLEFS.has(val)) voice.clef = val;
          else errors.push(tr("第 {lineNo} 行：不認得的譜號「{val}」", { lineNo: lineNo, val: val }));
        } else if (key === 'instrument') {
          const inst = findInstrument(val);
          if (inst) voice.instrument = inst.id;
          else errors.push(tr("第 {lineNo} 行：不認得的樂器「{val}」", { lineNo: lineNo, val: val }));
        } else if (key === 'in') {
          const t = findTransposition(val);
          if (t) voice.transposition = t.id;
          else errors.push(tr("第 {lineNo} 行：不認得的樂器調「{val}」", { lineNo: lineNo, val: val }));
        } else {
          errors.push(tr("第 {lineNo} 行：不認得的聲部設定「{key}」", { lineNo: lineNo, key: key }));
        }
      }
      // A drum kit always reads a percussion staff and never transposes.
      if (isDrums(voice.instrument)) {
        voice.clef = 'perc';
        voice.transposition = 'C';
      }
      score.voices.push(voice);
      current = voice;
      return;
    }

    if (line.startsWith('# ')) {
      score.title = line.slice(2).trim();
      return;
    }

    if (!current) {
      const m = line.match(/^([A-Za-z]+)\s*:\s*(.*)$/);
      if (!m) {
        errors.push(tr("第 {lineNo} 行：聲部（## 名稱）之前只能寫標頭設定", { lineNo: lineNo }));
        return;
      }
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      switch (key) {
        case 'key': score.key = val; break;
        case 'meter': case 'time': score.meter = val; break;
        case 'unit': score.unit = val; break;
        case 'tempo': {
          const n = Number(val);
          if (Number.isFinite(n) && n > 0) score.tempo = n;
          else errors.push(tr("第 {lineNo} 行：速度要是正數", { lineNo: lineNo }));
          break;
        }
        case 'transpose': {
          const n = Number(val);
          if (Number.isInteger(n)) score.transpose = n;
          else errors.push(tr("第 {lineNo} 行：轉調要是整數（半音數）", { lineNo: lineNo }));
          break;
        }
        default: score.meta[key] = val;
      }
      return;
    }

    const voice: Voice = current;
    if (line.startsWith('>')) {
      // A second (third…) lyric line: the one above must reach the last note,
      // or abcjs carries this line's first words into the line above's empty spots.
      padLyricAbove(voice.lines);
      voice.lines.push(`w: ${line.slice(1).trim()}`);
      voice.sources?.push(-1);
    } else {
      voice.lines.push(line);
      voice.sources?.push(contentStart);
    }
  });

  if (score.voices.length === 0) errors.push(tr("還沒有任何聲部，用「## 名稱」開始一個聲部"));

  const { abc, writtenOffsets, lineMap } = toAbc(score, opts, errors);
  return { score, abc, writtenOffsets, lineMap, errors };
}

/** Transpose one voice's ABC lines; returns the new key and lines. */
function transposeVoice(score: Score, voice: Voice, semitones: number) {
  const single = [`X:1`, `M:${score.meter}`, `L:${score.unit}`, `K:${score.key}`, ...voice.lines].join('\n') + '\n';
  const tune = abcjs.parseOnly(single);
  const out = abcjs.strTranspose(single, tune, semitones).split('\n');
  const k = out.findIndex((l) => l.startsWith('K:'));
  return { key: out[k].slice(2).trim(), lines: out.slice(k + 1).filter((l) => l.trim() !== '') };
}

function q(s: string): string {
  return s.replace(/"/g, "'");
}

export function toAbc(
  score: Score,
  opts: RenderOptions = {},
  errors: string[] = [],
): { abc: string; writtenOffsets: number[]; lineMap: LineRef[] } {
  const writtenOffsets = score.voices.map((v) =>
    opts.concert ? 0 : (findTransposition(v.transposition)?.semitones ?? 0),
  );
  const picked = (opts.voices ?? score.voices.map((_, i) => i)).filter(
    (i, n, all) => Number.isInteger(i) && i >= 0 && i < score.voices.length && all.indexOf(i) === n,
  );
  // An empty pick still draws everything, so a stale part never produces a blank page.
  const draw = picked.length > 0 ? picked : score.voices.map((_, i) => i);
  const out: string[] = ['X:1'];
  if (score.title) out.push(`T:${score.title}`);
  if (score.meta.composer) out.push(`C:${score.meta.composer}`);
  if (score.meta.arranger) out.push(tr("C:編曲 {arranger}", { arranger: score.meta.arranger }));
  if (score.meta.lyricist) out.push(`A:${score.meta.lyricist}`);
  out.push(`M:${score.meter}`, `L:${score.unit}`, `Q:1/4=${score.tempo}`);
  // Composer / lyricist line: smaller than abcjs's default 14pt so it doesn't compete with the title.
  out.push('%%composerfont * 11');
  const bars = opts.barNumbers ?? 'every';
  if (bars !== 'none') out.push(`%%barnumbers ${bars === 'every' ? 1 : 0}`);
  // Drum parts: where each drum sits on the staff, its notehead and its MIDI sound.
  if (draw.some((i) => isDrums(score.voices[i].instrument))) out.push(...percmapDirectives());
  if (draw.length > 1) {
    out.push(`%%score [${draw.map((i) => `v${i + 1}`).join(' ')}]`);
  }
  out.push(`K:${score.key}`);
  draw.forEach((i) => {
    const v = score.voices[i];
    const t = findTransposition(v.transposition);
    const name = writtenOffsets[i] && t ? `${v.name} (${t.short})` : v.name;
    out.push(`V:v${i + 1} clef=${v.clef} name="${q(name)}" snm="${q(v.name.slice(0, 2))}"`);
  });
  // Output line index -> the source line it came from.
  const pending: { out: number; voice: number; srcStart: number; srcText: string }[] = [];
  const pushVoiceLines = (i: number, v: Voice, raw: string[]) => {
    const mapped = raw.length === v.lines.length;
    // Beams follow the beat, whatever spacing the text uses (see beam.ts).
    const lines = beamVoice(raw, score.meter, score.unit);
    lines.forEach((l, k) => {
      const s = v.sources?.[k] ?? -1;
      if (mapped && s >= 0) pending.push({ out: out.length, voice: i, srcStart: s, srcText: v.lines[k] });
      out.push(l);
    });
  };
  draw.forEach((i) => {
    const v = score.voices[i];
    out.push(`[V:v${i + 1}]`);
    if (isDrums(v.instrument)) {
      // No key signature on a drum staff; play on the MIDI drum channel.
      out.push('[K:none clef=perc]', '%%MIDI channel 10');
      pushVoiceLines(i, v, v.lines);
      return;
    }
    const semitones = writtenOffsets[i] + (opts.shift ?? 0);
    if (semitones) {
      try {
        const t = transposeVoice(score, v, semitones);
        out.push(`[K:${t.key}]`);
        pushVoiceLines(i, v, t.lines);
        return;
      } catch {
        errors.push(tr("「{name}」轉成移調樂器譜時失敗，先顯示實際音高", { name: v.name }));
        writtenOffsets[i] = 0;
      }
    }
    pushVoiceLines(i, v, v.lines);
  });
  const starts: number[] = [];
  let pos = 0;
  for (const l of out) {
    starts.push(pos);
    pos += l.length + 1;
  }
  const lineMap = pending.map((p) => ({
    voice: p.voice,
    abcStart: starts[p.out],
    abcText: out[p.out],
    srcStart: p.srcStart,
    srcText: p.srcText,
  }));
  return { abc: out.join('\n') + '\n', writtenOffsets, lineMap };
}

/** Return the source with voice #`index`'s attribute `attr` set (or removed when value is null). */
export function setVoiceAttr(src: string, index: number, attr: string, value: string | null): string {
  const lines = src.split('\n');
  let n = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('## ')) continue;
    if (++n !== index) continue;
    const m = lines[i].match(/^(\s*##\s+.*?)\s*(?:\{(.*)\})?\s*$/);
    if (!m) return src;
    const re = new RegExp(`^${attr}\\s*:`, 'i');
    const attrs = (m[2] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !re.test(s));
    if (value !== null) attrs.push(`${attr}: ${value}`);
    lines[i] = attrs.length ? `${m[1]} {${attrs.join(', ')}}` : m[1];
    return lines.join('\n');
  }
  return src;
}

/** Return the source with its `transpose:` header set to `value`. */
export function setTranspose(src: string, value: number): string {
  const lines = src.split('\n');
  const firstVoice = lines.findIndex((l) => l.trim().startsWith('## '));
  const headerEnd = firstVoice < 0 ? lines.length : firstVoice;
  const idx = lines.slice(0, headerEnd).findIndex((l) => /^\s*transpose\s*:/i.test(l));
  const entry = `transpose: ${value}`;
  if (idx >= 0) {
    if (value === 0) lines.splice(idx, 1);
    else lines[idx] = entry;
  } else if (value !== 0) {
    // Insert after the last header line that is a `name: value` setting.
    let at = 0;
    for (let i = 0; i < headerEnd; i++) if (/^\s*[A-Za-z]+\s*:/.test(lines[i]) || lines[i].startsWith('# ')) at = i + 1;
    lines.splice(at, 0, entry);
  }
  return lines.join('\n');
}

/** Return the source without voice #`index` (its header, notes and lyrics). */
export function removeVoice(src: string, index: number): string {
  const lines = src.split('\n');
  const heads: number[] = [];
  lines.forEach((l, i) => l.trim().startsWith('## ') && heads.push(i));
  if (index < 0 || index >= heads.length) return src;
  const from = heads[index];
  const to = heads[index + 1] ?? lines.length;
  // Keep the comment/blank lines that belong to the next voice; drop trailing blanks of this one.
  const kept = [...lines.slice(0, from), ...lines.slice(to)];
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
}

/**
 * Return the source with one header field set: `title` is the `# ` line, any
 * other name is a `name: value` line. An empty value removes the line.
 */
export function setHeaderField(src: string, field: string, value: string): string {
  const clean = value.replace(/\n/g, ' ').trim();
  const lines = src.split('\n');
  let end = lines.findIndex((l) => l.trim().startsWith('## '));
  if (end < 0) end = lines.length;
  const isTitle = field === 'title';
  const matches = (l: string) =>
    isTitle ? /^\s*#\s/.test(l) : new RegExp(`^\\s*${field}\\s*:`, 'i').test(l);
  const at = lines.slice(0, end).findIndex(matches);
  const line = isTitle ? `# ${clean}` : `${field}: ${clean}`;
  if (at >= 0) {
    if (clean) lines[at] = line;
    else lines.splice(at, 1);
    return lines.join('\n');
  }
  if (!clean) return src;
  // New lines go below the import notes (`//`) at the top; fields below the title.
  const title = lines.slice(0, end).findIndex((l) => /^\s*#\s/.test(l));
  let insert = title >= 0 && !isTitle ? title + 1 : 0;
  if (insert === 0) while (insert < end && /^\s*(\/\/.*)?$/.test(lines[insert])) insert++;
  lines.splice(insert, 0, line);
  return lines.join('\n');
}

/** Return the source with voice #`index` renamed (its `{...}` settings kept). */
export function renameVoice(src: string, index: number, name: string): string {
  const clean = name.replace(/[{}\n]/g, '').trim();
  if (!clean) return src;
  const lines = src.split('\n');
  let n = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('## ')) continue;
    if (++n !== index) continue;
    const m = lines[i].match(/^(\s*##\s+)(.*?)(\s*\{.*\})?\s*$/);
    if (!m) return src;
    lines[i] = `${m[1]}${clean}${m[3] ?? ''}`;
    return lines.join('\n');
  }
  return src;
}

/** Return the source with voice #`index` swapped with its neighbour (`dir` = -1 up, +1 down). */
export function moveVoice(src: string, index: number, dir: 1 | -1): string {
  const lines = src.split('\n');
  const heads: number[] = [];
  lines.forEach((l, i) => l.trim().startsWith('## ') && heads.push(i));
  const other = index + dir;
  if (index < 0 || index >= heads.length || other < 0 || other >= heads.length) return src;
  const blocks = heads.map((h, k) => {
    const block = lines.slice(h, heads[k + 1] ?? lines.length);
    while (block.length > 1 && !block[block.length - 1].trim()) block.pop();
    return block.join('\n');
  });
  [blocks[index], blocks[other]] = [blocks[other], blocks[index]];
  const head = lines.slice(0, heads[0]).join('\n').replace(/\s*$/, '');
  return `${head ? `${head}\n\n` : ''}${blocks.join('\n\n')}\n`;
}

/**
 * Return the source with voice #`index` copied (notes, lyrics, settings) right
 * after it, named `name`.
 */
export function duplicateVoice(src: string, index: number, name: string): string {
  const lines = src.split('\n');
  const heads: number[] = [];
  lines.forEach((l, i) => l.trim().startsWith('## ') && heads.push(i));
  if (index < 0 || index >= heads.length) return src;
  const from = heads[index];
  const to = heads[index + 1] ?? lines.length;
  const block = lines.slice(from, to);
  while (block.length > 1 && !block[block.length - 1].trim()) block.pop();
  const m = block[0].match(/^(\s*##\s+)(.*?)(\s*\{.*\})?\s*$/);
  const copy = [`${m?.[1] ?? '## '}${name.replace(/[{}\n]/g, '').trim()}${m?.[3] ?? ''}`, ...block.slice(1)];
  const before = lines.slice(0, from + block.length);
  const after = lines.slice(from + block.length);
  return [...before, '', ...copy, ...after].join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Syllable slots in a lyric line, counted the way abcjs splits it; null when it jumps bars with `|`. */
function lyricSlots(body: string): number | null {
  const plain = body.replace(/\\[-_*~|]/g, 'x');
  if (plain.includes('|')) return null;
  return (plain.match(/[^\s\-_*]+/g)?.length ?? 0) + (plain.match(/[_*]/g)?.length ?? 0);
}

/**
 * When a lyric line follows another one, pad the one above with `*` up to the
 * number of notes on its music line. Without this a short line 2 (Korean, say)
 * pulls the first words of line 3 into its empty spots.
 */
function padLyricAbove(lines: string[]) {
  const above = lines.length - 1;
  if (above < 0 || !lines[above].startsWith('w:')) return;
  let music = above;
  while (music >= 0 && lines[music].startsWith('w:')) music--;
  if (music < 0) return;
  const notes = tokenize(lines[music]).filter((t) => t.kind === 'note' || t.kind === 'chord').length;
  const body = lines[above].slice(2).trim();
  const have = lyricSlots(body);
  if (have === null || have >= notes) return;
  lines[above] = `w: ${[body, ...Array.from({ length: notes - have }, () => '*')].filter(Boolean).join(' ')}`;
}

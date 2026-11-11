// Tokenizer for ABC note lines, shared by the editor (edit.ts) and the
// score builder (format.ts, for beaming). No imports, so no cycles.

// ---------- Tokens ----------

export type TokKind = 'note' | 'rest' | 'chord' | 'bar' | 'tuplet' | 'space' | 'other';

export interface Tok {
  kind: TokKind;
  /** Offsets within the line: whole token, and the note itself after decorations. */
  start: number;
  end: number;
  core: number;
  prefix: string;
  acc: string;
  letter: string;
  oct: string;
  len: string;
  tie: boolean;
  /** Tuplet: number of notes it spans. */
  p?: number;
  /** Chord: the notes inside the brackets. */
  inner?: string;
  bar?: string;
}

const LEN = '[0-9]*\\/*[0-9]*';
const NOTE_RE = new RegExp(`^(\\^\\^|\\^|__|_|=)?([A-Ga-g])([,']*)(${LEN})(-?)`);
const REST_RE = new RegExp(`^([zxZ])(${LEN})`);
const CHORD_RE = new RegExp(`^\\[([^\\]:|0-9][^\\]:|]*)\\](${LEN})(-?)`);
const PREFIX_RE = /^(?:![^!\s]*!|\+[^+\s]*\+|"[^"]*"|[.~HLMOPSTuv])+/;
const BAR_RE = /^(?::*\[?\|+\]?:*|::+)\d*|^\[\d+/;

function blank(kind: TokKind, start: number, end: number): Tok {
  return { kind, start, end, core: start, prefix: '', acc: '', letter: '', oct: '', len: '', tie: false };
}

export function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\s+/))) {
      out.push(blank('space', i, i + m[0].length));
    } else if ((m = rest.match(/^\((\d+)(?::\d*){0,2}/))) {
      out.push({ ...blank('tuplet', i, i + m[0].length), p: Number(m[1]) });
    } else if ((m = rest.match(/^\[[A-Za-z]:[^\]]*\]/)) || (m = rest.match(/^\{[^}]*\}/))) {
      out.push(blank('other', i, i + m[0].length));
    } else if ((m = rest.match(BAR_RE)) && m[0]) {
      out.push({ ...blank('bar', i, i + m[0].length), bar: m[0] });
    } else {
      const prefix = rest.match(PREFIX_RE)?.[0] ?? '';
      const after = rest.slice(prefix.length);
      const core = i + prefix.length;
      let n: RegExpMatchArray | null;
      if ((n = after.match(NOTE_RE))) {
        out.push({
          kind: 'note', start: i, end: core + n[0].length, core, prefix,
          acc: n[1] ?? '', letter: n[2], oct: n[3], len: n[4], tie: n[5] === '-',
        });
      } else if ((n = after.match(REST_RE))) {
        out.push({ ...blank('rest', i, core + n[0].length), core, prefix, letter: n[1], len: n[2] });
      } else if ((n = after.match(CHORD_RE))) {
        out.push({ ...blank('chord', i, core + n[0].length), core, prefix, inner: n[1], len: n[2], tie: n[3] === '-' });
      } else if (prefix) {
        out.push(blank('other', i, core));
      } else {
        out.push(blank('other', i, i + 1));
      }
    }
    i = out[out.length - 1].end;
  }
  return out;
}

export const isMusic = (t: { kind: TokKind }) => t.kind === 'note' || t.kind === 'rest' || t.kind === 'chord';

/**
 * Drop a second copy of the same written pitch inside a chord.
 * Two noteheads on one pitch come from a recognition glitch: the staff shows
 * them side by side, and playback strikes that key twice.
 */
export function uniqueChord(inner: string): string {
  const seen = new Set<string>();
  let out = '';
  for (const t of tokenize(inner)) {
    if (t.kind === 'note') {
      const key = `${t.acc}|${t.letter}|${t.oct}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out += inner.slice(t.start, t.end);
  }
  return out.replace(/\s+/g, '');
}

// ---------- Durations ----------

/** ABC length suffix -> multiple of the unit note length. */
export function lenMul(s: string): number {
  if (!s) return 1;
  const m = s.match(/^(\d*)(\/*)(\d*)$/);
  if (!m) return 1;
  const num = m[1] ? Number(m[1]) : 1;
  if (!m[2]) return num;
  const den = m[3] ? Number(m[3]) * 2 ** (m[2].length - 1) : 2 ** m[2].length;
  return num / den;
}

/** Multiple of the unit note length -> ABC length suffix. */
export function lenStr(mul: number): string {
  for (let den = 1; den <= 64; den++) {
    const num = mul * den;
    if (Math.abs(num - Math.round(num)) > 1e-9) continue;
    const n = Math.round(num);
    if (den === 1) return n === 1 ? '' : String(n);
    if (n === 1) return den === 2 ? '/' : `/${den}`;
    return `${n}/${den}`;
  }
  return '';
}

export function fraction(s: string): number {
  if (s === 'C' || s === 'C|') return 1;
  const m = s.trim().match(/^(\d+)\/(\d+)$/);
  return m ? Number(m[1]) / Number(m[2]) : 1;
}


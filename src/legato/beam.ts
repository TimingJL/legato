// Engraving rules applied automatically, so the score reads the way musicians
// expect (after Elaine Gould, "Behind Bars"):
//
// - Beams group eighth notes and shorter by the beat: notes inside one beat are
//   joined, notes in different beats are not. Simple meters (2/4, 3/4, 4/4)
//   have quarter-note beats; compound meters (6/8, 9/8, 12/8) dotted-quarter beats.
// - Rests show the beat too: a gap is filled up to the next beat first, and
//   rests are only merged when they start on a beat they line up with. Simple
//   meters avoid dotted rests.
// - A completely empty measure is one rest the length of the measure; abcjs
//   draws that as a whole rest whatever the meter, as engravers do.
//
// In ABC, notes beam when nothing separates them and break at a space, so
// beaming is done by rewriting only the spaces between notes.
import { fraction, lenMul, lenStr, tokenize, uniqueChord, type Tok } from './tokens';

const EPS = 1e-9;
const TUPLET_Q: Record<number, number> = { 2: 3, 3: 2, 4: 3, 6: 2 };

/** Length of one beat (whole notes) for beaming and rests. */
export function beatOf(meter: string): number {
  const m = meter.trim().match(/^(\d+)\/(\d+)$/);
  if (!m) return 1 / 4; // C, C|
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (den === 8 && num % 3 === 0) return 3 / 8; // 3/8, 6/8, 9/8, 12/8
  if (den === 2) return 1 / 2;
  return 1 / 4;
}

const compound = (meter: string) => Math.abs(beatOf(meter) - 3 / 8) < EPS;
const multiple = (a: number, b: number) => Math.abs(a / b - Math.round(a / b)) < 1e-6;

/** Rests filling `len` whole notes starting `pos` into a measure, following the beat. */
export function restsAt(pos: number, len: number, meter: string, unit: number): string[] {
  const bar = fraction(meter);
  if (pos < EPS && Math.abs(len - bar) < EPS) return [`z${lenStr(bar / unit)}`];
  const beat = beatOf(meter);
  const sizes = compound(meter)
    ? [3 / 4, 3 / 8, 1 / 4, 3 / 16, 1 / 8, 1 / 16, 1 / 32]
    : [1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32];
  const out: string[] = [];
  let p = pos;
  let left = len;
  for (let guard = 0; left > EPS && guard < 64; guard++) {
    const intoBeat = p % beat;
    const onBeat = intoBeat < EPS || beat - intoBeat < EPS;
    const room = onBeat ? left : Math.min(left, beat - intoBeat);
    // Largest rest that fits and starts on a position it lines up with.
    const s =
      sizes.find((x) => x <= room + EPS && multiple(p, Math.min(x, beat)) && (x <= beat + EPS || multiple(p, x))) ??
      left;
    out.push(`z${lenStr(s / unit)}`);
    p += s;
    left -= s;
  }
  return out;
}

/** Chord text with a duplicated pitch removed. One pitch left is written as a note. */
function chordText(line: string, t: Tok): string {
  if (t.inner == null) return line.slice(t.start, t.end);
  const inner = uniqueChord(t.inner);
  const notes = tokenize(inner).filter((x) => x.kind === 'note');
  if (!notes.length) return line.slice(t.start, t.end);
  const head = line.slice(t.start, t.core);
  if (notes.length === 1) {
    const n = notes[0];
    const tie = t.tie || n.tie ? '-' : '';
    return `${head}${inner.slice(n.start, n.core)}${n.acc}${n.letter}${n.oct}${t.len}${tie}`;
  }
  return `${head}[${inner}]${t.len}${t.tie ? '-' : ''}`;
}

/** Length in whole notes of a note/rest/chord token, before tuplet scaling. */
function tokenLength(t: ReturnType<typeof tokenize>[number], unit: number, bar: number): number {
  if (t.kind === 'rest' && t.letter === 'Z') return bar * (t.len ? Number(t.len) || 1 : 1);
  let mul = lenMul(t.len);
  if (t.kind === 'chord') {
    const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
    if (first) mul *= lenMul(first.len);
  }
  return mul * unit;
}

/**
 * Re-space one voice's note lines so beams follow the beat. Lyric lines
 * (`w:`) and everything that isn't whitespace between two notes is untouched.
 */
export function beamVoice(lines: string[], meter: string, unitStr: string): string[] {
  const bar = fraction(meter);
  const unit = fraction(unitStr);
  const beat = beatOf(meter);
  let pos = 0; // position in the current measure
  let tupletLeft = 0;
  let tupletMul = 1;
  return lines.map((line) => {
    if (/^\s*w:/.test(line) || /^\s*%/.test(line) || /^\s*\[[A-Za-z]:[^\]]*\]\s*$/.test(line)) return line;
    let out = '';
    let space = '';
    // The beam group the previous note belongs to, if it touches the next token.
    let group: { start: number; beamable: boolean } | null = null;
    // Slur starts waiting to go in front of the next note: a slur says legato,
    // not where beams break, so it must not split a beam group.
    let opens = '';
    for (const t of tokenize(line)) {
      const text = t.kind === 'chord' ? chordText(line, t) : line.slice(t.start, t.end);
      if (t.kind === 'space') {
        space += text;
        continue;
      }
      if (t.kind === 'other' && text === '(') {
        opens += text;
        continue;
      }
      if (t.kind === 'other' && text === ')' && group) {
        out += text; // closes on the note before it, beam untouched
        continue;
      }
      if (t.kind === 'note' || t.kind === 'rest' || t.kind === 'chord') {
        let dur = tokenLength(t, unit, bar);
        if (tupletLeft > 0) {
          dur *= tupletMul;
          tupletLeft--;
        }
        const start = pos;
        const end = pos + dur;
        const beamable = t.kind !== 'rest' && dur < 1 / 4 - EPS;
        let sep = space;
        if (group) {
          const join: boolean =
            group.beamable && beamable && Math.floor(group.start / beat + EPS) === Math.floor((end - EPS) / beat);
          sep = join ? '' : space || ' ';
          group = join ? group : { start, beamable };
        } else {
          group = { start, beamable };
        }
        out += sep + opens + text;
        opens = '';
        pos = end;
      } else {
        if (opens) {
          out += (space || '') + opens;
          space = '';
          opens = '';
        }
        if (t.kind === 'bar') pos = 0;
        if (t.kind === 'tuplet') {
          tupletLeft = t.p ?? 3;
          tupletMul = (TUPLET_Q[tupletLeft] ?? 2) / tupletLeft;
          // The notes of a tuplet beam together; keep whatever came before it apart.
          out += (space || (out ? ' ' : '')) + text;
          space = '';
          group = null;
          continue;
        }
        group = null;
        out += space + text;
      }
      space = '';
    }
    return out + space + opens;
  });
}

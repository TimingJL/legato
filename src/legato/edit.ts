// Editing the score from the staff: every command is a small, local change to
// the Legato source text, so the text stays the single source of truth.
//
// A selection is { voice, at }: the voice index and the source offset where the
// selected note (or rest / chord) token starts.
import { parseLegato, type LineRef, type ParseResult } from './format';
import { fraction, isMusic, lenMul, lenStr, tokenize, type Tok, type TokKind } from './tokens';
import { restsAt } from './beam';
import { isDrums } from './drums';

export * from './tokens';

const TUPLET_Q: Record<number, number> = { 2: 3, 3: 2, 4: 3, 6: 2 };

// ---------- Pitch ----------

const LETTERS = 'CDEFGAB';
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const ACC_ALTER: Record<string, number> = { '^^': 2, '^': 1, '=': 0, '_': -1, __: -2 };
const ALTER_ACC: Record<number, string> = { 2: '^^', 1: '^', 0: '=', [-1]: '_', [-2]: '__' };

/** Diatonic step number: C4 (ABC `C`) = 28. */
export function diatonic(letter: string, oct: string): number {
  const base = letter === letter.toLowerCase() ? 5 : 4;
  let o = base;
  for (const c of oct) o += c === "'" ? 1 : -1;
  return LETTERS.indexOf(letter.toUpperCase()) + 7 * o;
}

export function spell(d: number): { letter: string; oct: string } {
  const o = Math.floor(d / 7);
  const l = LETTERS[d - 7 * o];
  if (o >= 5) return { letter: l.toLowerCase(), oct: "'".repeat(o - 5) };
  return { letter: l, oct: ','.repeat(4 - o) };
}

export const midiOf = (d: number, alter: number) => 12 * (Math.floor(d / 7) + 1) + LETTER_PC[d % 7] + alter;

const MAJOR_FIFTHS: Record<string, number> = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};
const MINOR_FIFTHS: Record<string, number> = {
  A: 0, E: 1, B: 2, 'F#': 3, 'C#': 4, 'G#': 5, 'D#': 6, 'A#': 7, D: -1, G: -2, C: -3, F: -4, Bb: -5, Eb: -6, Ab: -7,
};

export interface KeySig {
  /** Alteration per letter index (C=0 … B=6). */
  alters: number[];
  /** Letter index of 簡譜 "1" (the major tonic, or the relative major in minor). */
  doLetter: number;
}

export function keySig(key: string): KeySig {
  const m = key.trim().match(/^([A-Ga-g])([#b]?)\s*(m(?!aj)\w*)?/);
  if (!m) return { alters: [0, 0, 0, 0, 0, 0, 0], doLetter: 0 };
  const name = m[1].toUpperCase() + m[2];
  const minor = !!m[3];
  const fifths = (minor ? MINOR_FIFTHS : MAJOR_FIFTHS)[name] ?? 0;
  const alters = [0, 0, 0, 0, 0, 0, 0];
  const order = fifths > 0 ? 'FCGDAEB' : 'BEADGCF';
  for (let k = 0; k < Math.abs(fifths); k++) alters[LETTERS.indexOf(order[k])] = fifths > 0 ? 1 : -1;
  const tonic = LETTERS.indexOf(m[1].toUpperCase());
  return { alters, doLetter: minor ? (tonic + 2) % 7 : tonic };
}

// ---------- A voice as a token stream ----------

export interface VTok extends Tok {
  /** Absolute source offsets. */
  abs: number;
  absEnd: number;
  /** Which note line of the voice (0-based) and its source start. */
  line: number;
  lineStart: number;
  /** Timing in whole notes. */
  pos: number;
  dur: number;
  measure: number;
  /** Diatonic step of the (first) note, and its sounding alteration. */
  d?: number;
  alter?: number;
  /** The key in force here (the score's key, or the latest `[K:…]` before it). */
  key: KeySig;
  keyName: string;
}

/** The key named by an inline `[K:…]` field, or null if the token isn't one (or only changes the clef). */
const inlineKey = (text: string) => {
  const body = text.match(/^\[K:\s*([^\]]*)\]$/)?.[1];
  return body?.replace(/\b\w+\s*=\s*\S+/g, '').trim() || null;
};

export interface Ctx {
  key: KeySig;
  meter: number;
  /** The meter as written (e.g. "6/8"): needed to tell simple from compound time. */
  meterText: string;
  unit: number;
  /** Digits name fixed notes (1 = C … 7 = B) instead of degrees of the key. */
  fixedDo?: boolean;
}

export function contextOf(parsed: ParseResult): Ctx {
  return {
    key: keySig(parsed.score.key),
    meter: fraction(parsed.score.meter),
    meterText: parsed.score.meter,
    unit: fraction(parsed.score.unit),
  };
}

export interface VoiceLines {
  lines: { start: number; text: string }[];
}

export function voiceLines(parsed: ParseResult, v: number): VoiceLines['lines'] {
  const voice = parsed.score.voices[v];
  if (!voice) return [];
  const out: { start: number; text: string }[] = [];
  voice.lines.forEach((text, k) => {
    const s = voice.sources?.[k] ?? -1;
    if (s >= 0) out.push({ start: s, text });
  });
  return out;
}

export function voiceTokens(parsed: ParseResult, v: number, ctx: Ctx): VTok[] {
  const out: VTok[] = [];
  let pos = 0;
  let measure = 0;
  let inMeasure = false;
  let tupletLeft = 0;
  let tupletMul = 1;
  let barAcc = new Map<number, number>();
  let key = ctx.key;
  let keyName = parsed.score.key;
  voiceLines(parsed, v).forEach(({ start, text }, line) => {
    for (const t of tokenize(text)) {
      const named = t.kind === 'other' ? inlineKey(text.slice(t.start, t.end)) : null;
      if (named !== null) {
        key = keySig(named);
        keyName = named;
      }
      const vt: VTok = {
        ...t, abs: start + t.start, absEnd: start + t.end, line, lineStart: start, pos, dur: 0, measure, key, keyName,
      };
      if (t.kind === 'bar') {
        if (inMeasure) measure++;
        inMeasure = false;
        barAcc = new Map();
        vt.measure = measure;
      } else if (t.kind === 'tuplet') {
        tupletLeft = t.p ?? 3;
        tupletMul = (TUPLET_Q[tupletLeft] ?? 2) / tupletLeft;
      } else if (isMusic(t)) {
        let mul = lenMul(t.len);
        if (t.kind === 'chord') {
          const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
          if (first) {
            mul *= lenMul(first.len);
            vt.d = diatonic(first.letter, first.oct);
          }
        }
        if (t.kind === 'note') {
          const d = diatonic(t.letter, t.oct);
          vt.d = d;
          if (t.acc) barAcc.set(d, ACC_ALTER[t.acc]);
          vt.alter = barAcc.get(d) ?? key.alters[d % 7];
        }
        // `Z` is a whole-measure rest, whatever the meter.
        if (t.kind === 'rest' && t.letter === 'Z') mul = (t.len ? Number(t.len) || 1 : 1) * (ctx.meter / ctx.unit);
        if (tupletLeft > 0) {
          mul *= tupletMul;
          tupletLeft--;
        }
        vt.dur = mul * ctx.unit;
        pos += vt.dur;
        inMeasure = true;
      }
      out.push(vt);
    }
  });
  return out;
}

/** How full the measure is up to and including token `i`. */
function fillAt(toks: VTok[], i: number): number {
  let f = 0;
  for (let j = i; j >= 0 && toks[j].kind !== 'bar'; j--) f += toks[j].dur;
  return f;
}

// ---------- Mapping between the rendered score and the source ----------

// The score's ABC and the source differ in spacing (beams are re-spaced, and
// transposed parts are rewritten), so tokens are matched by their position
// among the non-space tokens of the line.
const solid = (text: string) => tokenize(text).filter((t) => t.kind !== 'space');

function tokenIndexAt(text: string, offset: number): { toks: Tok[]; i: number } {
  const toks = solid(text);
  // abcjs counts the space before a note as part of it (e.g. right after a bar
  // line), so a position inside whitespace means the token that follows.
  const i = toks.findIndex((t) => offset < t.end);
  return { toks, i };
}

/** abcjs character position -> source offset of the music token there. */
export function abcToSrc(lineMap: LineRef[], abcChar: number): { voice: number; at: number } | null {
  const ref = lineMap.find((r) => r.abcStart <= abcChar && abcChar < r.abcStart + r.abcText.length);
  if (!ref) return null;
  const a = tokenIndexAt(ref.abcText, abcChar - ref.abcStart);
  if (a.i < 0) return null;
  const s = solid(ref.srcText);
  if (s.length !== a.toks.length) return null;
  // abcjs counts a slur, a tie, or a mark in front of a note as part of that note.
  // Those are their own tokens here, so land on the note they belong to.
  let i = a.i;
  if (!isMusic(s[i])) {
    for (let k = i + 1; k < s.length && s[k].kind !== 'bar'; k++) {
      if (isMusic(s[k])) {
        i = k;
        break;
      }
    }
  }
  const t = s[i];
  return isMusic(t) ? { voice: ref.voice, at: ref.srcStart + t.start } : null;
}

/** Source offset of a music token -> abcjs character position of its note. */
export function srcToAbc(lineMap: LineRef[], at: number): number | null {
  const ref = lineMap.find((r) => r.srcStart <= at && at < r.srcStart + r.srcText.length);
  if (!ref) return null;
  const s = solid(ref.srcText);
  const i = s.findIndex((t) => t.start === at - ref.srcStart);
  if (i < 0) return null;
  const a = solid(ref.abcText);
  if (a.length !== s.length) return null;
  return ref.abcStart + a[i].core;
}

// ---------- Commands ----------

export interface Sel {
  voice: number;
  at: number;
  /** Cursor sits after this note (end of the voice): typing adds new notes. */
  after?: boolean;
}

export interface Edit {
  src: string;
  sel: Sel | null;
}

export interface Env {
  src: string;
  parsed: ParseResult;
  ctx: Ctx;
}

function splice(src: string, from: number, to: number, text: string) {
  return src.slice(0, from) + text + src.slice(to);
}

function find(env: Env, sel: Sel | null) {
  if (!sel) return null;
  const toks = voiceTokens(env.parsed, sel.voice, env.ctx);
  const i = toks.findIndex((t) => t.abs === sel.at && isMusic(t));
  return i < 0 ? null : { toks, i, t: toks[i] };
}

/** Is the selection still pointing at a note? */
export function validSel(env: Env, sel: Sel | null): boolean {
  return !!find(env, sel);
}

/** The last note of a voice: where typing continues by default. */
export function lastSel(env: Env, voice = 0): Sel | null {
  const t = [...voiceTokens(env.parsed, voice, env.ctx)].reverse().find(isMusic);
  return t ? { voice, at: t.abs } : null;
}

function rebuild(t: Tok, patch: Partial<Tok>): string {
  const n = { ...t, ...patch };
  const tie = n.tie ? '-' : '';
  if (n.kind === 'note') return `${n.prefix}${n.acc}${n.letter}${n.oct}${n.len}${tie}`;
  if (n.kind === 'rest') return `${n.prefix}${n.letter}${n.len}`;
  return `${n.prefix}[${n.inner}]${n.len}${tie}`;
}

function replaceTok(env: Env, sel: Sel, t: VTok, patch: Partial<Tok>): Edit {
  return { src: splice(env.src, t.abs, t.absEnd, rebuild(t, patch)), sel };
}

/** Default pitch when there is no neighbouring note: around the middle of the staff. */
function homeStep(parsed: ParseResult, voice: number): number {
  const clef = parsed.score.voices[voice]?.clef ?? 'treble';
  return clef.startsWith('bass') ? 24 : clef === 'alto' || clef === 'tenor' ? 27 : 33; // D3, G3, B4
}

/** The nearest pitched note at or before `i`. */
function refStep(toks: VTok[], i: number): number | null {
  for (let j = i; j >= 0; j--) if (toks[j].d !== undefined) return toks[j].d!;
  return null;
}

/**
 * Letter step for a digit, in the octave nearest `target`: a degree of the key
 * (movable do), or with `fixedDo` a letter (1 = C … 7 = B). Either way the note
 * then reads in the key signature, so 7 in F major is B♭.
 */
function degreeStep(key: KeySig, degree: number, target: number, fixedDo = false): number {
  const letter = ((fixedDo ? 0 : key.doLetter) + degree - 1) % 7;
  return letter + 7 * Math.round((target - letter) / 7);
}

/**
 * Overwrite the selected note (or placeholder rest) with a scale degree
 * (0 = rest), keeping its length, decorations and tie; then move on to the
 * next note so a melody can be typed straight through. After the last note
 * the cursor goes "after" it, where typing adds new notes.
 */
export function replaceDegree(
  env: Env,
  sel: Sel,
  degree: number,
  inputDur?: number,
  /** Exact staff step to use instead of a scale degree (drum parts, the piano keys). */
  fixedStep?: number,
  /** With `fixedStep`: its alteration (default natural). */
  fixedAlter = 0,
): Edit | null {
  // Filling a rest: the new note gets the chosen length and the rest of the
  // rest stays behind it (selected next), so typing walks through the measure.
  const f0 = find(env, sel);
  if (f0?.t.kind === 'rest' && inputDur && Math.abs(f0.t.dur - inputDur) > 1e-9) {
    const fitted = setDuration(env, sel, inputDur);
    if (fitted && fitted.src !== env.src)
      return replaceDegree(reparse(env, fitted.src), sel, degree, undefined, fixedStep, fixedAlter);
  }
  const f = f0 && find(env, sel);
  if (!f) return null;
  const { toks, i, t } = f;
  const tail = (src: string): Edit => {
    const cur = { voice: sel.voice, at: sel.at };
    return { src, sel: step(reparse(env, src), cur, 1) ?? { ...cur, after: true } };
  };
  // Length as a suffix that works outside a chord.
  let mul = lenMul(t.len);
  if (t.kind === 'chord') {
    const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
    if (first) mul *= lenMul(first.len);
  }
  const len = lenStr(mul);
  if (degree === 0) {
    return tail(splice(env.src, t.abs, t.absEnd, `${t.prefix}z${len}`));
  }
  const ref = refStep(toks, i - 1) ?? t.d ?? homeStep(env.parsed, sel.voice);
  const d = fixedStep ?? degreeStep(t.key, degree, ref, env.ctx.fixedDo);
  const alter = fixedStep !== undefined ? fixedAlter : t.key.alters[((d % 7) + 7) % 7];
  if (t.kind === 'note') {
    const r = setPitch(env, sel, () => ({ d, alter }));
    return r && tail(r.src);
  }
  // Rest or chord -> a plain note, then let setPitch sort out accidentals.
  const s0 = spell(d);
  const asNote = splice(env.src, t.abs, t.absEnd, `${t.prefix}${s0.letter}${s0.oct}${len}${t.tie ? '-' : ''}`);
  const env2 = reparse(env, asNote);
  const r = setPitch(env2, sel, () => ({ d, alter }));
  return tail(r ? r.src : asNote);
}

/**
 * Type a digit (1–7: a degree of the key, or a fixed note with `ctx.fixedDo`) or 0 for a rest,
 * after the selected note, with the given length (whole notes).
 */
export function insertDegree(
  env: Env,
  sel: Sel | null,
  degree: number,
  dur: number,
  fixedStep?: number,
  /** With `fixedStep`: its alteration (default: as the key and bar have it). */
  fixedAlter?: number,
): Edit | null {
  const { parsed, ctx } = env;
  const voice = sel?.voice ?? 0;
  if (!parsed.score.voices[voice]) return null;
  const toks = voiceTokens(parsed, voice, ctx);
  const f = sel ? find(env, sel) : null;
  const len = lenStr(dur / ctx.unit);

  let text: string;
  if (degree === 0) text = `z${len}`;
  else {
    const ref = f ? refStep(f.toks, f.i) : refStep(toks, toks.length - 1);
    const key = f?.t.key ?? toks[toks.length - 1]?.key ?? ctx.key;
    const s = spell(fixedStep ?? degreeStep(key, degree, ref ?? homeStep(parsed, voice), ctx.fixedDo));
    text = `${s.letter}${s.oct}${len}`;
  }

  // Where to put it.
  let at: number;
  let insert: string;
  if (!f) {
    const last = [...toks].reverse().find((t) => t.kind !== 'space');
    if (!last) return insertIntoEmptyVoice(env, voice, text);
    if (last.kind === 'bar' && /\]/.test(last.bar ?? '')) {
      at = last.abs;
      insert = `${text} `;
    } else {
      at = last.absEnd;
      insert = ` ${text}`;
    }
  } else {
    const { i, t } = f;
    const next = toks.slice(i + 1).find((x) => x.kind !== 'space');
    const full = fillAt(toks, i) >= ctx.meter - 1e-9;
    if (full && next?.kind === 'bar') {
      if (/\]|:\|/.test(next.bar ?? '')) {
        // Last measure is full: open a new one before the final bar.
        at = next.abs;
        insert = `| ${text} `;
      } else {
        // Continue in the next measure.
        const lineBars = toks.filter((x) => x.line === next.line && x.kind === 'bar').length;
        const atLineEnd = !toks.slice(toks.indexOf(next) + 1).some((x) => x.line === next.line && x.kind !== 'space');
        at = next.absEnd;
        insert = atLineEnd && lineBars >= 4 && !lyricFollows(env.src, next.lineStart) ? `\n${text}` : ` ${text}`;
      }
    } else {
      at = t.absEnd;
      insert = ` ${text}`;
    }
  }

  let src = splice(env.src, at, at, insert);
  const newAt = at + insert.indexOf(text);
  // A measure that just became full at the end of the voice gets its bar line.
  const after = reparse(env, src);
  const nt = voiceTokens(after.parsed, voice, ctx);
  const ni = nt.findIndex((x) => x.abs === newAt);
  if (ni >= 0) {
    const rest = nt.slice(ni + 1).filter((x) => x.kind !== 'space');
    if (rest.length === 0 && Math.abs(fillAt(nt, ni) - ctx.meter) < 1e-9) {
      src = splice(src, nt[ni].absEnd, nt[ni].absEnd, ' |');
    }
  }
  const newSel = { voice, at: newAt };
  if (fixedStep !== undefined && fixedAlter !== undefined && degree !== 0) {
    const r = writePitches(reparse(env, src), newSel, [{ d: fixedStep, alter: fixedAlter }]);
    if (r) src = r.src;
  }
  return { src, sel: newSel };
}

function lyricFollows(src: string, lineStart: number): boolean {
  const nl = src.indexOf('\n', lineStart);
  if (nl < 0) return false;
  const next = src.slice(nl + 1).split('\n')[0];
  return next.trim().startsWith('>');
}

const sings = (t: { kind: string }) => t.kind === 'note' || t.kind === 'chord';

function lineEndAt(src: string, start: number): number {
  const nl = src.indexOf('\n', start);
  return nl < 0 ? src.length : nl;
}

/**
 * The `>` lines directly under a music line, one per verse (line 1 first).
 * Several lines stack under the staff, e.g. Chinese on line 1, Korean on line 2.
 */
function lyricLinesAt(src: string, musicStart: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let end = lineEndAt(src, musicStart);
  while (end < src.length && src[end] === '\n') {
    const start = end + 1;
    const next = lineEndAt(src, start);
    if (!src.slice(start, next).trim().startsWith('>')) break;
    out.push({ start, end: next });
    end = next;
  }
  return out;
}

/** Lyric line `verse` (0 = the first) of every music line, as syllables. */
function verseLines(src: string, verse: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let run = 0;
  let offset = 0;
  for (const line of src.split('\n')) {
    if (line.trim().startsWith('>')) {
      if (run === verse) out.push({ start: offset, end: offset + line.length });
      run++;
    } else run = 0;
    offset += line.length + 1;
  }
  return out;
}

/** Does lyric line `verse` have any words anywhere in the score? */
export function lyricLineUsed(src: string, verse: number): boolean {
  return verseLines(src, verse).some((l) => parseSyllables(lyricBody(src, l)).some((x) => x.kind === 'word'));
}

/**
 * Take lyric line `verse` out of the whole score (the lines below move up one).
 * Only for a line with no words left, so nothing sung is lost.
 */
export function removeLyricLine(env: Env, sel: Sel | null, verse: number): Edit | null {
  if (lyricLineUsed(env.src, verse)) return null;
  const lines = verseLines(env.src, verse);
  if (!lines.length) return null;
  let src = env.src;
  let shift = 0;
  let at = sel?.at ?? 0;
  for (const l of lines.reverse()) {
    // Take the line with the newline before it.
    src = src.slice(0, l.start - 1) + src.slice(l.end);
    if (sel && l.start <= sel.at) shift += l.end - l.start + 1;
  }
  at -= shift;
  return { src, sel: sel ? { ...sel, at } : null };
}

/** Most lyric lines under any one music line in the score. */
export function lyricLineCount(src: string): number {
  let most = 0;
  let run = 0;
  for (const line of src.split('\n')) {
    if (line.trim().startsWith('>')) most = Math.max(most, ++run);
    else run = 0;
  }
  return most;
}

/**
 * Which syllable of the lyric line goes with the token starting at `tokenStart`.
 * Counted the way abcjs places them on the staff: each note or chord takes the
 * next syllable, and a rest takes the next one too when it is a hold (`_`) or a
 * skip (`*`) — otherwise a `_` before a rest would put every later syllable one
 * note off from what the staff shows.
 */
function lyricIndex(music: string, tokenStart: number, syls: Syllable[] = []): number {
  let n = 0;
  for (const t of tokenize(music)) {
    if (t.start >= tokenStart) break;
    if (sings(t)) n++;
    else if (t.kind === 'rest' && (syls[n]?.kind === 'hold' || syls[n]?.kind === 'skip')) n++;
  }
  return n;
}

/** One sung slot. A hyphen joins this syllable to the next, the way `Freu-de,` does. */
interface Syllable {
  text: string;
  kind: 'word' | 'hold' | 'skip';
  hyphen: boolean;
}

const skipSyl = (): Syllable => ({ text: '', kind: 'skip', hyphen: false });

/** Split a `>` line the way the score does: spaces, hyphens, holds, and skips are boundaries. */
function parseSyllables(body: string): Syllable[] {
  const out: Syllable[] = [];
  let buf = '';
  let esc = false;
  const flush = (divider: string) => {
    const text = buf.replace(/\\([-_*|~])/g, '$1').replace(/~/g, ' ');
    buf = '';
    if (text) out.push({ text, kind: 'word', hyphen: divider === '-' });
    else if (divider === '-' && out.length) out[out.length - 1].hyphen = true;
    if (!text && divider === '_') out.push({ text: '', kind: 'hold', hyphen: false });
    if (!text && divider === '*') out.push(skipSyl());
  };
  for (const c of `${body.trim()} `) {
    if (esc) {
      buf += c;
      esc = false;
      continue;
    }
    if (c === '\\') {
      esc = true;
      continue;
    }
    if (c === ' ' || c === '-' || c === '_' || c === '*') flush(c);
    else buf += c;
  }
  return out;
}

function serializeSyllables(syls: Syllable[]): string {
  let out = '';
  for (const s of syls) {
    const piece = s.kind === 'hold' ? '_' : s.kind === 'skip' ? '*' : `${s.text}${s.hyphen ? '-' : ''}`;
    if (!piece) continue;
    if (out && !out.endsWith('-')) out += ' ';
    out += piece;
  }
  return out;
}

function lyricBody(src: string, line: { start: number; end: number }): string {
  return src.slice(line.start, line.end).replace(/^\s*>\s*/, '');
}

export interface LyricSlot {
  /** The characters sung on this note. Empty when the note holds the previous word or has none. */
  text: string;
  /** This note keeps singing the previous word (`_`). */
  held: boolean;
}

/**
 * The lyric under the selected note on each lyric line (`lines` slots, more
 * when this music line has more), or null when the selection is not a note.
 */
export function lyricsOf(env: Env, sel: Sel | null, lines = 1): LyricSlot[] | null {
  const f = find(env, sel);
  if (!f || !sings(f.t)) return null;
  const music = env.src.slice(f.t.lineStart, lineEndAt(env.src, f.t.lineStart));
  const found = lyricLinesAt(env.src, f.t.lineStart);
  return Array.from({ length: Math.max(1, lines, found.length) }, (_, v) => {
    const line = found[v];
    const syls = line ? parseSyllables(lyricBody(env.src, line)) : [];
    const syl = syls[lyricIndex(music, f.t.abs - f.t.lineStart, syls)];
    if (!syl || syl.kind === 'skip') return { text: '', held: false };
    if (syl.kind === 'hold') return { text: '', held: true };
    return { text: syl.text, held: false };
  });
}

/**
 * Set, add, or clear the lyric under the selected note on lyric line `verse`
 * (0 = the first line). An empty string removes it.
 */
export function setLyric(env: Env, sel: Sel, raw: string, verse = 0): Edit | null {
  const f = find(env, sel);
  if (!f || !sings(f.t)) return null;
  const musicEnd = lineEndAt(env.src, f.t.lineStart);
  const music = env.src.slice(f.t.lineStart, musicEnd);
  const count = tokenize(music).filter(sings).length;
  const typed = raw.trim().replace(/\s+/g, '');
  const found = lyricLinesAt(env.src, f.t.lineStart);
  // Every line as syllables; missing lines up to `verse` start empty so later
  // lines keep their place (line 2 stays the second line under the staff).
  const verses = found.map((l) => parseSyllables(lyricBody(env.src, l)));
  while (verses.length <= verse) verses.push(Array.from({ length: count }, skipSyl));
  const syls = verses[verse];
  const index = lyricIndex(music, f.t.abs - f.t.lineStart, syls);
  while (syls.length < Math.max(count, index + 1)) syls.push(skipSyl());
  const current = syls[index] ?? skipSyl();
  let next: Syllable;
  if (!typed || typed === '*') next = skipSyl();
  else if (typed === '_') next = { text: '', kind: 'hold', hyphen: false };
  else {
    const text = typed.replace(/-+$/, '');
    const cjk = /[\u3400-\u9fff\uac00-\ud7af\u3040-\u30ff]/.test(text);
    next = { text, kind: 'word', hyphen: typed.endsWith('-') || (!cjk && current.hyphen) };
  }
  if (next.kind === current.kind && next.text === current.text && next.hyphen === current.hyphen) return null;
  syls[index] = next;
  // Empty lines at the bottom go away; an empty line above a used one stays so
  // the lines below it do not move up.
  while (verses.length && !verses[verses.length - 1].some((x) => x.kind !== 'skip')) verses.pop();
  const heads = found.map((l) => {
    const head = env.src.slice(l.start, l.end).match(/^\s*>\s*/)?.[0] ?? '> ';
    return head.endsWith(' ') ? head : `${head} `;
  });
  // Trailing skips say nothing; an empty line keeps one `*` so it stays a line.
  const trimmed = verses.map((v) => {
    const out = [...v];
    while (out.length > 1 && out[out.length - 1].kind === 'skip') out.pop();
    return out;
  });
  const block = trimmed.map((v, i) => `\n${heads[i] ?? '> '}${serializeSyllables(v)}`).join('');
  const blockEnd = found.length ? found[found.length - 1].end : musicEnd;
  const src = env.src.slice(0, musicEnd) + block + env.src.slice(blockEnd);
  return src === env.src ? null : { src, sel };
}

function insertIntoEmptyVoice(env: Env, voice: number, text: string): Edit | null {
  const lines = env.src.split('\n');
  let n = -1;
  let offset = 0;
  for (const line of lines) {
    if (line.trim().startsWith('## ') && ++n === voice) {
      const at = offset + line.length;
      return { src: splice(env.src, at, at, `\n${text}`), sel: { voice, at: at + 1 } };
    }
    offset += line.length + 1;
  }
  return null;
}

function reparse(env: Env, src: string): Env {
  return { ...env, src, parsed: parseLegato(src) };
}

/** Respell a pitch moved by one semitone, preferring the simpler accidental. */
function moveSemitone(d: number, alter: number, dir: 1 | -1): { d: number; alter: number } {
  const target = midiOf(d, alter) + dir;
  const same = { d, alter: target - midiOf(d, 0) };
  const nd = d + dir;
  const other = { d: nd, alter: target - midiOf(nd, 0) };
  const options = [same, other].filter((o) => Math.abs(o.alter) <= 2);
  options.sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter) || (dir > 0 ? b.alter - a.alter : a.alter - b.alter));
  return options[0];
}

export interface Pitch {
  /** Diatonic staff step (C4 = 28). */
  d: number;
  /** Sounding alteration in semitones. */
  alter: number;
}

/** The alteration a note at step `d` gets from the key and earlier accidentals in its bar. */
function contextAlter(env: Env, toks: VTok[], i: number, d: number): number {
  for (let j = i - 1; j >= 0 && toks[j].kind !== 'bar'; j--) {
    const x = toks[j];
    if (x.kind === 'note' && x.d === d && x.acc) return ACC_ALTER[x.acc];
  }
  const key = toks[Math.min(i, toks.length - 1)]?.key ?? env.ctx.key;
  return key.alters[((d % 7) + 7) % 7];
}

/** The key in force at the selection (a key change part-way through counts). */
export function keyAt(env: Env, sel: Sel | null): KeySig {
  return find(env, sel)?.t.key ?? env.ctx.key;
}
export function keyNameAt(env: Env, sel: Sel | null): string {
  return find(env, sel)?.t.keyName ?? env.parsed.score.key;
}

/** Spell a MIDI pitch: the key's own note first, then a natural, then sharps in sharp keys and flats otherwise. */
export function spellMidi(midi: number, key: KeySig): Pitch {
  const sharpKey = key.alters.reduce((a, b) => a + b, 0) >= 0;
  const options: Pitch[] = [];
  const o = Math.floor(midi / 12) - 1;
  for (let letter = 0; letter < 7; letter++) {
    for (const oo of [o - 1, o, o + 1]) {
      const d = letter + 7 * oo;
      const alter = midi - midiOf(d, 0);
      if (Math.abs(alter) <= 1) options.push({ d, alter });
    }
  }
  const rank = (p: Pitch) =>
    p.alter === key.alters[p.d % 7] ? 0 : p.alter === 0 ? 1 : (p.alter > 0) === sharpKey ? 2 : 3;
  options.sort((a, b) => rank(a) - rank(b));
  return options[0];
}

/** The pitches of the note or chord at token `i`, low to high. */
function pitchesAt(env: Env, toks: VTok[], i: number): Pitch[] {
  const t = toks[i];
  if (t.kind === 'note' && t.d !== undefined) return [{ d: t.d, alter: t.alter ?? 0 }];
  if (t.kind !== 'chord') return [];
  const seen = new Set<string>();
  return tokenize(t.inner ?? '')
    .filter((x) => x.kind === 'note')
    .map((x) => {
      const d = diatonic(x.letter, x.oct);
      return { d, alter: x.acc ? ACC_ALTER[x.acc] : contextAlter(env, toks, i, d) };
    })
    .filter((p) => {
      const key = `${p.d}:${p.alter}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.d - b.d);
}

/** Pitches of the selected note or chord (rests have none). */
export function pitchesOf(env: Env, sel: Sel | null): Pitch[] {
  const f = find(env, sel);
  return f && !sel?.after ? pitchesAt(env, f.toks, f.i) : [];
}

/**
 * Write the selected note or chord as exactly these pitches (one makes a note,
 * several a chord), keeping its length, tie and decorations, and keeping later
 * notes in the bar sounding the same.
 */
function writePitches(env: Env, sel: Sel, list: Pitch[]): Edit | null {
  const f = find(env, sel);
  if (!f || (f.t.kind !== 'note' && f.t.kind !== 'chord') || !list.length) return null;
  const { toks, i, t } = f;
  const seen = new Set<string>();
  const next = [...list]
    .sort((a, b) => a.d - b.d || a.alter - b.alter)
    .filter((p) => !seen.has(`${p.d}:${p.alter}`) && !!seen.add(`${p.d}:${p.alter}`));

  // Length written outside the chord brackets.
  let mul = lenMul(t.len);
  if (t.kind === 'chord') {
    const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
    if (first) mul *= lenMul(first.len);
  }
  const len = t.kind === 'note' ? t.len : lenStr(mul);
  const effective = new Map<number, number>(); // step -> alter after the edit, as we walk
  const notes = next.map((p) => {
    const s = spell(p.d);
    const acc = p.alter === contextAlter(env, toks, i, p.d) ? '' : ALTER_ACC[p.alter];
    if (acc) effective.set(p.d, p.alter);
    return `${acc}${s.letter}${s.oct}`;
  });
  const tie = t.tie ? '-' : '';
  const body = notes.length === 1 ? `${notes[0]}${len}` : `[${notes.join('')}]${len}`;
  const edits: { from: number; to: number; text: string }[] = [
    { from: t.abs, to: t.absEnd, text: `${t.prefix}${body}${tie}` },
  ];

  // Later notes in this bar that relied on an accidental this note set or changes.
  const affected = new Set([...pitchesAt(env, toks, i).map((p) => p.d), ...next.map((p) => p.d)]);
  for (let j = i + 1; j < toks.length && toks[j].kind !== 'bar'; j++) {
    const x = toks[j];
    if (x.kind !== 'note' || x.d === undefined) continue;
    if (x.acc) {
      effective.set(x.d, ACC_ALTER[x.acc]);
      continue;
    }
    if (!affected.has(x.d)) continue;
    const now = effective.get(x.d) ?? contextAlter(env, toks, i, x.d);
    if (now !== x.alter) {
      edits.push({ from: x.abs, to: x.absEnd, text: rebuild(x, { acc: ALTER_ACC[x.alter ?? 0] }) });
      effective.set(x.d, x.alter ?? 0);
    }
  }
  let src = env.src;
  for (const e of edits.sort((a, b) => b.from - a.from)) src = splice(src, e.from, e.to, e.text);
  return { src, sel };
}

/** Change every pitch of the selected note or chord. */
function setPitch(env: Env, sel: Sel, change: (d: number, alter: number) => Pitch): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  return writePitches(env, sel, pitchesAt(env, f.toks, f.i).map((p) => change(p.d, p.alter)));
}

export const semitone = (env: Env, sel: Sel, dir: 1 | -1) => setPitch(env, sel, (d, a) => moveSemitone(d, a, dir));

export const octave = (env: Env, sel: Sel, dir: 1 | -1) =>
  setPitch(env, sel, (d, a) => ({ d: d + 7 * dir, alter: a }));

/**
 * Move every selected note up or down an octave. The box can hold notes from
 * several voices; rests and drum hits stay put. Each note is found again by its
 * place in the voice, so a spelling change does not land on the wrong one.
 */
export function shiftOctaves(env: Env, sels: Sel[], dir: 1 | -1): (Edit & { sels: Sel[] }) | null {
  return shiftEach(env, sels, (e, sel) => octave(e, sel, dir));
}

/** Move every selected note up or down a semitone (same rules as shiftOctaves). */
export function shiftSemitones(env: Env, sels: Sel[], dir: 1 | -1): (Edit & { sels: Sel[] }) | null {
  return shiftEach(env, sels, (e, sel) => semitone(e, sel, dir));
}

function shiftEach(env: Env, sels: Sel[], change: (env: Env, sel: Sel) => Edit | null): (Edit & { sels: Sel[] }) | null {
  const seen = new Set<string>();
  const marks: { voice: number; i: number }[] = [];
  for (const sel of sels) {
    if (isDrums(env.parsed.score.voices[sel.voice]?.instrument)) continue;
    const f = find(env, sel);
    if (!f || (f.t.kind !== 'note' && f.t.kind !== 'chord')) continue;
    const key = `${sel.voice}:${f.i}`;
    if (seen.has(key)) continue;
    seen.add(key);
    marks.push({ voice: sel.voice, i: f.i });
  }
  if (!marks.length) return null;
  const order = marks
    .map((m) => ({ m, at: voiceTokens(env.parsed, m.voice, env.ctx)[m.i]?.abs ?? -1 }))
    .sort((a, b) => b.at - a.at);
  let cur = env;
  for (const { m } of order) {
    const t = voiceTokens(cur.parsed, m.voice, cur.ctx)[m.i];
    if (!t || !isMusic(t)) continue;
    const edit = change(cur, { voice: m.voice, at: t.abs });
    if (!edit) continue;
    const parsed = parseLegato(edit.src);
    cur = { src: edit.src, parsed, ctx: contextOf(parsed) };
  }
  const out: Sel[] = [];
  for (const m of marks) {
    const t = voiceTokens(cur.parsed, m.voice, cur.ctx)[m.i];
    if (t && isMusic(t)) out.push({ voice: m.voice, at: t.abs });
  }
  return out.length ? { src: cur.src, sel: null, sels: out } : null;
}

/** Move the selected note or chord `k` staff steps (lines and spaces), taking the key's accidentals. */
export function moveSteps(env: Env, sel: Sel, k: number): Edit | null {
  const f = find(env, sel);
  if (!f || !k) return null;
  return setPitch(env, sel, (d) => ({ d: d + k, alter: contextAlter(env, f.toks, f.i, d + k) }));
}

/** The pitch a note at step `d` would have at the selection (key and earlier accidentals). */
export function pitchAtStep(env: Env, sel: Sel, d: number): Pitch {
  const f = find(env, sel);
  return { d, alter: f ? contextAlter(env, f.toks, f.i, d) : keyAt(env, sel).alters[((d % 7) + 7) % 7] };
}

/**
 * Add a pitch to the selected note (making a chord), or take it out if it is
 * already there. On a rest it simply becomes that note.
 */
export function toggleChordPitch(env: Env, sel: Sel, p: Pitch, inputDur?: number): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  if (f.t.kind === 'rest') {
    const r = replaceDegree(env, sel, 1, inputDur, p.d, p.alter);
    return r && { src: r.src, sel };
  }
  const cur = pitchesAt(env, f.toks, f.i);
  const has = cur.some((x) => x.d === p.d && x.alter === p.alter);
  if (has && cur.length === 1) return null;
  return writePitches(env, sel, has ? cur.filter((x) => !(x.d === p.d && x.alter === p.alter)) : [...cur, p]);
}

/** Set the selected note's length (whole notes). */
/** Rests for a gap of `len` starting `pos` into the measure, lined up with the beat (beam.ts). */
const rests = (ctx: Ctx, pos: number, len: number) => restsAt(pos, len, ctx.meterText, ctx.unit);

/** Where token `i` starts within its measure (whole notes). */
function posInMeasure(toks: VTok[], i: number): number {
  let a = i;
  while (a > 0 && toks[a - 1].kind !== 'bar') a--;
  return toks[i].pos - toks[a].pos;
}

/** A token rewritten with a new length (whole notes). */
function withLen(t: Tok, dur: number, unit: number): string {
  let mul = dur / unit;
  if (t.kind === 'chord') {
    const first = tokenize(t.inner ?? '').find((x) => x.kind === 'note');
    if (first) mul /= lenMul(first.len);
  }
  // A whole-measure rest (`Z`) that gets a length becomes an ordinary rest.
  return rebuild(t, { len: lenStr(mul), ...(t.kind === 'rest' ? { letter: 'z' } : {}) });
}

/**
 * Set the selected note's length (whole notes) while keeping the measure's
 * total: a shorter note leaves rests behind it; a longer one takes the time
 * from what follows in the same measure (shortening the last thing it reaches).
 */
export function setDuration(env: Env, sel: Sel, dur: number): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const { toks, i, t } = f;
  const unit = env.ctx.unit;
  const old = t.dur;
  // Inside a tuplet the arithmetic differs; just set the written length.
  const inTuplet = Math.abs(old - (durationOf(env, sel) ?? old)) > 1e-9;
  if (inTuplet || Math.abs(dur - old) < 1e-9) return replaceTok(env, sel, t, { len: lenStr(dur / unit) });

  if (dur < old) {
    const at = posInMeasure(toks, i);
    const text = [withLen(t, dur, unit), ...rests(env.ctx, at + dur, old - dur)].join(' ');
    return { src: splice(env.src, t.abs, t.absEnd, text), sel };
  }
  let need = dur - old;
  let end = t.absEnd;
  const tail: string[] = [];
  for (let j = i + 1; j < toks.length && need > 1e-9; j++) {
    const x = toks[j];
    if (x.kind === 'space') continue;
    if (!isMusic(x) || x.line !== t.line) break; // stop at bar lines, slurs, line ends…
    if (x.dur <= need + 1e-9) {
      need -= x.dur;
      end = x.absEnd;
    } else {
      const remain = x.dur - need;
      tail.push(...(x.kind === 'rest' ? rests(env.ctx, posInMeasure(toks, i) + dur, remain) : [withLen(x, remain, unit)]));
      end = x.absEnd;
      need = 0;
    }
  }
  const text = [withLen(t, dur, unit), ...tail].join(' ');
  return { src: splice(env.src, t.abs, end, text), sel };
}

/** Kind of the selected token. */
export function kindOf(env: Env, sel: Sel | null): TokKind | null {
  return find(env, sel)?.t.kind ?? null;
}

/** The selected note's length in whole notes (ignoring tuplets). */
export function durationOf(env: Env, sel: Sel | null): number | null {
  const f = find(env, sel);
  if (!f) return null;
  let mul = lenMul(f.t.len);
  if (f.t.kind === 'chord') {
    const first = tokenize(f.t.inner ?? '').find((x) => x.kind === 'note');
    if (first) mul *= lenMul(first.len);
  }
  return mul * env.ctx.unit;
}

export function toggleTie(env: Env, sel: Sel): Edit | null {
  const f = find(env, sel);
  if (!f || f.t.kind === 'rest') return null;
  return replaceTok(env, sel, f.t, { tie: !f.t.tie });
}

const DYNAMICS = ['pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'sfz'];

// Decorations that abcjs only knows by their one-character shorthand.
const SHORTHAND: Record<string, string> = { staccato: '.' };

/** Toggle a decoration such as `!fermata!`; dynamics replace each other. */
export function toggleDecoration(env: Env, sel: Sel, name: string): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const parts: string[] = [...(f.t.prefix.match(/![^!\s]*!|\+[^+\s]*\+|"[^"]*"|./g) ?? [])];
  const deco = SHORTHAND[name] ?? `!${name}!`;
  const has = parts.includes(deco);
  let kept = parts.filter((p) => p !== deco);
  if (!has && DYNAMICS.includes(name)) kept = kept.filter((p) => !DYNAMICS.includes(p.replace(/!/g, '')));
  const prefix = has ? kept.join('') : [...kept, deco].join('');
  return replaceTok(env, sel, f.t, { prefix });
}

export function decorations(env: Env, sel: Sel | null): string[] {
  const f = find(env, sel);
  if (!f) return [];
  const parts = f.t.prefix.match(/![^!\s]*!|\+[^+\s]*\+|"[^"]*"|./g) ?? [];
  return parts.map((p) => Object.keys(SHORTHAND).find((k) => SHORTHAND[k] === p) ?? p.replace(/^!|!$/g, ''));
}

/** Delete the selected note; select the one before it (or after). */
export function deleteNote(env: Env, sel: Sel): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const { toks, i, t } = f;
  let from = t.abs;
  let to = t.absEnd;
  // Take one neighbouring space with it.
  if (toks[i - 1]?.kind === 'space' && toks[i - 1].line === t.line) from = toks[i - 1].absEnd - 1;
  else if (toks[i + 1]?.kind === 'space' && toks[i + 1].line === t.line) to += 1;
  const prev = toks.slice(0, i).reverse().find(isMusic);
  const next = toks.slice(i + 1).find(isMusic);
  const src = splice(env.src, from, to, '');
  const removed = to - from;
  const sel2 = prev
    ? { voice: sel.voice, at: prev.abs, ...(sel.after ? { after: true } : {}) }
    : next
      ? { voice: sel.voice, at: next.abs - removed }
      : null;
  return { src, sel: sel2 };
}

/** Next / previous note in the same voice. */
export function step(env: Env, sel: Sel, dir: 1 | -1): Sel | null {
  const f = find(env, sel);
  if (!f) return null;
  if (sel.after) return dir < 0 ? { voice: sel.voice, at: sel.at } : null;
  const list = dir > 0 ? f.toks.slice(f.i + 1) : f.toks.slice(0, f.i).reverse();
  const t = list.find(isMusic);
  if (t) return { voice: sel.voice, at: t.abs };
  // Past the last note of the voice: the cursor goes after it.
  return dir > 0 ? { voice: sel.voice, at: sel.at, after: true } : null;
}

/** The note sounding at the same time in another voice. */
export function otherVoice(env: Env, sel: Sel, dir: 1 | -1): Sel | null {
  const f = find(env, sel);
  const v = sel.voice + dir;
  if (!f || v < 0 || v >= env.parsed.score.voices.length) return null;
  const toks = voiceTokens(env.parsed, v, env.ctx).filter(isMusic);
  if (!toks.length) return null;
  let best = toks[0];
  for (const t of toks) if (t.pos <= f.t.pos + 1e-9) best = t;
  return { voice: v, at: best.abs };
}

/** Measure number (1-based) of the selection, for the status line. */
export function measureOf(env: Env, sel: Sel | null): number | null {
  const f = find(env, sel);
  return f ? f.t.measure + 1 : null;
}

/** Sounding MIDI pitch of the selected note (first note of a chord), before any transposition. */
export function pitchOf(env: Env, sel: Sel | null): number | null {
  const f = find(env, sel);
  if (!f || f.t.d === undefined) return null;
  if (f.t.kind === 'chord') {
    const first = tokenize(f.t.inner ?? '').find((x) => x.kind === 'note');
    const alter = first?.acc ? ACC_ALTER[first.acc] : f.t.key.alters[f.t.d % 7];
    return midiOf(f.t.d, alter);
  }
  return midiOf(f.t.d, f.t.alter ?? 0);
}

/**
 * Append a new voice with whole-measure rests matching the first voice's
 * measures and line breaks, so the parts line up. Selects its first rest.
 */
export function addVoice(env: Env, v: { name: string; instrument: string; clef?: string; transposition?: string }): Edit {
  const { ctx } = env;
  const lines: string[] = [];
  if (env.parsed.score.voices.length) {
    const toks = voiceTokens(env.parsed, 0, ctx);
    let cur: string[] = [];
    let line = toks[0]?.line ?? 0;
    let fill = 0;
    let lastBar = '|';
    const flush = () => {
      if (fill > 1e-9) cur.push(`${rests(ctx, 0, fill).join(' ')} ${lastBar}`);
      fill = 0;
    };
    for (const t of toks) {
      if (t.line !== line) {
        if (fill > 1e-9) {
          lastBar = '|';
          flush();
        }
        if (cur.length) lines.push(cur.join(' '));
        cur = [];
        line = t.line;
      }
      if (t.kind === 'bar') {
        lastBar = t.bar ?? '|';
        flush();
      } else fill += t.dur;
    }
    if (fill > 1e-9) {
      lastBar = '|]';
      flush();
    }
    if (cur.length) lines.push(cur.join(' '));
  }
  if (!lines.length) lines.push(`${rests(ctx, 0, ctx.meter).join(' ')} |]`);

  const attrs = [`instrument: ${v.instrument}`];
  if (v.clef && v.clef !== 'treble') attrs.push(`clef: ${v.clef}`);
  if (v.transposition && v.transposition !== 'C') attrs.push(`in: ${v.transposition}`);
  const header = `## ${v.name} {${attrs.join(', ')}}`;
  const base = env.src.replace(/\s*$/, '');
  const src = `${base}\n\n${header}\n${lines.join('\n')}\n`;
  const index = env.parsed.score.voices.length;
  const at = base.length + 2 + header.length + 1;
  return { src, sel: { voice: index, at } };
}

/**
 * Delete key on a note: it becomes a rest of the same length, so the measure
 * keeps its beats; neighbouring plain rests in the measure merge with it.
 * On a rest: removed only when its measure has more beats than the meter
 * (e.g. an unused "+" placeholder); otherwise nothing changes.
 */
export function clearNote(env: Env, sel: Sel): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const { toks, i, t } = f;
  if (t.kind === 'rest') {
    let total = 0;
    let a = i;
    while (a > 0 && toks[a - 1].kind !== 'bar') a--;
    for (let j = a; j < toks.length && toks[j].kind !== 'bar'; j++) total += toks[j].dur;
    return total > env.ctx.meter + 1e-9 ? deleteNote(env, sel) : null;
  }
  // Inside a tuplet, keep it simple: a rest with the same written length.
  if (Math.abs(t.dur - (durationOf(env, sel) ?? t.dur)) > 1e-9) {
    return { src: splice(env.src, t.abs, t.absEnd, `z${t.len}`), sel };
  }
  // The run of plain rests (no decorations) around it, on the same line, in the same measure.
  const plainRest = (x: VTok) => x.kind === 'rest' && !x.prefix && x.line === t.line;
  let from = i;
  let to = i;
  for (let j = i - 1; j >= 0 && toks[j].kind !== 'bar'; j--) {
    if (toks[j].kind === 'space') continue;
    if (!plainRest(toks[j])) break;
    from = j;
  }
  for (let j = i + 1; j < toks.length && toks[j].kind !== 'bar'; j++) {
    if (toks[j].kind === 'space') continue;
    if (!plainRest(toks[j])) break;
    to = j;
  }
  let len = 0;
  for (let j = from; j <= to; j++) len += toks[j].dur;
  const text = rests(env.ctx, posInMeasure(toks, from), len).join(' ');
  return { src: splice(env.src, toks[from].abs, toks[to].absEnd, text), sel: { voice: sel.voice, at: toks[from].abs } };
}

/**
 * Backspace, like in text: clear the selected note to a rest and step back to
 * the note before it, so repeated presses keep deleting backwards. On a rest
 * that can't change, it clears the note before it instead.
 */
export function backspace(env: Env, sel: Sel): Edit | null {
  let r = clearNote(env, sel);
  if (!r) {
    const prev = step(env, sel, -1);
    if (!prev) return null;
    r = clearNote(env, prev);
    if (!r) return { src: env.src, sel: prev };
  }
  const after = reparse(env, r.src);
  const back = r.sel ? step(after, r.sel, -1) : null;
  return { src: r.src, sel: back ?? r.sel };
}

/** Put the selected note on an exact staff step without moving on (drum parts: ↑↓ change the drum). */
export function setStep(env: Env, sel: Sel, d: number): Edit | null {
  return setPitch(env, sel, () => ({ d, alter: 0 }));
}

/** Staff steps of the selected note or chord. */
export function stepsOf(env: Env, sel: Sel | null): number[] {
  const f = find(env, sel);
  if (!f) return [];
  if (f.t.kind === 'note') return [f.t.d!];
  if (f.t.kind === 'chord')
    return tokenize(f.t.inner ?? '')
      .filter((x) => x.kind === 'note')
      .map((x) => diatonic(x.letter, x.oct));
  return [];
}

/**
 * Add a note at staff step `d` to the selected note (making a chord), or take
 * it out if it is already there — e.g. kick + hi-hat on the same beat.
 * On a rest it simply becomes that note.
 */
export function toggleChordStep(env: Env, sel: Sel, d: number, inputDur?: number): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const { t } = f;
  if (t.kind === 'rest') {
    const r = replaceDegree(env, sel, 1, inputDur, d);
    return r && { src: r.src, sel };
  }
  const steps = stepsOf(env, sel);
  const next = steps.includes(d) ? steps.filter((x) => x !== d) : [...steps, d].sort((a, b) => a - b);
  if (!next.length) return null;
  // Length lives on the chord (or note), inner notes carry none.
  const dur = durationOf(env, sel) ?? env.ctx.unit;
  const len = lenStr(dur / env.ctx.unit);
  const notes = next.map((x) => {
    const s0 = spell(x);
    return `${s0.letter}${s0.oct}`;
  });
  const tie = t.tie ? '-' : '';
  const text = notes.length === 1 ? `${t.prefix}${notes[0]}${len}${tie}` : `${t.prefix}[${notes.join('')}]${len}${tie}`;
  return { src: splice(env.src, t.abs, t.absEnd, text), sel };
}

// ---------- Key changes ----------

/** Where measure `m` (0-based) of a voice starts: its `[K:…]` fields and first note. */
function measureHead(env: Env, toks: VTok[], m: number) {
  let before = env.parsed.score.key;
  const keys: VTok[] = [];
  let first: VTok | null = null;
  for (const t of toks) {
    const name = t.kind === 'other' ? inlineKey(env.src.slice(t.abs, t.absEnd)) : null;
    if (t.measure < m) {
      if (name !== null) before = name;
      continue;
    }
    if (t.measure > m) break;
    if (isMusic(t)) {
      first = t;
      break;
    }
    if (name !== null) keys.push(t);
  }
  return { before, keys, first };
}

/** The key in force at measure `m` (1-based), and whether it changes right there. */
export function keyInfoAt(env: Env, m: number): { key: string; changesHere: boolean } {
  const v = env.parsed.score.voices.findIndex((x) => !isDrums(x.instrument));
  if (v < 0) return { key: env.parsed.score.key, changesHere: false };
  const h = measureHead(env, voiceTokens(env.parsed, v, env.ctx), m - 1);
  const last = h.keys[h.keys.length - 1];
  return last
    ? { key: inlineKey(env.src.slice(last.abs, last.absEnd)) ?? h.before, changesHere: m > 1 }
    : { key: h.before, changesHere: false };
}

/**
 * Change the key from measure `m` (1-based) on, in every voice (drums have no key);
 * `key` null takes out the change there, so the earlier key carries on. Measure 1
 * sets the score's key. Notes keep their letters, so they read in the new key.
 */
export function setKeyFrom(env: Env, m: number, key: string | null, sel: Sel | null): Edit | null {
  const cuts: { from: number; to: number; text: string }[] = [];
  const cut = (from: number, to: number, text: string) => cuts.push({ from, to, text });
  const header = m === 1 && key !== null ? key : null;
  if (header !== null) {
    const hm = env.src.match(/^([ \t]*key[ \t]*:[ \t]*)(.*)$/im);
    if (hm && hm.index !== undefined) cut(hm.index + hm[1].length, hm.index + hm[0].length, header);
    else {
      const at = env.src.search(/^## /m);
      cut(Math.max(0, at), Math.max(0, at), `key: ${header}\n`);
    }
  }
  env.parsed.score.voices.forEach((voice, v) => {
    if (isDrums(voice.instrument)) return;
    const toks = voiceTokens(env.parsed, v, env.ctx);
    const h = measureHead(env, toks, m - 1);
    if (!h.first && !h.keys.length) return;
    const before = header ?? h.before;
    const want = key !== null && key !== before && m > 1 ? `[K:${key}]` : null;
    // A following space goes too, so taking a field out leaves no double space.
    const end = (t: VTok) => t.absEnd + (env.src[t.absEnd] === ' ' ? 1 : 0);
    h.keys.forEach((t, k) => {
      if (k === 0 && want) cut(t.abs, t.absEnd, want);
      else cut(t.abs, end(t), '');
    });
    if (want && !h.keys.length && h.first) cut(h.first.abs, h.first.abs, `${want} `);
  });
  if (!cuts.length) return null;
  cuts.sort((a, b) => b.from - a.from);
  let src = env.src;
  for (const c of cuts) src = splice(src, c.from, c.to, c.text);
  // Keep the selection on the same note.
  const moved = sel && {
    ...sel,
    at: sel.at + cuts.filter((c) => c.to <= sel.at).reduce((s, c) => s + c.text.length - (c.to - c.from), 0),
  };
  return { src, sel: moved };
}

// ---------- Fixing a measure's length ----------

/** Can ABC write this length (whole notes) plainly? Halves, quarters… down to 256ths. */
const plainLen = (w: number) => Math.abs(w * 256 - Math.round(w * 256)) < 1e-6;

/**
 * Make one voice's measure exactly as long as the meter: note ends move to the
 * nearest 32nd and the last one to the bar line. No note is removed (lyrics
 * follow the notes in order), only rests; a tuplet that keeps its length stays
 * a tuplet. For a measure a scan misread (4⅓ beats, a third-of-a-beat rest), so
 * the rest of the part lines up again. `measure` counts from 1. Null if the
 * measure already fits.
 */
export function fitMeasureLength(env: Env, voice: number, measure: number): Edit | null {
  const { parsed, ctx } = env;
  if (!parsed.score.voices[voice]) return null;
  const toks = voiceTokens(parsed, voice, ctx).filter(
    (t) => t.measure === measure - 1 && (isMusic(t) || t.kind === 'tuplet'),
  );
  // A tuplet marker and the notes it spans move as one block.
  type Block = { marker?: VTok; notes: VTok[] };
  const blocks: Block[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind === 'tuplet') {
      const notes = toks.slice(i + 1, i + 1 + (t.p ?? 3)).filter(isMusic);
      blocks.push({ marker: t, notes });
      i += notes.length;
    } else blocks.push({ notes: [t] });
  }
  const notes = blocks.filter((b) => b.notes.length);
  if (!notes.length) return null;
  const len = (b: Block) => b.notes.reduce((s, t) => s + t.dur, 0);
  const target = ctx.meter;
  const total = notes.reduce((s, b) => s + len(b), 0);
  const plain = (b: Block) => (b.marker ? plainLen(len(b)) : plainLen(b.notes[0].dur));
  if (Math.abs(total - target) < 1e-6 && notes.every(plain)) return null;

  const GRID = 32; // per whole note: 32nd notes
  const edits: { from: number; to: number; text: string }[] = [];
  let at = 0;
  let end = 0;
  notes.forEach((b, k) => {
    end += len(b);
    const last = k === notes.length - 1;
    const to = last ? target : Math.min(target, Math.max(at, Math.round(end * GRID) / GRID));
    const room = to - at;
    if (b.marker && Math.abs(room - len(b)) < 1e-6) {
      at = to;
      return; // the tuplet fits as it is
    }
    if (b.marker) edits.push({ from: b.marker.abs, to: b.marker.absEnd, text: '' });
    // Share the room on the grid: notes keep at least a 32nd, rests may vanish.
    const pitched = b.notes.filter((t) => t.kind !== 'rest').length;
    let left = Math.max(room, pitched / GRID);
    b.notes.forEach((t, j) => {
      const rest = t.kind === 'rest';
      const share = Math.floor((left / (b.notes.length - j)) * GRID) / GRID;
      const d = j === b.notes.length - 1 ? left : rest ? Math.min(share, left) : Math.max(1 / GRID, share);
      if (rest && d < 1e-6) {
        edits.push({ from: t.abs, to: t.absEnd, text: '' });
        return;
      }
      if (Math.abs(d - t.dur) > 1e-9 || b.marker) edits.push({ from: t.abs, to: t.absEnd, text: withLen(t, d, ctx.unit) });
      left -= d;
    });
    at = to;
  });
  if (!edits.length) return null;
  let src = env.src;
  for (const e of edits.sort((a, b) => b.from - a.from)) src = splice(src, e.from, e.to, e.text);
  return { src, sel: null };
}

/** Note lengths with a plain symbol, in beats (quarters): whole down to 32nd, dotted ones too. */
const STANDARD_BEATS = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.125];
/** About a third or two thirds of a beat (also after `fitMeasureLength` put it on its grid). */
const thirdish = (beats: number) => [1 / 3, 2 / 3].some((x) => Math.abs(beats - x) < 0.07);

/**
 * A triplet a scan broke: a stray rest of about a third of a beat between three
 * notes of the same length ("D E z/3 F", or "D E z3/8 F" after a fit). Take the
 * rest out, make the three notes a triplet again, give a note left at an odd
 * length (5/8) the next plain length that still fits, and fill the measure with
 * rests. Null when the measure doesn't look like that. `measure` counts from 1.
 */
export function restoreTriplet(env: Env, voice: number, measure: number): Edit | null {
  const { parsed, ctx } = env;
  if (!parsed.score.voices[voice]) return null;
  const toks = voiceTokens(parsed, voice, ctx).filter((t) => t.measure === measure - 1 && (isMusic(t) || t.kind === 'tuplet'));
  if (!toks.length || toks.some((t) => t.kind === 'tuplet')) return null;
  const beats = (t: VTok) => t.dur * 4; // quarters
  const ri = toks.findIndex((t, i) => t.kind === 'rest' && i > 0 && i < toks.length - 1 && thirdish(beats(t)));
  if (ri < 0) return null;
  const pitched = toks.map((_, i) => i).filter((i) => toks[i].kind !== 'rest');
  // Windows of three notes in a row, preferring one around the rest.
  const windows: number[][] = [];
  for (let s = 0; s + 2 < pitched.length; s++) windows.push(pitched.slice(s, s + 3));
  const rank = (w: number[]) => (w[0] < ri && ri < w[2] ? 0 : w[2] < ri ? 1 + (ri - w[2]) : 10 + (w[0] - ri));
  const win = windows
    .filter((w) => {
      const l = beats(toks[w[0]]);
      return l <= 2 && STANDARD_BEATS.includes(+l.toFixed(3)) && w.every((i) => Math.abs(beats(toks[i]) - l) < 1e-6);
    })
    .sort((a, b) => rank(a) - rank(b))[0];
  if (!win) return null;

  const target = ctx.meter * 4; // quarters in the measure
  const tripletLen = beats(toks[win[0]]) * 2;
  const edits: { from: number; to: number; text: string }[] = [];
  edits.push({ from: toks[ri].abs, to: toks[ri].absEnd, text: '' });
  edits.push({ from: toks[win[0]].abs, to: toks[win[0]].abs, text: '(3' });
  // The rest of the measure, outside the triplet and without the stray rest.
  const others = toks.filter((_, i) => i !== ri && !win.includes(i));
  let used = tripletLen;
  const lens = others.map((t) => beats(t));
  lens.forEach((l, k) => {
    if (STANDARD_BEATS.some((x) => Math.abs(x - l) < 1e-6)) return;
    const room = target - used - lens.reduce((s, x, j) => s + (j === k ? 0 : x), 0);
    // Back up to a whole beat if it fits (a note cut short by an earlier fit), else the next plain length.
    const whole = Math.ceil(l - 1e-6);
    const up =
      whole <= room + 1e-6 && STANDARD_BEATS.includes(whole)
        ? whole
        : [...STANDARD_BEATS].reverse().find((x) => x >= l - 1e-6 && x <= room + 1e-6);
    if (up !== undefined) lens[k] = up;
  });
  used += lens.reduce((s, x) => s + x, 0);
  if (used > target + 1e-6) return null;
  others.forEach((t, k) => {
    if (Math.abs(lens[k] - beats(t)) > 1e-6) edits.push({ from: t.abs, to: t.absEnd, text: withLen(t, lens[k] * 0.25, ctx.unit) });
  });
  if (target - used > 1e-6) {
    const last = toks[toks.length - 1];
    const fill = rests(ctx, used * 0.25, (target - used) * 0.25);
    edits.push({ from: last.absEnd, to: last.absEnd, text: ' ' + fill.join(' ') });
  }
  let src = env.src;
  for (const e of edits.sort((a, b) => b.from - a.from || (a.text ? 1 : -1))) src = splice(src, e.from, e.to, e.text);
  return { src, sel: null };
}

/** The marks written before the note (dynamics, trill, fermata, text…), as written. */
export function marksOf(env: Env, sel: Sel | null): string[] {
  const f = find(env, sel);
  if (!f) return [];
  return f.t.prefix.match(/![^!\s]*!|\+[^+\s]*\+|"[^"]*"|./g) ?? [];
}

/** Take out the n-th mark of `marksOf`. */
export function removeMark(env: Env, sel: Sel, n: number): Edit | null {
  const f = find(env, sel);
  if (!f) return null;
  const parts = f.t.prefix.match(/![^!\s]*!|\+[^+\s]*\+|"[^"]*"|./g) ?? [];
  if (n < 0 || n >= parts.length) return null;
  return replaceTok(env, sel, f.t, { prefix: parts.filter((_, i) => i !== n).join('') });
}

/** Slurs `( … )` in a voice: each opening and closing bracket, paired, with the notes they sit on. */
function slurPairs(env: Env, voice: number) {
  const toks = voiceTokens(env.parsed, voice, env.ctx);
  const pairs: { open: number; close: number | null; first: number | null; last: number | null }[] = [];
  const stack: (typeof pairs)[number][] = [];
  let lastNote: number | null = null;
  let waiting: (typeof pairs)[number][] = [];
  for (const t of toks) {
    const text = env.src.slice(t.abs, t.absEnd);
    if (t.kind === 'other' && text === '(') {
      const p = { open: t.abs, close: null, first: null, last: null };
      pairs.push(p);
      stack.push(p);
      waiting.push(p);
    } else if (t.kind === 'other' && text === ')') {
      const p = stack.pop();
      if (p) {
        p.close = t.abs;
        p.last = lastNote;
      }
    } else if (isMusic(t)) {
      for (const p of waiting) p.first = t.abs;
      waiting = [];
      lastNote = t.abs;
    }
  }
  return pairs;
}

/** Does a slur start or end on this note, and is it tied to the next? */
export function slurOf(env: Env, sel: Sel | null): { starts: boolean; ends: boolean; tie: boolean } {
  const f = find(env, sel);
  if (!f || !sel) return { starts: false, ends: false, tie: false };
  const pairs = slurPairs(env, sel.voice);
  return {
    starts: pairs.some((p) => p.first === sel.at),
    ends: pairs.some((p) => p.close !== null && p.last === sel.at),
    tie: f.t.tie,
  };
}

/** Take out the slur that starts (or ends) on this note: both of its brackets. */
export function removeSlur(env: Env, sel: Sel, side: 'start' | 'end'): Edit | null {
  const p = slurPairs(env, sel.voice).find((x) => (side === 'start' ? x.first === sel.at : x.close !== null && x.last === sel.at));
  if (!p) return null;
  const cuts = [p.open, p.close].filter((x): x is number => x !== null).sort((a, b) => b - a);
  let src = env.src;
  for (const at of cuts) src = splice(src, at, at + 1, '');
  return { src, sel: { ...sel, at: sel.at - cuts.filter((x) => x < sel.at).length } };
}

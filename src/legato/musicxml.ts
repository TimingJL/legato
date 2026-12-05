// MusicXML (score-partwise) → Legato text. Runs in the browser (DOMParser).
//
// Each (part, staff, voice) becomes one Legato voice. Pitches are converted to
// concert pitch; transposing parts get an `in:` attribute so they still display
// at written pitch.
import { unzipSync, strFromU8 } from 'fflate';
import { t as tr } from '../i18n';


const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMI = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_KEYS = ['Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m'];
const MEASURES_PER_LINE = 4;

interface Pitch {
  letter: number; // 0..6, C..B
  alter: number;
  octave: number;
  /** The file printed an accidental here, even when the key or bar already implies it. */
  print?: boolean;
}

interface LyricBit {
  text: string;
  syllabic: string;
  extend: boolean;
}

interface GraceNote {
  pitch: Pitch;
  len: string;
  slash: boolean;
  deco: string;
  slurStart: number;
  slurStop: number;
}

interface Event {
  pitches: Pitch[]; // empty = rest
  dur: number; // sounding length in quarter notes
  written?: number; // length as written inside a tuplet (defaults to dur)
  tieStart: boolean;
  tieStop: boolean;
  /** How many slurs begin and end on this note (ABC `(` and `)`). */
  slurStart: number;
  slurStop: number;
  prefix: string; // decorations, tuplet markers, inline fields
  graces: GraceNote[];
  /** Verse 1 at index 0. A missing verse is an empty slot. */
  lyricVerses: LyricBit[];
}

interface VoiceKey {
  part: number;
  staff: string;
  voice: string;
}

interface Transpose {
  diatonic: number;
  chromatic: number;
}

const TRANSPOSITION_BY_SEMI: Record<number, string> = {
  2: 'Bb',
  9: 'Eb',
  7: 'F',
  3: 'A',
  5: 'G',
  14: 'Bb-low',
  21: 'Eb-low',
  12: 'octave',
};

export class MusicXmlError extends Error {}

// ---------- file handling ----------

/** Extract the MusicXML document text from a .musicxml/.xml or compressed .mxl file. */
export async function readMusicXml(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b; // "PK"
  if (!isZip) return new TextDecoder().decode(buf);

  const files = unzipSync(buf);
  const container = files['META-INF/container.xml'];
  let root: string | undefined;
  if (container) {
    const m = strFromU8(container).match(/full-path="([^"]+)"/);
    root = m?.[1];
  }
  root ??= Object.keys(files).find((n) => !n.startsWith('META-INF') && /\.(musicxml|xml)$/i.test(n));
  if (!root || !files[root]) throw new MusicXmlError(tr("壓縮檔裡找不到 MusicXML 內容"));
  return strFromU8(files[root]);
}

export function isMusicXmlFile(file: File): boolean {
  return /\.(musicxml|mxl)$/i.test(file.name) || file.type.includes('musicxml');
}

// ---------- helpers ----------

const child = (el: Element | null | undefined, name: string) =>
  el ? (Array.from(el.children).find((c) => c.localName === name) ?? null) : null;
const children = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
const text = (el: Element | null | undefined, name: string) => child(el, name)?.textContent?.trim() ?? '';
const num = (el: Element | null | undefined, name: string, fallback = 0) => {
  const t = text(el, name);
  return t === '' ? fallback : Number(t);
};

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** Quarter-note length → ABC length suffix with L:1/4. */
function lengthSuffix(quarters: number): string {
  // Express as a fraction with a small denominator.
  let den = 1;
  while (den <= 64 && Math.abs(quarters * den - Math.round(quarters * den)) > 1e-6) den *= 2;
  if (den > 64) den = 48; // tuplet leftovers; abcjs accepts odd fractions
  let n = Math.round(quarters * den);
  const g = gcd(n, den);
  n /= g;
  den /= g;
  if (den === 1) return n === 1 ? '' : String(n);
  return n === 1 ? `/${den}` : `${n}/${den}`;
}

function midi(p: Pitch): number {
  return (p.octave + 1) * 12 + LETTER_SEMI[p.letter] + p.alter;
}

/** Transpose a spelled pitch by a diatonic step count and a chromatic semitone count. */
function transposePitch(p: Pitch, t: Transpose): Pitch {
  const steps = p.letter + t.diatonic;
  const letter = ((steps % 7) + 7) % 7;
  const octave = p.octave + Math.floor(steps / 7);
  const target = midi(p) + t.chromatic;
  const natural = (octave + 1) * 12 + LETTER_SEMI[letter];
  return { letter, octave, alter: target - natural, print: p.print };
}

function abcPitch(p: Pitch): string {
  const name = LETTERS[p.letter];
  if (p.octave >= 5) return name.toLowerCase() + "'".repeat(p.octave - 5);
  return name + ','.repeat(Math.max(0, 4 - p.octave));
}

function accidentalMark(alter: number): string {
  return ['__', '_', '=', '^', '^^'][alter + 2] ?? '';
}

function keyAlters(fifths: number): Map<string, number> {
  const m = new Map<string, number>();
  if (fifths > 0) SHARP_ORDER.slice(0, fifths).forEach((l) => m.set(l, 1));
  if (fifths < 0) [...SHARP_ORDER].reverse().slice(0, -fifths).forEach((l) => m.set(l, -1));
  return m;
}

function keyName(fifths: number, mode: string): string {
  const i = Math.max(-7, Math.min(7, fifths)) + 7;
  return mode === 'minor' ? MINOR_KEYS[i] : MAJOR_KEYS[i];
}

function clefName(clef: Element | null): string {
  if (!clef) return 'treble';
  const sign = text(clef, 'sign');
  const line = num(clef, 'line', sign === 'F' ? 4 : 2);
  const oct = num(clef, 'clef-octave-change', 0);
  if (sign === 'G') return oct === -1 ? 'treble-8' : 'treble';
  if (sign === 'F') return 'bass';
  if (sign === 'C') return line === 4 ? 'tenor' : 'alto';
  if (sign === 'percussion') return 'perc';
  return 'treble';
}

function guessInstrument(name: string): string {
  const n = name.toLowerCase();
  const table: [RegExp, string][] = [
    [/sop|alt|ten|bass|bari|choir|chorus|voice|vocal|^[satb]\.?$|女|男|聲|合唱/, 'choir'],
    [/piano|pno|鋼琴|keyboard/, 'piano'],
    [/organ|管風琴/, 'organ'],
    [/violin|vln|小提琴/, 'violin'],
    [/viola|vla|中提琴/, 'viola'],
    [/cello|vc|大提琴/, 'cello'],
    [/contrabass|double bass|kb|低音提琴/, 'contrabass'],
    [/guitar|gtr|吉他/, 'guitar'],
    [/flute|fl\.?$|長笛/, 'flute'],
    [/clarinet|cl\.?$|單簧管|豎笛/, 'clarinet'],
    [/trumpet|tpt|小號/, 'trumpet'],
    [/xylophone|木琴/, 'xylophone'],
    [/marimba|馬林巴/, 'marimba'],
    [/glockenspiel|鐵琴/, 'glockenspiel'],
    [/vibraphone|顫音琴/, 'vibraphone'],
    [/strings|弦樂/, 'strings'],
  ];
  // "Bass" alone is the choir part; electric/bass guitar is caught first.
  if (/bass guitar|electric bass|貝斯/.test(n)) return 'bass';
  return table.find(([re]) => re.test(n))?.[1] ?? 'piano';
}

/** How long each measure of a part runs (its longest voice), in quarter notes. */
function measureLengths(part: Element): number[] {
  let divisions = 1;
  let meterLen = 4;
  return children(part, 'measure').map((m) => {
    const sums = new Map<string, number>();
    const add = (el: Element, q: number) => {
      const k = `${text(el, 'staff') || '1'}|${text(el, 'voice') || '1'}`;
      sums.set(k, (sums.get(k) ?? 0) + q);
    };
    for (const el of Array.from(m.children)) {
      if (el.localName === 'attributes') {
        divisions = num(el, 'divisions', divisions);
        const time = child(el, 'time');
        const beats = text(time, 'beats');
        const type = text(time, 'beat-type');
        if (beats && type) meterLen = (Number(beats) * 4) / Number(type);
      } else if (el.localName === 'note') {
        if (child(el, 'grace') || child(el, 'cue') || child(el, 'chord')) continue;
        const measureRest = child(el, 'rest')?.getAttribute('measure') === 'yes';
        add(el, measureRest ? meterLen : num(el, 'duration') / divisions);
      } else if (el.localName === 'forward') {
        add(el, num(el, 'duration') / divisions);
      }
    }
    return Math.max(0, ...sums.values());
  });
}

// ---------- conversion ----------

/**
 * A tuplet with fewer notes than it says ("3 in the time of 2" with only two
 * notes, as scans often leave it) can't be drawn and throws off the rest of the
 * measure: its notes become plain notes of their written length.
 */
function breakIncompleteTuplets(list: Event[]) {
  for (let i = 0; i < list.length; i++) {
    const m = list[i].prefix.match(/\((\d+)/);
    if (!m) continue;
    let n = 0;
    while (i + n < list.length && list[i + n].written !== undefined && (n === 0 || !/\(\d/.test(list[i + n].prefix))) n++;
    if (n >= Number(m[1])) continue;
    list[i].prefix = list[i].prefix.replace(/\(\d+/, '');
    for (let j = i; j < i + n; j++) {
      list[j].dur = list[j].written!;
      list[j].written = undefined;
    }
  }
}

/**
 * A scan can split a tuplet across voices and leave a short gap between its
 * notes: "(3 D E", a rest, then F still marked as part of the tuplet. Merged
 * back onto one timeline, that gap is a rest of a third of a beat that throws
 * the rest of the measure off. When dropping such rests (each shorter than the
 * tuplet's notes) leaves the tuplet with all its notes, drop them.
 */
function healSplitTuplets(list: Event[]) {
  for (let i = 0; i < list.length; i++) {
    const m = list[i].prefix.match(/\((\d+)/);
    if (!m || list[i].written === undefined) continue;
    const want = Number(m[1]);
    const unit = list[i].dur;
    let have = 1;
    const gaps: number[] = [];
    for (let j = i + 1; j < list.length && have < want; j++) {
      const e = list[j];
      if (/\(\d/.test(e.prefix)) break; // another tuplet starts
      if (e.written !== undefined && e.pitches.length) have++;
      else if (!e.pitches.length && e.written === undefined && e.dur < unit - 1e-6 && !e.lyricVerses.length) gaps.push(j);
      else break;
    }
    if (have < want || !gaps.length) continue;
    for (const j of gaps.reverse()) list.splice(j, 1);
  }
}

/** Lengths one rest can show: plain, dotted and double-dotted notes (quarters). */
const REST_SIZES = [4, 3.5, 3, 2, 1.75, 1.5, 1, 0.875, 0.75, 0.5, 0.375, 0.25, 0.125, 0.0625];

/**
 * A keyboard staff's extra voices are the other notes of its chords. Put them
 * back on one timeline. A voice that only rests is ignored, so a single voice
 * keeps its tuplets and ties. Sung parts are not merged: a second voice there
 * is another singer.
 */
function mergeVoiceEvents(lists: Event[][]): Event[] {
  const pitched = lists.filter((l) => l.some((e) => e.pitches.length > 0));
  if (pitched.length <= 1) return pitched[0] ?? lists.find((l) => l.length) ?? [];

  const timelines = pitched.map((events) => {
    let t = 0;
    return events.map((e) => {
      const start = t;
      t += e.dur;
      return { start, end: t, e };
    });
  });
  const cuts = [
    ...new Set(timelines.flatMap((tl) => tl.flatMap((s) => [s.start, s.end])).map((t) => Math.round(t * 1e6) / 1e6)),
  ].sort((a, b) => a - b);

  const out: Event[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    if (b - a < 1e-6) continue;
    const pitches: Pitch[] = [];
    const seen = new Set<number>();
    let prefix = '';
    let lyricVerses: LyricBit[] = [];
    let graces: GraceNote[] = [];
    let tieStart = false;
    let tieStop = false;
    let slurStart = 0;
    let slurStop = 0;
    let written: number | undefined;
    let writers = 0;
    let sounding = false;
    for (const tl of timelines) {
      const seg = tl.find((s) => s.start < b - 1e-6 && s.end > a + 1e-6);
      if (!seg?.e.pitches.length) continue;
      sounding = true;
      for (const p of seg.e.pitches) {
        const m = midi(p);
        if (seen.has(m)) continue;
        seen.add(m);
        pitches.push(p);
      }
      const startsHere = seg.start >= a - 1e-6;
      const endsHere = seg.end <= b + 1e-6;
      if (!startsHere) tieStop = true;
      else {
        if (seg.e.prefix && !prefix) prefix = seg.e.prefix;
        if (seg.e.lyricVerses.length && !lyricVerses.length) lyricVerses = seg.e.lyricVerses;
        if (seg.e.graces.length) graces = seg.e.graces;
        if (seg.e.tieStop) tieStop = true;
        slurStart += seg.e.slurStart;
      }
      if (!endsHere) tieStart = true;
      else if (seg.e.tieStart) tieStart = true;
      if (endsHere) slurStop += seg.e.slurStop;
      if (startsHere && endsHere && seg.e.written !== undefined) {
        written = seg.e.written;
        writers++;
      }
    }
    pitches.sort((p, q) => midi(p) - midi(q));
    out.push({
      pitches: sounding ? pitches : [],
      dur: b - a,
      written: writers === 1 ? written : undefined,
      tieStart: sounding && tieStart,
      tieStop: sounding && tieStop,
      slurStart: sounding ? slurStart : 0,
      slurStop: sounding ? slurStop : 0,
      prefix: sounding ? prefix : '',
      graces: sounding ? graces : [],
      lyricVerses: sounding ? lyricVerses : [],
    });
  }
  const merged: Event[] = [];
  for (const e of out) {
    const prev = merged[merged.length - 1];
    const bothRests = prev && !prev.pitches.length && !e.pitches.length && !e.prefix && !e.lyricVerses.length;
    const same =
      prev &&
      prev.pitches.length === e.pitches.length &&
      prev.pitches.every((p, n) => p.letter === e.pitches[n].letter && midi(p) === midi(e.pitches[n]));
    if (prev && (bothRests || (prev.tieStart && e.tieStop && same && !e.prefix && !e.lyricVerses.length))) {
      prev.dur += e.dur;
      prev.tieStart = e.tieStart;
      prev.slurStop += e.slurStop;
      if (e.prefix) prev.prefix += e.prefix;
      if (!prev.lyricVerses.length) prev.lyricVerses = e.lyricVerses;
      prev.written = undefined;
    } else merged.push({ ...e, pitches: [...e.pitches] });
  }
  return merged;
}

/**
 * Slurs are numbered and can cross a bar line. `(` opens one, `)` closes it.
 * A slur reprinted at a system break is a stop and a start of the same number
 * on one note: it is still one slur, so it stays open.
 */
function slurChange(openByVoice: Map<string, Set<string>>, voice: string, notations: Element | null): { start: number; stop: number } {
  const open = openByVoice.get(voice) ?? new Set<string>();
  openByVoice.set(voice, open);
  if (!notations) return { start: 0, stop: 0 };
  const starting = new Set<string>();
  const stopping = new Set<string>();
  for (const s of children(notations, 'slur')) {
    const num = s.getAttribute('number') || '1';
    const type = s.getAttribute('type');
    if (type === 'start') starting.add(num);
    else if (type === 'stop') stopping.add(num);
    else if (type === 'continue' && !open.has(num)) starting.add(num);
  }
  let start = 0;
  let stop = 0;
  for (const num of stopping) {
    if (starting.has(num)) {
      starting.delete(num);
      if (!open.has(num)) {
        open.add(num);
        start++;
      }
      continue;
    }
    if (open.delete(num)) stop++;
  }
  for (const num of starting) {
    if (open.has(num)) continue;
    open.add(num);
    start++;
  }
  return { start, stop };
}

/** Text above a note, for a mark the music font has no symbol for. */
function anno(raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim().replace(/"/g, "'");
  return t ? `"^${t}"` : '';
}

const DRAWN_DYNAMICS = new Set(['pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'sfz']);

function dynToken(name: string): string {
  const n = name.toLowerCase();
  return DRAWN_DYNAMICS.has(n) ? `!${n}!` : anno(n);
}

function dynamicsMarks(dyn: Element): string {
  let s = '';
  for (const c of Array.from(dyn.children)) {
    s += c.localName === 'other-dynamics' ? anno(c.textContent ?? '') : dynToken(c.localName);
  }
  return s;
}

/** D.C., D.S., Fine, segno and coda, written however the page spells them. */
function navigationDeco(raw: string): string | null {
  const n = raw.toLowerCase().replace(/\./g, '').replace(/\s+/g, '');
  if (n === 'dc' || n === 'dacapo') return '!D.C.!';
  if (n === 'dcalfine' || n === 'dacapoalfine') return '!D.C.alfine!';
  if (n === 'dcalcoda' || n === 'dacapoalcoda') return '!D.C.alcoda!';
  if (n === 'ds' || n === 'dalsegno') return '!D.S.!';
  if (n === 'dsalfine' || n === 'dalsegnoalfine') return '!D.S.alfine!';
  if (n === 'dsalcoda' || n === 'dalsegnoalcoda') return '!D.S.alcoda!';
  if (n === 'fine') return '!fine!';
  if (n === 'segno' || n === 'tosegno') return '!segno!';
  if (n === 'coda' || n === 'tocoda') return '!coda!';
  return null;
}

/**
 * A direction word. A syllable already sitting in the lyric line is not written
 * again above the note. Everything else stays.
 */
function wordMark(raw: string, lyricWords: Set<string>, title: string, partName: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const nav = navigationDeco(s);
  if (nav) return nav;
  if (/^\d+$/.test(s)) return '';
  if (title && s.toLowerCase() === title.toLowerCase()) return '';
  if (partName && s.toLowerCase() === partName.toLowerCase()) return '';
  if (lyricWords.has(s)) return '';
  const dyn = s.toLowerCase().replace(/\s+/g, '');
  if (DRAWN_DYNAMICS.has(dyn)) return `!${dyn}!`;
  return anno(s);
}

const ARTIC: Record<string, string> = {
  accent: '!accent!',
  'strong-accent': '!marcato!',
  staccato: '.',
  tenuto: '!tenuto!',
  'detached-legato': '!tenuto!.',
  staccatissimo: '!wedge!',
  spiccato: '!wedge!',
  'breath-mark': '!breath!',
  caesura: anno('∥'),
  stress: '!accent!',
  unstress: anno('unstress'),
  'soft-accent': '!tenuto!',
  scoop: '!slide!',
  plop: anno('plop'),
  doit: anno('doit'),
  falloff: anno('falloff'),
};

/** Trill marks (`!trill!`, and the start and end of a trill line) taken out of some music text. */
export function withoutTrills(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text.replace(/[!+]trill[()]?[!+]/g, () => {
    removed++;
    return '';
  });
  return { text: out, removed };
}

function ornamentMarks(orn: Element): string {
  let s = '';
  for (const c of Array.from(orn.children)) {
    const n = c.localName;
    if (n === 'trill-mark' || n === 'shake') s += '!trill!';
    else if (n === 'mordent') s += '!mordent!';
    else if (n === 'inverted-mordent') s += '!uppermordent!';
    else if (n === 'turn' || n === 'delayed-turn' || n === 'vertical-turn') s += '!turn!';
    else if (n === 'inverted-turn') s += '!invertedturn!';
    else if (n === 'schleifer') s += '!slide!';
    else if (n === 'wavy-line') s += c.getAttribute('type') === 'stop' ? '!trill)!' : '!trill(!';
    else if (n === 'tremolo') {
      const marks = Math.max(1, Math.min(4, Number(c.textContent) || 1));
      s += `!${'/'.repeat(marks)}!`;
    } else if (n === 'other-ornament') s += anno(c.textContent || 'ornament');
    else s += anno(n);
  }
  return s;
}

function technicalMarks(tech: Element): string {
  let s = '';
  for (const c of Array.from(tech.children)) {
    const n = c.localName;
    const body = (c.textContent || '').trim();
    if (n === 'up-bow') s += '!upbow!';
    else if (n === 'down-bow') s += '!downbow!';
    else if (n === 'harmonic') s += '!style=harmonic!';
    else if (n === 'open-string') s += '!open!';
    else if (n === 'stopped') s += '!+!';
    else if (n === 'snap-pizzicato') s += '!snap!';
    else if (n === 'thumb-position') s += '!thumb!';
    else if ((n === 'fingering' || n === 'pluck') && /^[0-5]$/.test(body)) s += `!${body}!`;
    else if (n === 'fret' && body) s += anno(`fret ${body}`);
    else if (n === 'string' && body) s += anno(`str ${body}`);
    else s += anno(body || n);
  }
  return s;
}

/** Every notation on a note, other than ties, slurs and tuplets. */
function notationMarks(el: Element, notations: Element | null): string {
  let s = '';
  const head = text(el, 'notehead');
  if (head === 'x' || head === 'cross' || head === 'circle-x') s += '!style=x!';
  else if (head === 'diamond') s += '!style=harmonic!';
  else if (head === 'triangle') s += '!style=triangle!';
  else if (head === 'slash') s += '!style=rhythm!';
  else if (head && head !== 'normal' && head !== 'none') s += anno(head);
  if (child(el, 'accidental')?.getAttribute('parentheses') === 'yes') s += '!courtesy!';
  if (!notations) return s;
  const art = child(notations, 'articulations');
  if (art) for (const c of Array.from(art.children)) s += ARTIC[c.localName] ?? anno(c.textContent || c.localName);
  const orn = child(notations, 'ornaments');
  if (orn) s += ornamentMarks(orn);
  const tech = child(notations, 'technical');
  if (tech) s += technicalMarks(tech);
  const dyn = child(notations, 'dynamics');
  if (dyn) s += dynamicsMarks(dyn);
  for (const f of children(notations, 'fermata')) s += f.getAttribute('type') === 'inverted' ? '!invertedfermata!' : '!fermata!';
  if (child(notations, 'arpeggiate')) s += '!arpeggio!';
  if (child(notations, 'non-arpeggiate')) s += anno('non arp.');
  for (const g of [...children(notations, 'glissando'), ...children(notations, 'slide')]) {
    s += g.getAttribute('type') === 'stop' ? '!glissando)!' : '!glissando(!';
  }
  if (child(notations, 'accidental-mark')) s += '!editorial!';
  return s;
}

function lyricVersesOf(el: Element): LyricBit[] {
  const byNum = new Map<number, LyricBit>();
  for (const l of children(el, 'lyric')) {
    const n = Number(l.getAttribute('number') ?? '1') || 1;
    byNum.set(n, {
      text: text(l, 'text'),
      syllabic: text(l, 'syllabic') || 'single',
      extend: !!child(l, 'extend'),
    });
  }
  if (!byNum.size) return [];
  const max = Math.max(...byNum.keys());
  const out: LyricBit[] = [];
  for (let i = 1; i <= max; i++) out.push(byNum.get(i) ?? { text: '', syllabic: 'single', extend: false });
  return out;
}

function graceLen(typeName: string): string {
  if (typeName === '16th') return '/';
  if (typeName === '32nd') return '//';
  if (typeName === '64th') return '///';
  return '';
}

function soundMarks(el: Element): string {
  let s = '';
  if (el.getAttribute('dacapo') === 'yes') s += '!D.C.!';
  if (el.getAttribute('fine') === 'yes') s += '!fine!';
  if (el.getAttribute('segno')) s += '!segno!';
  if (el.getAttribute('dalsegno')) s += '!D.S.!';
  if (el.getAttribute('tocoda') || el.getAttribute('coda')) s += '!coda!';
  return s;
}

const BEAT_QUARTERS: Record<string, number> = {
  long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125,
};

/** A metronome mark → quarter notes per minute. */
function metronomeBpm(el: Element): number | null {
  const unit = text(el, 'beat-unit');
  const per = Number(text(el, 'per-minute'));
  const q = BEAT_QUARTERS[unit];
  if (!q || !Number.isFinite(per) || per <= 0) return null;
  const dots = children(el, 'beat-unit-dot').length;
  const beat = q * (dots >= 2 ? 1.75 : dots === 1 ? 1.5 : 1);
  return Math.round(per * beat);
}

function emptyEvent(dur: number): Event {
  return { pitches: [], dur, tieStart: false, tieStop: false, slurStart: 0, slurStop: 0, prefix: '', graces: [], lyricVerses: [] };
}

/** Split rests no single rest symbol can show (two and a half beats, say) into ones that can. */
function splitRests(list: Event[]) {
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.pitches.length || e.written !== undefined || REST_SIZES.some((x) => Math.abs(x - e.dur) < 1e-6)) continue;
    const parts: number[] = [];
    let left = e.dur;
    for (const size of REST_SIZES) {
      while (left >= size - 1e-6) {
        parts.push(size);
        left -= size;
      }
    }
    if (left > 1e-6) continue; // not a whole number of 64ths: leave it
    list.splice(
      i,
      1,
      ...parts.map((dur, j) => ({
        ...e,
        dur,
        prefix: j === 0 ? e.prefix : '',
        slurStart: j === 0 ? e.slurStart : 0,
        slurStop: j === parts.length - 1 ? e.slurStop : 0,
        graces: j === 0 ? e.graces : [],
        lyricVerses: j === 0 ? e.lyricVerses : [],
      })),
    );
    i += parts.length - 1;
  }
}

/** Can ABC write this length (quarters) as a plain note? Only halves, quarters… of a beat. */
// (Merged timelines are rounded to a millionth of a beat, so allow a little.)
const writable = (q: number) => Math.abs(q * 64 - Math.round(q * 64)) < 1e-3;

/**
 * Make one voice's measure exactly `target` long in lengths ABC can write.
 * A misread measure (a tuplet split across voices, a rest of a third of a beat)
 * would otherwise come out too long, and every later bar of that part would be
 * late. Note ends move to the nearest 32nd and the last one to the bar line; a
 * whole tuplet that keeps its length stays a tuplet. Returns whether it changed.
 */
function fitMeasure(list: Event[], target: number): boolean {
  const GRID = 8; // per quarter: 32nd notes
  // Slivers of rest left by merging voices' timelines are nothing.
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (!e.pitches.length && e.dur < 1e-4 && !e.prefix && !e.lyricVerses.length) list.splice(i, 1);
  }
  // A tuplet ("(3" and the notes after it that carry a written length) moves as one.
  const blocks: Event[][] = [];
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    if (/\(\d/.test(list[i].prefix) && list[i].written !== undefined)
      while (j < list.length && list[j].written !== undefined && !/\(\d/.test(list[j].prefix)) j++;
    blocks.push(list.slice(i, j));
    i = j;
  }
  const len = (b: Event[]) => b.reduce((s, e) => s + e.dur, 0);
  const total = blocks.reduce((s, b) => s + len(b), 0);
  // Nothing at all long (a sliver carrying a mark) takes no time: fine as it is.
  const plainOk = (b: Event[]) =>
    len(b) < 1e-4 || (b.length > 1 ? writable(len(b)) : writable(b[0].written ?? b[0].dur));
  if (Math.abs(total - target) < 1e-4 && blocks.every(plainOk)) return false;

  const out: Event[] = [];
  let at = 0;
  let end = 0;
  blocks.forEach((b, k) => {
    if (len(b) < 1e-4) {
      out.push(...b);
      return;
    }
    end += len(b);
    const to = k === blocks.length - 1 ? target : Math.min(target, Math.max(at, Math.round(end * GRID) / GRID));
    const room = to - at;
    if (room < 1e-6) return; // squeezed out
    if (b.length > 1 && Math.abs(room - len(b)) < 1e-6) out.push(...b);
    else {
      // Plain notes sharing the room on the grid; a tuplet that had to stretch loses its marker.
      const each = Math.max(1 / GRID, Math.floor((room / b.length) * GRID) / GRID);
      let left = room;
      b.forEach((e, j) => {
        const d = j === b.length - 1 ? left : Math.min(each, left);
        if (d < 1e-6) return;
        e.prefix = e.prefix.replace(/\(\d+(:\d+)*/, '');
        e.dur = d;
        e.written = undefined;
        out.push(e);
        left -= d;
      });
    }
    at = to;
  });
  list.splice(0, list.length, ...out);
  return true;
}

/**
 * Scanned scores often call every sung part just "Voice". Four such parts are
 * soprano, alto, tenor and bass, top to bottom; otherwise they get numbers.
 * Any names still the same are told apart with numbers too.
 */
function nameVoices(voices: VoiceOut[]) {
  const generic = (n: string) => /^(voice|vocals?|part|staff|聲部|人聲)?[\s-]*\d*$/i.test(n.trim());
  const sung = voices.filter((v) => v.instrument === 'choir' && generic(v.name));
  if (sung.length === 4) sung.forEach((v, i) => (v.name = ['Soprano', 'Alto', 'Tenor', 'Bass'][i]));
  else if (sung.length > 1) sung.forEach((v, i) => (v.name = `Voice ${i + 1}`));
  const seen = new Map<string, number>();
  for (const v of voices) {
    const n = (seen.get(v.name) ?? 0) + 1;
    seen.set(v.name, n);
    if (n > 1) v.name = `${v.name} ${n}`;
  }
}

interface VoiceOut {
  key: VoiceKey;
  name: string;
  clef: string;
  instrument: string;
  transposition: string;
  measures: string[];
  lyrics: string[][][]; // measure → verse → syllable tokens
  hasLyrics: boolean;
}

export function musicXmlToLegato(xml: string, fallbackTitle = tr("匯入的譜")): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new MusicXmlError(tr("這不是有效的 MusicXML 檔"));
  const root = doc.documentElement;
  if (root.localName === 'score-timewise') {
    throw new MusicXmlError(tr("暫不支援 score-timewise 格式的 MusicXML，請另存成一般（partwise）格式"));
  }
  if (root.localName !== 'score-partwise') throw new MusicXmlError(tr("這不是 MusicXML 樂譜檔"));
  // A first/second ending only means something next to a repeat. Without one
  // anywhere, an ending bracket is a misreading (a scan took a measure number
  // or a slur for one), and keeping it would draw a bracket over nothing.
  const endingsMean = root.querySelector('repeat') !== null;

  const title =
    text(child(root, 'work'), 'work-title') || text(root, 'movement-title') || fallbackTitle;
  const creators = children(child(root, 'identification') ?? root, 'creator');
  const composer = creators.find((c) => c.getAttribute('type') === 'composer')?.textContent?.trim();
  const lyricist = creators.find((c) => c.getAttribute('type') === 'lyricist')?.textContent?.trim();

  const partNames = new Map<string, string>();
  for (const sp of root.querySelectorAll('part-list > score-part')) {
    partNames.set(sp.getAttribute('id') ?? '', text(sp, 'part-name') || text(sp, 'part-abbreviation'));
  }

  const parts = children(root, 'part');
  if (parts.length === 0) throw new MusicXmlError(tr("檔案裡沒有任何聲部"));

  let headerKey: { fifths: number; mode: string } | null = null;
  let headerMeter = '4/4';
  let headerTempo: number | null = null;
  const voices: VoiceOut[] = [];
  // Measures of a voice reshaped to fit the meter (listed for checking).
  const fitted: { out: VoiceOut; measure: number }[] = [];
  // Every part gets each measure as long as the longest part has it, so the bar
  // lines of all parts line up even when one part is short a beat (common after
  // scanning a PDF).
  const scoreLengths: number[] = [];
  for (const part of parts) {
    measureLengths(part).forEach((q, i) => (scoreLengths[i] = Math.max(scoreLengths[i] ?? 0, q)));
  }

  parts.forEach((part, pi) => {
    const partName = partNames.get(part.getAttribute('id') ?? '') || tr("聲部 {p0}", { p0: pi + 1 });
    const measures = children(part, 'measure');

    // Pass 1: which (staff, voice) pairs have notes (voices of nothing but rests,
    // common in scanned scores, are left out), how many measures each plays in,
    // and each staff's clef where its music starts (scanned scores often open
    // with a default clef that changes before the first note).
    const keys: string[] = [];
    const playedIn = new Map<string, number>();
    const clefs = new Map<string, string>();
    const startMeasure = new Map<string, number>(); // staff → first measure with notes
    const nowClef = new Map<string, string>();
    measures.forEach((m, mi) => {
      const here = new Set<string>();
      for (const el of Array.from(m.children)) {
        if (el.localName === 'attributes') {
          for (const c of children(el, 'clef')) nowClef.set(c.getAttribute('number') ?? '1', clefName(c));
        } else if (el.localName === 'note') {
          if (child(el, 'grace') || child(el, 'cue') || child(el, 'rest')) continue;
          const staff = text(el, 'staff') || '1';
          const k = `${staff}|${text(el, 'voice') || '1'}`;
          if (!keys.includes(k)) keys.push(k);
          here.add(k);
          if (!clefs.has(staff)) {
            clefs.set(staff, nowClef.get(staff) ?? 'treble');
            startMeasure.set(staff, mi);
          }
        }
      }
      here.forEach((k) => playedIn.set(k, (playedIn.get(k) ?? 0) + 1));
    });
    for (const [s, c] of nowClef) if (!clefs.has(s)) clefs.set(s, c);

    // A sung part in treble clef that turns into treble-8 for good is a tenor part
    // whose first "8" the scan missed: those first measures are an octave lower.
    // Likewise a treble-8 part that turns into plain treble on some lines and back
    // (or to the end): the small "8" was missed there, not a real clef change.
    const octaveDown = new Map<string, Set<number>>(); // staff → measures read an octave too high
    const lower = (st: string, from: number, to: number) => {
      const set = octaveDown.get(st) ?? new Set<number>();
      for (let i = from; i < to; i++) set.add(i);
      octaveDown.set(st, set);
    };
    if (guessInstrument(partNames.get(part.getAttribute('id') ?? '') ?? '') === 'choir') {
      const changes = new Map<string, { mi: number; clef: string }[]>();
      measures.forEach((m, mi) => {
        for (const a of children(m, 'attributes')) {
          for (const c of children(a, 'clef')) {
            const st = c.getAttribute('number') ?? '1';
            const list = changes.get(st) ?? [];
            if (list[list.length - 1]?.clef !== clefName(c)) list.push({ mi, clef: clefName(c) });
            changes.set(st, list);
          }
        }
      });
      for (const [st, list] of changes) {
        if (list.length === 2 && list[0].clef === 'treble' && list[1].clef === 'treble-8') {
          lower(st, 0, list[1].mi);
          clefs.set(st, 'treble-8');
        } else if (clefs.get(st) === 'treble-8') {
          const from = startMeasure.get(st) ?? 0;
          list.forEach((c, i) => {
            if (c.clef === 'treble' && c.mi > from) lower(st, c.mi, list[i + 1]?.mi ?? measures.length);
          });
        }
      }
    }
    if (keys.length === 0) keys.push('1|1'); // an empty part still gets its measures

    // Audiveris splits one staff into several voices. On a keyboard those are
    // chord tones, so they become one hand. In a choir a second voice is another
    // singer and stays; only a voice that barely sings is folded into the main one.
    keys.sort((a, b) => {
      const [sa, va] = a.split('|').map(Number);
      const [sb, vb] = b.split('|').map(Number);
      return sa - sb || va - vb;
    });
    const keyboard = guessInstrument(partName) === 'piano' || guessInstrument(partName) === 'organ';
    const fullestOn = (staff: string) =>
      keys
        .filter((k) => k.startsWith(`${staff}|`))
        .reduce((a, b) => ((playedIn.get(b) ?? 0) >= (playedIn.get(a) ?? 0) ? b : a));
    const staffIds = [...new Set(keys.map((k) => k.split('|')[0]))];
    const mainKey = new Map(staffIds.map((s) => [s, fullestOn(s)]));
    const foldInto = new Map<string, string>();
    if (!keyboard) {
      for (const k of keys) {
        const main = fullestOn(k.split('|')[0]);
        if (k !== main && (playedIn.get(k) ?? 0) < 0.3 * (playedIn.get(main) ?? 0)) foldInto.set(k, main);
      }
    }
    const ownKeys = keyboard ? staffIds.map((s) => mainKey.get(s)!) : keys.filter((k) => !foldInto.has(k));

    const staves = new Set(ownKeys.map((k) => k.split('|')[0]));
    const outs: VoiceOut[] = ownKeys.map((k) => {
      const [staff, voice] = k.split('|');
      const sameStaff = ownKeys.filter((x) => x.startsWith(`${staff}|`));
      let name = partName;
      if (staves.size > 1) name += keyboard ? (staff === '1' ? ' RH' : ' LH') : ` ${staff}`;
      if (sameStaff.length > 1) name += `-${sameStaff.indexOf(k) + 1}`;
      return {
        key: { part: pi, staff, voice },
        name,
        clef: clefs.get(staff) ?? 'treble',
        instrument: guessInstrument(partName),
        transposition: 'C',
        measures: [],
        lyrics: [],
        hasLyrics: false,
      };
    });

    // Pass 2: events.
    let divisions = 1;
    let fifths = 0;
    let transpose: Transpose = { diatonic: 0, chromatic: 0 };
    let meterLen = 4; // quarters per measure
    const lastTied = new Map<string, boolean[]>();
    const openSlurs = new Map<string, Set<string>>();
    const pendingMark = new Map<string, string>(); // staff → marks waiting for the next note
    const lastDynamic = new Map<string, string>(); // staff → the dynamic given last in this measure
    const pendingGraces = new Map<string, GraceNote[]>();
    const openWedge = new Map<string, 'crescendo' | 'diminuendo'>();
    let lastTempo = headerTempo;
    let carryLeft = ''; // an ending that the file put on the previous bar line
    const lyricWords = new Set<string>();
    for (const m of measures) {
      for (const e of Array.from(m.getElementsByTagName('*'))) {
        if (e.localName === 'text' && e.parentElement?.localName === 'lyric') {
          const t = e.textContent?.trim();
          if (t) lyricWords.add(t);
        }
      }
    }
    // Scans often give the same dynamic twice ("mp mp"): a mark already waiting
    // for this staff's next note isn't added again.
    const addMark = (staff: string, mark: string) => {
      if (!mark) return;
      const have = pendingMark.get(staff) ?? '';
      const fresh = (mark.match(/![^!]*!|[^!]+/g) ?? []).filter((t) => !(t.startsWith('!') && have.includes(t)));
      pendingMark.set(staff, have + fresh.join(''));
    };
    const noteTempo = (staff: string, q: number) => {
      const bpm = Math.round(q);
      if (!Number.isFinite(bpm) || bpm <= 0) return;
      if (headerTempo === null) {
        headerTempo = bpm;
        lastTempo = bpm;
        return;
      }
      if (bpm === lastTempo) return;
      lastTempo = bpm;
      addMark(staff, `[Q:1/4=${bpm}]`);
    };
    // Each staff's clef so far: a later change is written where it happens.
    const curClef = new Map(clefs);

    measures.forEach((m, mi) => {
      lastDynamic.clear();
      const events = new Map<string, Event[]>(keys.map((k) => [k, []]));
      const inline: string[] = []; // inline fields for all voices in this measure
      const staffInline = new Map<string, string[]>(); // clef changes, per staff
      let leftBar = carryLeft;
      carryLeft = '';
      let rightBar = '|';

      for (const el of Array.from(m.children)) {
        switch (el.localName) {
          case 'attributes': {
            divisions = num(el, 'divisions', divisions);
            for (const c of children(el, 'clef')) {
              const s = c.getAttribute('number') ?? '1';
              const name = clefName(c);
              if (curClef.get(s) === name || mi <= (startMeasure.get(s) ?? 0) || (octaveDown.has(s) && name.startsWith('treble'))) continue;
              curClef.set(s, name);
              if (mi > 0) staffInline.set(s, [...(staffInline.get(s) ?? []), `[K:clef=${name}]`]);
            }
            const tr = child(el, 'transpose');
            if (tr) {
              transpose = { diatonic: num(tr, 'diatonic'), chromatic: num(tr, 'chromatic') + 12 * num(tr, 'octave-change') };
            }
            const key = child(el, 'key');
            if (key) {
              const written = num(key, 'fifths');
              // Concert key: shift fifths by the transposition interval.
              const shift = ((((transpose.chromatic * 7) % 12) + 18) % 12) - 6;
              const concert = transpose.chromatic ? written + shift : written;
              const mode = text(key, 'mode') || 'major';
              if (mi === 0) {
                if (pi === 0) headerKey = { fifths: concert, mode };
              } else if (concert !== fifths) inline.push(`[K:${keyName(concert, mode)}]`);
              fifths = concert;
            }
            const time = child(el, 'time');
            if (time) {
              const beats = text(time, 'beats');
              const type = text(time, 'beat-type');
              const sym = time.getAttribute('symbol');
              const meter = sym === 'common' ? 'C' : sym === 'cut' ? 'C|' : `${beats}/${type}`;
              meterLen = (Number(beats) * 4) / Number(type);
              if (mi === 0) {
                if (pi === 0) headerMeter = meter;
              } else inline.push(`[M:${meter}]`);
            }
            break;
          }
          case 'direction': {
            const staff = text(el, 'staff') || '1';
            const dirType = child(el, 'direction-type');
            let mark = '';
            if (dirType) {
              for (const c of Array.from(dirType.children)) {
                const kind = c.localName;
                if (kind === 'dynamics') {
                  // The same dynamic again in the same measure (a scan reading it
                  // twice, onto the next note) says nothing new.
                  const dyn = dynamicsMarks(c);
                  if (dyn && lastDynamic.get(staff) === dyn) continue;
                  if (dyn) lastDynamic.set(staff, dyn);
                  mark += dyn;
                }
                else if (kind === 'wedge') {
                  const id = `${staff}|${c.getAttribute('number') || '1'}`;
                  const type = c.getAttribute('type');
                  // Starts and stops must pair up: a scan's repeated start (the same
                  // hairpin read twice) is dropped, and so is a stop with nothing open;
                  // an unmatched mark makes the hairpin run off across the line.
                  const open = openWedge.get(id);
                  if (type === 'crescendo' || type === 'diminuendo') {
                    if (open === type) continue;
                    if (open) mark += `!${open})!`;
                    openWedge.set(id, type);
                    mark += `!${type}(!`;
                  } else if (type === 'stop' && open) {
                    mark += `!${open})!`;
                    openWedge.delete(id);
                  }
                } else if (kind === 'octave-shift') {
                  const size = c.getAttribute('size') || '8';
                  const type = c.getAttribute('type');
                  if (type === 'stop') mark += anno('loco');
                  else if (type === 'down') mark += anno(size === '15' ? '15mb' : '8vb');
                  else mark += anno(size === '15' ? '15ma' : '8va');
                } else if (kind === 'words') mark += wordMark(c.textContent ?? '', lyricWords, title, partName);
                else if (kind === 'rehearsal') mark += anno((c.textContent ?? '').trim());
                else if (kind === 'segno') mark += '!segno!';
                else if (kind === 'coda') mark += '!coda!';
                else if (kind === 'pedal') {
                  const type = c.getAttribute('type') || 'start';
                  if (type === 'stop' || type === 'discontinue') mark += anno('*');
                  else if (type === 'sostenuto') mark += anno('Sost.');
                  else mark += anno('Ped.');
                } else if (kind === 'metronome') {
                  const bpm = metronomeBpm(c);
                  if (bpm) noteTempo(staff, bpm);
                } else if (kind === 'dashes' || kind === 'bracket') {
                  // The line that continues a word or an octave mark already kept.
                } else mark += anno((c.textContent ?? '').trim() || kind);
              }
            }
            addMark(staff, mark);
            const sound = child(el, 'sound');
            if (sound) {
              addMark(staff, soundMarks(sound));
              const tempo = sound.getAttribute('tempo');
              if (tempo) noteTempo(staff, Number(tempo));
            }
            break;
          }
          case 'sound': {
            addMark('1', soundMarks(el));
            const tempo = el.getAttribute('tempo');
            if (tempo) noteTempo('1', Number(tempo));
            break;
          }
          case 'note': {
            const staff = text(el, 'staff') || '1';
            const k = `${staff}|${text(el, 'voice') || '1'}`;
            const list = events.get(k);
            if (!list) break;
            const quarters = num(el, 'duration') / divisions;
            const pitchEl = child(el, 'pitch');
            let pitch: Pitch | null = null;
            if (pitchEl) {
              pitch = {
                letter: LETTERS.indexOf(text(pitchEl, 'step')),
                alter: Math.round(num(pitchEl, 'alter')),
                octave: num(pitchEl, 'octave', 4),
                print: !!child(el, 'accidental'),
              };
              if (transpose.chromatic) pitch = transposePitch(pitch, { diatonic: transpose.diatonic, chromatic: transpose.chromatic });
              if (octaveDown.get(staff)?.has(mi)) pitch.octave -= 1;
            }
            const ties = children(el, 'tie').map((t) => t.getAttribute('type'));
            const notations = child(el, 'notations');
            const tied = children(notations ?? el, 'tied').map((t) => t.getAttribute('type'));
            const tieContinue = ties.includes('continue') || tied.includes('continue');
            const tieStart = ties.includes('start') || tied.includes('start') || tieContinue;
            const tieStop = ties.includes('stop') || tied.includes('stop') || tieContinue;
            const slur = slurChange(openSlurs, k, notations);
            const deco = notationMarks(el, notations);
            const small = child(el, 'grace') || child(el, 'cue');
            if (small) {
              if (pitch) {
                const bag = pendingGraces.get(k) ?? [];
                bag.push({
                  pitch,
                  len: graceLen(text(el, 'type')),
                  slash: child(el, 'grace')?.getAttribute('slash') === 'yes',
                  deco,
                  slurStart: slur.start,
                  slurStop: slur.stop,
                });
                pendingGraces.set(k, bag);
              }
              break;
            }

            if (child(el, 'chord') && list.length && pitch) {
              const prev = list[list.length - 1];
              // The same pitch twice is one note. A second copy draws two
              // noteheads on one line and the sampler strikes that key twice.
              if (!prev.pitches.some((q) => midi(q) === midi(pitch))) prev.pitches.push(pitch);
              prev.prefix += deco;
              prev.tieStart ||= tieStart;
              prev.tieStop ||= tieStop;
              prev.slurStart += slur.start;
              prev.slurStop += slur.stop;
              if (!prev.lyricVerses.length) prev.lyricVerses = lyricVersesOf(el);
              break;
            }

            let prefix = (pendingMark.get(staff) ?? '') + deco;
            pendingMark.set(staff, '');
            const tm = child(el, 'time-modification');
            const tupletStart = notations && children(notations, 'tuplet').some((t) => t.getAttribute('type') === 'start');
            if (tm && tupletStart) prefix += `(${num(tm, 'actual-notes', 3)}`;
            const written = tm ? (quarters * num(tm, 'actual-notes', 3)) / num(tm, 'normal-notes', 2) : undefined;

            const isRest = !!child(el, 'rest');
            const measureRest = isRest && child(el, 'rest')?.getAttribute('measure') === 'yes';
            list.push({
              pitches: pitch && !isRest ? [pitch] : [],
              dur: measureRest ? meterLen : quarters,
              written: measureRest ? undefined : written,
              tieStart,
              tieStop,
              slurStart: slur.start,
              slurStop: slur.stop,
              prefix,
              graces: pendingGraces.get(k) ?? [],
              lyricVerses: lyricVersesOf(el),
            });
            pendingGraces.set(k, []);
            break;
          }
          case 'forward': {
            const k = `${text(el, 'staff') || '1'}|${text(el, 'voice') || '1'}`;
            events.get(k)?.push(emptyEvent(num(el, 'duration') / divisions));
            break;
          }
          case 'barline': {
            const loc = el.getAttribute('location') ?? 'right';
            const dir = child(el, 'repeat')?.getAttribute('direction');
            const style = text(el, 'bar-style');
            const ending = endingsMean ? child(el, 'ending') : null;
            if (child(el, 'segno')) addMark('1', '!segno!');
            if (child(el, 'coda')) addMark('1', '!coda!');
            if (loc === 'left') {
              if (dir === 'forward') leftBar = '|:';
              else if (style === 'heavy-light') leftBar = '[|';
              else if (style === 'heavy-heavy') leftBar = '||';
              if (ending?.getAttribute('type') === 'start') leftBar += `[${ending.getAttribute('number') ?? '1'} `;
            } else {
              if (dir === 'backward') rightBar = ':|';
              else if (style === 'light-heavy' || style === 'heavy') rightBar = '|]';
              else if (style === 'light-light' || style === 'heavy-heavy') rightBar = '||';
              else if (style === 'dotted') rightBar = '.|';
              else if (style === 'heavy-light') rightBar = '[|';
              if (ending?.getAttribute('type') === 'start') carryLeft += `[${ending.getAttribute('number') ?? '1'} `;
            }
            break;
          }
        }
      }

      if (keyboard) {
        for (const staff of staffIds) {
          const main = mainKey.get(staff)!;
          const lists = keys.filter((k) => k.startsWith(`${staff}|`)).map((k) => events.get(k)!);
          if (lists.length > 1) events.set(main, mergeVoiceEvents(lists));
        }
      } else {
        // A stray sung note joins the main voice only when it already lines up,
        // so the melody itself is not rewritten.
        for (const [k, main] of foldInto) {
          const into = events.get(main)!;
          const starts = new Map<number, Event>();
          let t = 0;
          for (const e of into) {
            starts.set(Math.round(t * 960), e);
            t += e.dur;
          }
          t = 0;
          for (const e of events.get(k)!) {
            const at = starts.get(Math.round(t * 960));
            if (e.pitches.length && at && Math.abs(at.dur - e.dur) < 1e-6) {
              if (!at.pitches.length) {
                const kept = at.lyricVerses;
                Object.assign(at, e);
                if (!at.lyricVerses.length) at.lyricVerses = kept;
              } else {
                at.pitches.push(...e.pitches.filter((p) => !at.pitches.some((q) => midi(q) === midi(p))));
                at.prefix += e.prefix;
                at.graces.push(...e.graces);
                at.slurStart += e.slurStart;
                at.slurStop += e.slurStop;
                at.tieStart ||= e.tieStart;
                at.tieStop ||= e.tieStop;
                if (!at.lyricVerses.length) at.lyricVerses = e.lyricVerses;
              }
            }
            t += e.dur;
          }
        }
      }

      // Every voice fills the meter. A measure longer than that (a scan misread
      // a note or a dot) is cut back, so the bar lines of all parts line up; one
      // shorter in every part (a pickup, or a short last measure) stays short.
      const longest = scoreLengths[mi] ?? 0;
      const target = longest > 0 && longest < meterLen - 1e-6 ? longest : meterLen;

      outs.forEach((out, vi) => {
        const k = ownKeys[vi];
        const list = events.get(k)!;
        healSplitTuplets(list);
        breakIncompleteTuplets(list);
        let filled = 0;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (filled + e.dur > target + 1e-6) {
            const keep = target - filled;
            if (keep > 1e-6) {
              const ratio = keep / e.dur;
              e.dur = keep;
              if (e.written) e.written *= ratio;
              e.tieStart = false;
              list.length = i + 1;
            } else list.length = i;
            break;
          }
          filled += e.dur;
        }
        filled = list.reduce((s, e) => s + e.dur, 0);
        if (target - filled > 1e-6) list.push(emptyEvent(target - filled));
        if (fitMeasure(list, target)) fitted.push({ out, measure: mi + 1 });
        splitRests(list);

        // A mark that arrived after the last note still belongs to this measure.
        const staffMark = pendingMark.get(out.key.staff);
        if (staffMark && list.length) {
          list[list.length - 1].prefix += staffMark;
          pendingMark.set(out.key.staff, '');
        }

        const keyMap = keyAlters(fifths);
        const state = new Map<string, number>();
        // MusicXML gives the sounding pitch; under treble-8 the Legato text is
        // what the staff shows (abcjs plays it an octave lower), so lift it back.
        const written = out.clef === 'treble-8' ? 1 : 0;
        const spell = (p: Pitch) => {
          const id = `${p.letter}:${p.octave}`;
          const expected = state.get(id) ?? keyMap.get(LETTERS[p.letter]) ?? 0;
          state.set(id, p.alter);
          return (p.print || p.alter !== expected ? accidentalMark(p.alter) : '') + abcPitch({ ...p, octave: p.octave + written });
        };
        const graceText = (graces: GraceNote[]) => {
          if (!graces.length) return '';
          const body = graces
            .map((g) => `${'('.repeat(g.slurStart)}${g.deco}${spell(g.pitch)}${g.len}${')'.repeat(g.slurStop)}`)
            .join('');
          return `{${graces[0].slash ? '/' : ''}${body}}`;
        };
        const tokens: string[] = [];
        // At least one column, so a measure with no words still takes its notes' slots
        // (a note tied in from the last measure would otherwise pull the next words onto it).
        const verseCount = Math.max(1, ...list.map((e) => e.lyricVerses.length));
        const columns: string[][] = Array.from({ length: verseCount }, () => []);
        const held = lastTied.get(k) ?? [];
        for (const e of list) {
          const len = lengthSuffix(e.written ?? e.dur);
          const slurOpen = '('.repeat(e.slurStart);
          const slurClose = ')'.repeat(e.slurStop);
          const grace = graceText(e.graces);
          if (e.pitches.length === 0) {
            tokens.push(`${grace}${slurOpen}${e.prefix}z${len}${slurClose}`);
            continue;
          }
          const heard = new Set<number>();
          const notes = e.pitches
            .filter((p) => {
              const m = midi(p);
              if (heard.has(m)) return false;
              heard.add(m);
              return true;
            })
            .map(spell);
          const body = notes.length > 1 ? `[${notes.join('')}]` : notes[0];
          tokens.push(`${grace}${slurOpen}${e.prefix}${body}${len}${e.tieStart ? '-' : ''}${slurClose}`);

          // One lyric slot per sounding note, one line per verse.
          for (let v = 0; v < verseCount; v++) {
            const bit = e.lyricVerses[v];
            const prevHeld = held[v] ?? false;
            let token: string;
            if (bit?.text) {
              const t = bit.text.replace(/\s+/g, '~');
              token = bit.syllabic === 'begin' || bit.syllabic === 'middle' ? `${t}-` : t;
              held[v] = bit.extend || e.tieStart;
            } else if (bit?.extend) {
              token = '_';
              held[v] = true;
            } else {
              token = prevHeld || e.tieStop ? '_' : '*';
              held[v] = prevHeld && (e.tieStart || e.tieStop);
            }
            columns[v].push(token);
            if (token !== '*' && token !== '_') out.hasLyrics = true;
          }
        }
        const tailGrace = graceText(pendingGraces.get(k) ?? []);
        pendingGraces.set(k, []);
        if (tailGrace) tokens.push(tailGrace);
        lastTied.set(k, held);
        const fields = inline.join('') + (staffInline.get(out.key.staff)?.join('') ?? '');
        out.measures.push(`${leftBar}${fields}${tokens.join(' ')} ${rightBar}`);
        out.lyrics.push(columns);
      });
    });

    // Transposing part → `in:` attribute (we stored concert pitch).
    const written = -transpose.chromatic;
    if (written && TRANSPOSITION_BY_SEMI[written]) outs.forEach((o) => (o.transposition = TRANSPOSITION_BY_SEMI[written]));

    voices.push(...outs);
  });

  // ---------- emit ----------
  const out: string[] = [`# ${title}`];
  if (composer) out.push(`composer: ${composer}`);
  if (lyricist) out.push(`lyricist: ${lyricist}`);
  const hk = headerKey as { fifths: number; mode: string } | null;
  out.push(`key: ${hk ? keyName(hk.fifths, hk.mode) : 'C'}`);
  out.push(`meter: ${headerMeter}`);
  out.push(`tempo: ${headerTempo ?? 100}`);
  out.push('', tr("// 從 MusicXML 匯入"));

  nameVoices(voices);

  // What the recognition server repaired (omr/repair.mjs), listed so it can be checked.
  const partIds = parts.map((p) => p.getAttribute('id'));
  const repaired = new Map<string, string[]>();
  for (const field of root.querySelectorAll('identification miscellaneous-field[name="legato-fix"]')) {
    const [pid, measure, what] = (field.textContent ?? '').split('|');
    if (!measure || !what) continue;
    const pi = partIds.indexOf(pid);
    const name = (voices.find((v) => v.key.part === pi)?.name ?? pid).replace(/ (RH|LH)$/, '');
    const k = `${measure}|${what}`;
    const names = repaired.get(k) ?? [];
    if (!names.includes(name)) names.push(name);
    repaired.set(k, names);
  }
  for (const [k, names] of repaired) {
    const [measure, what] = k.split('|');
    out.push(tr("// 自動修正：第 {measure} 小節 {names}：{what}", { measure, names: names.join('、'), what }));
  }
  // Measures reshaped here so they fit the meter: one misread measure, not the rest of the part.
  const reshaped = new Map<number, string[]>();
  for (const f of fitted) {
    const names = reshaped.get(f.measure) ?? [];
    if (!names.includes(f.out.name)) names.push(f.out.name);
    reshaped.set(f.measure, names);
  }
  for (const [measure, names] of [...reshaped].sort((a, b) => a[0] - b[0]))
    out.push(
      tr("// 自動修正：第 {measure} 小節 {names}：節奏辨識不完整，已調整成剛好一小節，請對照原譜", {
        measure,
        names: names.join('、'),
      }),
    );

  // A trill over sung words is almost always a misreading (a slur end, a dot, a
  // bit of text): take it out, and say where, in case the score does have one.
  // Not when the recognition server already checked the trills against the PDF.
  const trillsGone = new Map<number, string[]>();
  const trillsChecked = !!root.querySelector('identification miscellaneous-field[name="legato-trills-checked"]');
  for (const v of voices) {
    if (trillsChecked || !v.hasLyrics) continue;
    v.measures = v.measures.map((m, i) => {
      const { text, removed } = withoutTrills(m);
      if (removed) {
        const names = trillsGone.get(i + 1) ?? [];
        if (!names.includes(v.name)) names.push(v.name);
        trillsGone.set(i + 1, names);
      }
      return text;
    });
  }
  for (const [measure, names] of [...trillsGone].sort((a, b) => a[0] - b[0]))
    out.push(tr("// 自動修正：第 {measure} 小節 {names}：拿掉人聲聲部的顫音（tr），原譜真的有的話請加回去", { measure, names: names.join('、') }));

  // A part that stops early gets rests for the measures the others still have.
  for (const v of voices) {
    for (let i = v.measures.length; i < scoreLengths.length; i++) {
      v.measures.push(`z${lengthSuffix(scoreLengths[i] || 4)} |`);
      v.lyrics.push([]);
    }
  }

  for (const v of voices) {
    const attrs = [v.clef !== 'treble' ? `clef: ${v.clef}` : '', `instrument: ${v.instrument}`, v.transposition !== 'C' ? `in: ${v.transposition}` : '']
      .filter(Boolean)
      .join(', ');
    out.push('', `## ${v.name} {${attrs}}`);
    const last = v.measures.length - 1;
    if (last >= 0 && /(^|[^:|\]])\|$/.test(v.measures[last])) v.measures[last] = v.measures[last].replace(/\|$/, '|]');
    for (let i = 0; i < v.measures.length; i += MEASURES_PER_LINE) {
      // An ending ("[1") sits right on the bar line before it: "|[1", not "| [1".
      let line = v.measures.slice(i, i + MEASURES_PER_LINE).join(' ').replace(/\s+/g, ' ').replace(/([|:\]]) \[(\d)/g, '$1[$2').trim();
      // An ending that opens a line goes on the bar line that closed the last one:
      // at the start of a line abcjs takes it for an extra, empty measure.
      const opening = line.match(/^\[(\d)\s*/);
      const prevMusic = out.length - 1 - [...out].reverse().findIndex((l) => !l.startsWith('>'));
      if (opening && i > 0 && /[|:\]]$/.test(out[prevMusic] ?? '')) {
        out[prevMusic] += `[${opening[1]}`;
        line = line.slice(opening[0].length);
      }
      out.push(line);
      if (v.hasLyrics) {
        const chunk = v.lyrics.slice(i, i + MEASURES_PER_LINE);
        const verseCount = Math.max(0, ...chunk.map((verses) => verses.length));
        const lines: string[][] = [];
        for (let vno = 0; vno < verseCount; vno++) {
          const syl = chunk.flatMap((verses) => verses[vno] ?? (verses[0] ?? []).map(() => '*'));
          // Drop trailing placeholders.
          while (syl.length && (syl[syl.length - 1] === '*' || syl[syl.length - 1] === '_')) syl.pop();
          lines.push(syl);
        }
        // Empty lines at the bottom go. An empty line above a used one stays (as
        // `*`), or verse 3 (say, the English) would move up into verse 2's row.
        const sung = (syl: string[]) => syl.some((s) => s !== '*' && s !== '_');
        while (lines.length && !sung(lines[lines.length - 1])) lines.pop();
        for (const syl of lines) out.push(`> ${syl.length ? syl.join(' ') : '*'}`);
      }
    }
  }
  return out.join('\n') + '\n';
}

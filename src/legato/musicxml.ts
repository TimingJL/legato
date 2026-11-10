// MusicXML (score-partwise) → Legato text. Runs in the browser (DOMParser).
//
// Each (part, staff, voice) becomes one Legato voice. Pitches are converted to
// concert pitch; transposing parts get an `in:` attribute so they still display
// at written pitch.
import { unzipSync, strFromU8 } from 'fflate';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMI = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_KEYS = ['Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m'];
const DYNAMICS = new Set(['pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'sfz']);
// Others (fp, sf, fz…) are left out: abcjs can't draw them.
const MEASURES_PER_LINE = 4;

interface Pitch {
  letter: number; // 0..6, C..B
  alter: number;
  octave: number;
}

interface Event {
  pitches: Pitch[]; // empty = rest
  dur: number; // sounding length in quarter notes
  written?: number; // length as written inside a tuplet (defaults to dur)
  tieStart: boolean;
  tieStop: boolean;
  prefix: string; // decorations, tuplet markers, inline fields
  lyric?: { text: string; syllabic: string; extend: boolean };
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
  if (!root || !files[root]) throw new MusicXmlError('壓縮檔裡找不到 MusicXML 內容');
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
  return { letter, octave, alter: target - natural };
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
    let lyric: Event['lyric'];
    let tieStart = false;
    let tieStop = false;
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
        if (seg.e.lyric && !lyric) lyric = seg.e.lyric;
        if (seg.e.tieStop) tieStop = true;
      }
      if (!endsHere) tieStart = true;
      else if (seg.e.tieStart) tieStart = true;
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
      prefix: sounding ? prefix : '',
      lyric: sounding ? lyric : undefined,
    });
  }
  const merged: Event[] = [];
  for (const e of out) {
    const prev = merged[merged.length - 1];
    const bothRests = prev && !prev.pitches.length && !e.pitches.length && !e.prefix && !e.lyric;
    const same =
      prev &&
      prev.pitches.length === e.pitches.length &&
      prev.pitches.every((p, n) => p.letter === e.pitches[n].letter && midi(p) === midi(e.pitches[n]));
    if (prev && (bothRests || (prev.tieStart && e.tieStop && same && !e.prefix && !e.lyric))) {
      prev.dur += e.dur;
      prev.tieStart = e.tieStart;
      prev.written = undefined;
    } else merged.push({ ...e, pitches: [...e.pitches] });
  }
  return merged;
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
    list.splice(i, 1, ...parts.map((dur, j) => ({ ...e, dur, prefix: j === 0 ? e.prefix : '' })));
    i += parts.length - 1;
  }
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
  lyrics: string[][]; // per measure, syllable tokens
  hasLyrics: boolean;
}

export function musicXmlToLegato(xml: string, fallbackTitle = '匯入的譜'): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new MusicXmlError('這不是有效的 MusicXML 檔');
  const root = doc.documentElement;
  if (root.localName === 'score-timewise') {
    throw new MusicXmlError('暫不支援 score-timewise 格式的 MusicXML，請另存成一般（partwise）格式');
  }
  if (root.localName !== 'score-partwise') throw new MusicXmlError('這不是 MusicXML 樂譜檔');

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
  if (parts.length === 0) throw new MusicXmlError('檔案裡沒有任何聲部');

  let headerKey: { fifths: number; mode: string } | null = null;
  let headerMeter = '4/4';
  let headerTempo: number | null = null;
  const voices: VoiceOut[] = [];
  // Every part gets each measure as long as the longest part has it, so the bar
  // lines of all parts line up even when one part is short a beat (common after
  // scanning a PDF).
  const scoreLengths: number[] = [];
  for (const part of parts) {
    measureLengths(part).forEach((q, i) => (scoreLengths[i] = Math.max(scoreLengths[i] ?? 0, q)));
  }

  parts.forEach((part, pi) => {
    const partName = partNames.get(part.getAttribute('id') ?? '') || `聲部 ${pi + 1}`;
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
    const octaveFixUntil = new Map<string, number>(); // staff → measure the treble-8 appears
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
          octaveFixUntil.set(st, list[1].mi);
          clefs.set(st, 'treble-8');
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
    const lastTied = new Map<string, boolean>();
    const pendingDyn = new Map<string, string>(); // staff → !dyn!
    // Each staff's clef so far: a later change is written where it happens.
    const curClef = new Map(clefs);

    measures.forEach((m, mi) => {
      const events = new Map<string, Event[]>(keys.map((k) => [k, []]));
      const inline: string[] = []; // inline fields for all voices in this measure
      const staffInline = new Map<string, string[]>(); // clef changes, per staff
      let leftBar = '';
      let rightBar = '|';

      for (const el of Array.from(m.children)) {
        switch (el.localName) {
          case 'attributes': {
            divisions = num(el, 'divisions', divisions);
            for (const c of children(el, 'clef')) {
              const s = c.getAttribute('number') ?? '1';
              const name = clefName(c);
              if (curClef.get(s) === name || mi <= (startMeasure.get(s) ?? 0) || octaveFixUntil.has(s)) continue;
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
            const dyn = el.querySelector('direction-type > dynamics');
            const mark = dyn ? Array.from(dyn.children).map((c) => c.localName).find((n) => DYNAMICS.has(n)) : undefined;
            if (mark) pendingDyn.set(staff, `!${mark}!`);
            const words = el.querySelector('direction-type > words')?.textContent?.trim();
            if (words && /rit|rall|accel|a tempo|dim|cresc/i.test(words)) {
              pendingDyn.set(staff, (pendingDyn.get(staff) ?? '') + `"^${words.replace(/"/g, "'")}"`);
            }
            const tempo = child(el, 'sound')?.getAttribute('tempo');
            if (tempo && headerTempo === null) headerTempo = Math.round(Number(tempo));
            break;
          }
          case 'sound': {
            const tempo = el.getAttribute('tempo');
            if (tempo && headerTempo === null) headerTempo = Math.round(Number(tempo));
            break;
          }
          case 'note': {
            if (child(el, 'grace') || child(el, 'cue')) break;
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
              };
              if (transpose.chromatic) pitch = transposePitch(pitch, { diatonic: transpose.diatonic, chromatic: transpose.chromatic });
              if (mi < (octaveFixUntil.get(staff) ?? -1)) pitch.octave -= 1;
            }
            const ties = children(el, 'tie').map((t) => t.getAttribute('type'));
            const notations = child(el, 'notations');
            const tied = children(notations ?? el, 'tied').map((t) => t.getAttribute('type'));
            const tieStart = ties.includes('start') || tied.includes('start');
            const tieStop = ties.includes('stop') || tied.includes('stop');

            if (child(el, 'chord') && list.length && pitch) {
              const prev = list[list.length - 1];
              prev.pitches.push(pitch);
              prev.tieStart ||= tieStart;
              break;
            }

            let prefix = '';
            const dyn = pendingDyn.get(staff);
            if (dyn) {
              prefix += dyn;
              pendingDyn.delete(staff);
            }
            const tm = child(el, 'time-modification');
            const tupletStart = notations && children(notations, 'tuplet').some((t) => t.getAttribute('type') === 'start');
            if (tm && tupletStart) {
              prefix += `(${num(tm, 'actual-notes', 3)}`;
            }
            const written = tm ? (quarters * num(tm, 'actual-notes', 3)) / num(tm, 'normal-notes', 2) : undefined;

            const lyricEl = children(el, 'lyric').find((l) => (l.getAttribute('number') ?? '1') === '1') ?? children(el, 'lyric')[0];
            const isRest = !!child(el, 'rest');
            const measureRest = isRest && child(el, 'rest')?.getAttribute('measure') === 'yes';
            list.push({
              pitches: pitch && !isRest ? [pitch] : [],
              dur: measureRest ? meterLen : quarters,
              written: measureRest ? undefined : written,
              tieStart,
              tieStop,
              prefix,
              lyric: lyricEl
                ? {
                    text: text(lyricEl, 'text'),
                    syllabic: text(lyricEl, 'syllabic') || 'single',
                    extend: !!child(lyricEl, 'extend'),
                  }
                : undefined,
            });
            break;
          }
          case 'forward': {
            const k = `${text(el, 'staff') || '1'}|${text(el, 'voice') || '1'}`;
            events.get(k)?.push({ pitches: [], dur: num(el, 'duration') / divisions, tieStart: false, tieStop: false, prefix: '' });
            break;
          }
          case 'barline': {
            const loc = el.getAttribute('location') ?? 'right';
            const dir = child(el, 'repeat')?.getAttribute('direction');
            const style = text(el, 'bar-style');
            const ending = child(el, 'ending');
            if (loc === 'left') {
              if (dir === 'forward') leftBar = '|:';
              if (ending?.getAttribute('type') === 'start') leftBar += `[${ending.getAttribute('number') ?? '1'} `;
            } else {
              if (dir === 'backward') rightBar = ':|';
              else if (style === 'light-heavy') rightBar = '|]';
              else if (style === 'light-light') rightBar = '||';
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
              if (!at.pitches.length) Object.assign(at, { ...e, lyric: at.lyric });
              else at.pitches.push(...e.pitches.filter((p) => !at.pitches.some((q) => midi(q) === midi(p))));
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
        if (target - filled > 1e-6) list.push({ pitches: [], dur: target - filled, tieStart: false, tieStop: false, prefix: '' });
        splitRests(list);

        // Accidentals: write one only when the pitch differs from what ABC would assume.
        const keyMap = keyAlters(fifths);
        const state = new Map<string, number>();
        const tokens: string[] = [];
        const syllables: string[] = [];
        for (const e of list) {
          const len = lengthSuffix(e.written ?? e.dur);
          if (e.pitches.length === 0) {
            tokens.push(`${e.prefix}z${len}`);
            continue;
          }
          const notes = e.pitches.map((p) => {
            const id = `${p.letter}:${p.octave}`;
            const expected = state.get(id) ?? keyMap.get(LETTERS[p.letter]) ?? 0;
            state.set(id, p.alter);
            return (p.alter !== expected ? accidentalMark(p.alter) : '') + abcPitch(p);
          });
          const body = notes.length > 1 ? `[${notes.join('')}]` : notes[0];
          tokens.push(`${e.prefix}${body}${len}${e.tieStart ? '-' : ''}`);

          // One lyric slot per sounding note (abcjs counts tied notes too).
          const prevHeld = lastTied.get(k) ?? false;
          if (e.lyric?.text) {
            const t = e.lyric.text.replace(/\s+/g, '~');
            syllables.push(e.lyric.syllabic === 'begin' || e.lyric.syllabic === 'middle' ? `${t}-` : t);
            out.hasLyrics = true;
            lastTied.set(k, e.lyric.extend || e.tieStart);
          } else {
            syllables.push(prevHeld || e.tieStop ? '_' : '*');
            lastTied.set(k, prevHeld && (e.tieStart || e.tieStop));
          }
        }
        const fields = inline.join('') + (staffInline.get(out.key.staff)?.join('') ?? '');
        out.measures.push(`${leftBar}${fields}${tokens.join(' ')} ${rightBar}`);
        out.lyrics.push(syllables);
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
  out.push('', '// 從 MusicXML 匯入');

  nameVoices(voices);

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
      out.push(v.measures.slice(i, i + MEASURES_PER_LINE).join(' ').replace(/\s+/g, ' ').replace(/([|:\]]) \[(\d)/g, '$1[$2').trim());
      if (v.hasLyrics) {
        const syl = v.lyrics.slice(i, i + MEASURES_PER_LINE).flat();
        // Drop trailing placeholders; keep the line only if it has words.
        while (syl.length && (syl[syl.length - 1] === '*' || syl[syl.length - 1] === '_')) syl.pop();
        if (syl.some((s) => s !== '*' && s !== '_')) out.push(`> ${syl.join(' ')}`);
      }
    }
  }
  return out.join('\n') + '\n';
}

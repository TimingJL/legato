// Export a score to formats other music software reads: standard ABC,
// Standard MIDI File and MusicXML. All three start from the same ABC (concert
// pitch, with the score's transposition applied), parsed by abcjs.
import abcjs, { type TuneObject } from 'abcjs';
import { parseLegato, type Score } from './format';
import { findInstrument } from './instruments';
import { isDrums } from './drums';
import { measureCount, measureStarts } from './measures';

interface Prepared {
  score: Score;
  abc: string;
  tune: TuneObject;
}

function prepare(src: string): Prepared {
  const { score } = parseLegato(src, { concert: true, barNumbers: 'none' });
  const { abc } = parseLegato(src, { concert: true, barNumbers: 'none', shift: score.transpose });
  // Tell other ABC programs which General MIDI sound each voice uses.
  const lines = abc.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    out.push(line);
    const m = line.match(/^\[V:v(\d+)\]$/);
    const v = m ? score.voices[Number(m[1]) - 1] : undefined;
    if (v && !isDrums(v.instrument)) out.push(`%%MIDI program ${findInstrument(v.instrument)?.gm ?? 0}`);
  }
  const withPrograms = out.join('\n');
  const [tune] = abcjs.parseOnly(withPrograms);
  return { score, abc: withPrograms, tune };
}

/** Voice names and measure count, for picking what to export. */
export function exportInfo(src: string): { voices: string[]; measures: number; tempo: number } {
  try {
    const { score, tune } = prepare(src);
    return {
      voices: score.voices.map((v) => v.name),
      measures: Math.max(1, measureCount(measureStarts(tune))),
      tempo: score.tempo,
    };
  } catch {
    return { voices: [], measures: 1, tempo: 100 };
  }
}

// ---------- ABC ----------

export function toStandardAbc(src: string): string {
  return prepare(src).abc;
}

// ---------- MIDI ----------

const TICKS_PER_QUARTER = 480;

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

function text(s: string): number[] {
  return [...new TextEncoder().encode(s)];
}

function chunk(type: string, data: number[]): number[] {
  const n = data.length;
  return [...text(type), (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...data];
}

/** Events as [tick, bytes]; sorted (note-offs before note-ons on a tick) and written with delta times. */
function track(events: [number, number[]][]): number[] {
  const isOff = (b: number[]) => (b[0] & 0xf0) === 0x80;
  events.sort((a, b) => a[0] - b[0] || Number(isOff(b[1])) - Number(isOff(a[1])));
  const data: number[] = [];
  let last = 0;
  for (const [tick, bytes] of events) {
    data.push(...vlq(tick - last), ...bytes);
    last = tick;
  }
  data.push(0, 0xff, 0x2f, 0);
  return chunk('MTrk', data);
}

export interface MidiOptions {
  /** Voice indices to include; all voices when omitted or empty. */
  voices?: number[];
  /** First and last measure (1-based, inclusive); the whole piece when omitted. */
  from?: number;
  to?: number;
}

/** Where measures `from`..`to` (1-based, inclusive) start and end, in whole notes. */
function span(tune: TuneObject, from = 1, to = Infinity): { fromWhole: number; toWhole: number } {
  const starts = measureStarts(tune);
  const total = Math.max(1, measureCount(starts));
  const first = Math.min(Math.max(1, from), total);
  const last = Math.min(Math.max(first, to), total);
  return { fromWhole: starts[first - 1] ?? 0, toWhole: starts[last] ?? tune.setUpAudio({}).totalDuration };
}

/** The score at concert pitch, ready to play, with the chosen measures. */
export function audioSource(src: string, from?: number, to?: number) {
  const { score, tune } = prepare(src);
  return { score, tune, ...span(tune, from, to) };
}

export function toMidi(src: string, opts: MidiOptions = {}): Uint8Array {
  const { score, tune } = prepare(src);
  const audio = tune.setUpAudio({});
  const { fromWhole, toWhole } = span(tune, opts.from, opts.to);
  const keep = new Set(opts.voices?.length ? opts.voices : score.voices.map((_, i) => i));
  const tick = (whole: number) => Math.round((whole - fromWhole) * 4 * TICKS_PER_QUARTER);

  const usPerQuarter = Math.round(60_000_000 / score.tempo);
  const meter = score.meter.match(/^(\d+)\/(\d+)$/);
  const num = meter ? Number(meter[1]) : 4;
  const den = meter ? Number(meter[2]) : 4;
  const conductor: [number, number[]][] = [
    [0, [0xff, 0x03, ...vlq(text(score.title || 'Legato').length), ...text(score.title || 'Legato')]],
    [0, [0xff, 0x51, 3, (usPerQuarter >> 16) & 255, (usPerQuarter >> 8) & 255, usPerQuarter & 255]],
    [0, [0xff, 0x58, 4, num, Math.round(Math.log2(den)), 24, 8]],
  ];

  let nextChannel = 0;
  const tracks = audio.tracks.flatMap((raw, i) => {
    if (!keep.has(i)) return [];
    const voice = score.voices[i];
    const drums = isDrums(voice?.instrument);
    let channel = 9;
    if (!drums) {
      if (nextChannel === 9) nextChannel++;
      channel = nextChannel % 16;
      nextChannel++;
    }
    const name = text(voice?.name ?? `Track ${i + 1}`);
    const events: [number, number[]][] = [[0, [0xff, 0x03, ...vlq(name.length), ...name]]];
    if (!drums) events.push([0, [0xc0 | channel, findInstrument(voice?.instrument ?? '')?.gm ?? 0]]);
    for (const e of raw as unknown as Array<Record<string, number | string>>) {
      if (e.cmd !== 'note') continue;
      const pitch = Math.max(0, Math.min(127, Number(e.pitch)));
      const velocity = Math.max(1, Math.min(127, Number(e.volume) || 80));
      const noteStart = Number(e.start);
      const noteEnd = noteStart + Number(e.duration);
      // Notes held into the range from before it are cut to the range.
      if (noteEnd <= fromWhole + 1e-9 || noteStart >= toWhole - 1e-9) continue;
      const start = tick(Math.max(noteStart, fromWhole));
      const end = Math.max(start + 1, tick(Math.min(noteEnd, toWhole)));
      events.push([start, [0x90 | channel, pitch, velocity]]);
      events.push([end, [0x80 | channel, pitch, 0]]);
    }
    return [track(events)];
  });

  const header = chunk('MThd', [0, 1, 0, tracks.length + 1, (TICKS_PER_QUARTER >> 8) & 255, TICKS_PER_QUARTER & 255]);
  return Uint8Array.from([...header, ...track(conductor), ...tracks.flat()]);
}

// ---------- MusicXML ----------

const DIVISIONS = 480; // per quarter note

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ACCIDENTAL_ALTER: Record<string, number> = {
  sharp: 1,
  flat: -1,
  natural: 0,
  dblsharp: 2,
  dblflat: -2,
  quartersharp: 0.5,
  quarterflat: -0.5,
};
const ACCIDENTAL_XML: Record<string, string> = {
  sharp: 'sharp',
  flat: 'flat',
  natural: 'natural',
  dblsharp: 'double-sharp',
  dblflat: 'flat-flat',
  quartersharp: 'quarter-sharp',
  quarterflat: 'quarter-flat',
};

const NOTE_TYPES: [number, string][] = [
  [2, 'breve'],
  [1, 'whole'],
  [0.5, 'half'],
  [0.25, 'quarter'],
  [0.125, 'eighth'],
  [0.0625, '16th'],
  [0.03125, '32nd'],
  [0.015625, '64th'],
];

function noteType(written: number): { type?: string; dots: number } {
  for (const [len, type] of NOTE_TYPES) {
    if (Math.abs(written - len) < 1e-6) return { type, dots: 0 };
    if (Math.abs(written - len * 1.5) < 1e-6) return { type, dots: 1 };
    if (Math.abs(written - len * 1.75) < 1e-6) return { type, dots: 2 };
  }
  return { dots: 0 };
}

const DYNAMICS = new Set(['pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'sfz']);

interface KeyInfo {
  accidentals?: { acc: string; note: string }[];
  mode?: string;
  root?: string;
}

function keyXml(key: KeyInfo | undefined): string {
  if (!key || key.root === 'none') return '';
  const accs = key.accidentals ?? [];
  const fifths = accs.filter((a) => a.acc === 'sharp').length - accs.filter((a) => a.acc === 'flat').length;
  const mode = key.mode === 'm' ? 'minor' : 'major';
  return `<key><fifths>${fifths}</fifths><mode>${mode}</mode></key>`;
}

function keyAlters(key: KeyInfo | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of key?.accidentals ?? []) m.set(a.note.toUpperCase(), ACCIDENTAL_ALTER[a.acc] ?? 0);
  return m;
}

function timeXml(meter: { type: string; value?: { num: string; den: string }[] } | undefined): string {
  if (!meter) return '';
  if (meter.type === 'common_time') return '<time symbol="common"><beats>4</beats><beat-type>4</beat-type></time>';
  if (meter.type === 'cut_time') return '<time symbol="cut"><beats>2</beats><beat-type>2</beat-type></time>';
  const v = meter.value?.[0];
  return v ? `<time><beats>${v.num}</beats><beat-type>${v.den}</beat-type></time>` : '';
}

function clefXml(clef: { type: string } | undefined): string {
  const t = clef?.type ?? 'treble';
  const octave = t.endsWith('-8') ? '<clef-octave-change>-1</clef-octave-change>' : t.endsWith('+8') ? '<clef-octave-change>1</clef-octave-change>' : '';
  const base = t.replace(/[-+]8$/, '');
  const [sign, line] =
    base === 'bass' ? ['F', 4] : base === 'alto' ? ['C', 3] : base === 'tenor' ? ['C', 4] : base === 'perc' ? ['percussion', 0] : ['G', 2];
  return `<clef><sign>${sign}</sign>${line ? `<line>${line}</line>` : ''}${octave}</clef>`;
}

type Element = Record<string, unknown> & { el_type: string };
interface Pitch {
  pitch: number;
  accidental?: string;
  startTie?: unknown;
  endTie?: boolean;
}
interface Lyric {
  syllable: string;
  divider: string;
}

function partXml(tune: TuneObject, staffIndex: number, drums: boolean, first: { tempo?: number }): string {
  type Staff = { key?: KeyInfo; clef?: { type: string }; meter?: Parameters<typeof timeXml>[0]; voices?: Element[][] };
  const staves: Staff[] = [];
  for (const line of tune.lines ?? []) {
    const s = (line as { staff?: Staff[] }).staff?.[staffIndex];
    if (s) staves.push(s);
  }
  if (staves.length === 0) return '';

  const measures: string[] = [];
  let body: string[] = [];
  let attrs = `<attributes><divisions>${DIVISIONS}</divisions>${drums ? '' : keyXml(staves[0].key)}${timeXml(staves[0].meter)}${clefXml(staves[0].clef)}</attributes>`;
  if (first.tempo) {
    attrs += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${first.tempo}</per-minute></metronome></direction-type><sound tempo="${first.tempo}"/></direction>`;
  }

  let keyAlter = keyAlters(staves[0].key);
  let measureAlter = new Map<number, number>();
  const tieAlter = new Map<number, number>();
  let tuplet: { mult: number; actual: number; normal: number } | null = null;
  const hyphen: boolean[] = [];

  const flush = (barStyle?: string) => {
    if (body.length === 0 && !attrs) return;
    const n = measures.length + 1;
    const barline = barStyle ? `<barline location="right"><bar-style>${barStyle}</bar-style></barline>` : '';
    measures.push(`<measure number="${n}">${attrs}${body.join('')}${barline}</measure>`);
    attrs = '';
    body = [];
    measureAlter = new Map();
  };

  for (const staff of staves) {
    // abcjs places notes as written; MusicXML wants the sounding pitch, which an
    // octave clef (treble-8 for tenors) moves by an octave.
    const clefType = staff.clef?.type ?? '';
    const sounding = clefType.endsWith('-8') ? -1 : clefType.endsWith('+8') ? 1 : 0;
    for (const el of staff.voices?.[0] ?? []) {
      if (el.el_type === 'bar') {
        const type = String(el.type);
        flush(type === 'bar_thin_thick' ? 'light-heavy' : type === 'bar_thin_thin' ? 'light-light' : undefined);
        continue;
      }
      if (el.el_type === 'key') {
        const k = el as unknown as KeyInfo;
        keyAlter = keyAlters(k);
        if (!drums) attrs += `<attributes>${keyXml(k)}</attributes>`;
        continue;
      }
      if (el.el_type === 'meter') {
        attrs += `<attributes>${timeXml(el as unknown as Parameters<typeof timeXml>[0])}</attributes>`;
        continue;
      }
      if (el.el_type !== 'note') continue;

      if (el.startTriplet) {
        const actual = Number(el.startTriplet);
        const mult = Number(el.tripletMultiplier ?? 1);
        tuplet = { mult, actual, normal: Math.round(actual * mult) };
      }
      const written = Number(el.duration ?? 0);
      const duration = Math.max(1, Math.round(written * (tuplet?.mult ?? 1) * 4 * DIVISIONS));
      const { type, dots } = noteType(written);
      const typeXml = (type ? `<type>${type}</type>` : '') + '<dot/>'.repeat(dots);
      const timeMod = tuplet ? `<time-modification><actual-notes>${tuplet.actual}</actual-notes><normal-notes>${tuplet.normal}</normal-notes></time-modification>` : '';
      const tupletNotation = el.startTriplet ? '<tuplet type="start"/>' : el.endTriplet ? '<tuplet type="stop"/>' : '';

      const decorations = (el.decoration as string[] | undefined) ?? [];
      for (const d of decorations) {
        if (DYNAMICS.has(d)) {
          body.push(`<direction placement="below"><direction-type><dynamics><${d}/></dynamics></direction-type></direction>`);
        }
      }
      const articulations = decorations
        .map((d) => (d === 'staccato' ? '<staccato/>' : d === 'accent' ? '<accent/>' : d === 'tenuto' ? '<tenuto/>' : ''))
        .join('');
      const fermata = decorations.includes('fermata') ? '<fermata type="upright"/>' : '';

      const rest = el.rest as { type: string } | undefined;
      if (rest) {
        const whole = rest.type === 'multimeasure';
        const hidden = rest.type === 'invisible' || rest.type === 'spacer';
        body.push(
          `<note${hidden ? ' print-object="no"' : ''}><rest${whole ? ' measure="yes"' : ''}/><duration>${duration}</duration>${whole ? '' : typeXml}${timeMod}${tupletNotation || fermata ? `<notations>${tupletNotation}${fermata}</notations>` : ''}</note>`,
        );
      } else {
        const pitches = (el.pitches as Pitch[] | undefined) ?? [];
        const lyrics = (el.lyric as Lyric[] | undefined) ?? [];
        pitches.forEach((p, k) => {
          const letter = 'CDEFGAB'[((p.pitch % 7) + 7) % 7];
          const octave = 4 + Math.floor(p.pitch / 7) + (drums ? 0 : sounding);
          let alter: number;
          if (p.accidental !== undefined && p.accidental in ACCIDENTAL_ALTER) {
            alter = ACCIDENTAL_ALTER[p.accidental];
            measureAlter.set(p.pitch, alter);
          } else if (p.endTie && tieAlter.has(p.pitch)) {
            alter = tieAlter.get(p.pitch)!;
          } else {
            alter = measureAlter.get(p.pitch) ?? keyAlter.get(letter) ?? 0;
          }
          if (p.startTie) tieAlter.set(p.pitch, alter);
          else if (p.endTie) tieAlter.delete(p.pitch);

          const pitchXml = drums
            ? `<unpitched><display-step>${letter}</display-step><display-octave>${octave}</display-octave></unpitched>`
            : `<pitch><step>${letter}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
          const ties = (p.endTie ? '<tie type="stop"/>' : '') + (p.startTie ? '<tie type="start"/>' : '');
          const tied = (p.endTie ? '<tied type="stop"/>' : '') + (p.startTie ? '<tied type="start"/>' : '');
          const accidental = p.accidental && ACCIDENTAL_XML[p.accidental] ? `<accidental>${ACCIDENTAL_XML[p.accidental]}</accidental>` : '';
          const notations =
            k === 0
              ? `${tied}${tupletNotation}${fermata}${articulations ? `<articulations>${articulations}</articulations>` : ''}`
              : tied;

          let lyricXml = '';
          if (k === 0) {
            lyrics.forEach((l, verse) => {
              if (!l.syllable) return;
              const cont = l.divider === '-';
              const prev = hyphen[verse] ?? false;
              const syllabic = prev ? (cont ? 'middle' : 'end') : cont ? 'begin' : 'single';
              hyphen[verse] = cont;
              lyricXml += `<lyric number="${verse + 1}"><syllabic>${syllabic}</syllabic><text>${esc(l.syllable)}</text></lyric>`;
            });
          }

          body.push(
            `<note>${k > 0 ? '<chord/>' : ''}${pitchXml}<duration>${duration}</duration>${ties}${typeXml}${accidental}${timeMod}${notations ? `<notations>${notations}</notations>` : ''}${lyricXml}</note>`,
          );
        });
      }
      if (el.endTriplet) tuplet = null;
    }
  }
  flush();
  return measures.join('\n');
}

export function toMusicXml(src: string, opts: { voices?: number[] } = {}): string {
  const { score, tune } = prepare(src);
  const keep = opts.voices ? new Set(opts.voices) : null;
  const chosen = score.voices.map((v, i) => ({ v, i })).filter(({ i }) => !keep || keep.has(i));
  const parts = chosen.map(({ v, i }, n) => {
    const inst = findInstrument(v.instrument);
    const drums = isDrums(v.instrument);
    const pitched = i + 1 >= 10 ? i + 2 : i + 1;
    const channel = drums ? 10 : ((pitched - 1) % 16) + 1;
    return {
      id: `P${i + 1}`,
      list: `<score-part id="P${i + 1}"><part-name>${esc(v.name)}</part-name><score-instrument id="P${i + 1}-I1"><instrument-name>${esc(inst?.label ?? v.instrument)}</instrument-name></score-instrument><midi-instrument id="P${i + 1}-I1"><midi-channel>${channel}</midi-channel>${drums ? '' : `<midi-program>${(inst?.gm ?? 0) + 1}</midi-program>`}</midi-instrument></score-part>`,
      body: partXml(tune, i, drums, n === 0 ? { tempo: score.tempo } : {}),
    };
  });

  const creators = [
    score.meta.composer ? `<creator type="composer">${esc(score.meta.composer)}</creator>` : '',
    score.meta.lyricist ? `<creator type="lyricist">${esc(score.meta.lyricist)}</creator>` : '',
    score.meta.arranger ? `<creator type="arranger">${esc(score.meta.arranger)}</creator>` : '',
  ].join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
<work><work-title>${esc(score.title || 'Untitled')}</work-title></work>
<identification>${creators}<encoding><software>Legato</software></encoding></identification>
<part-list>${parts.map((p) => p.list).join('')}</part-list>
${parts.map((p) => `<part id="${p.id}">\n${p.body}\n</part>`).join('\n')}
</score-partwise>
`;
}

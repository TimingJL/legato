import { t as tr } from '../i18n';
// Drum kit for percussion parts. Each drum sits on its own staff position
// (standard drum notation on a percussion clef), plays a General MIDI drum
// sound in abcjs, and maps to a sample of the LinnDrum (LM-2) kit for playback.

export interface Drum {
  /** Key typed to enter it (1–9). */
  n: number;
  label: string;
  /** ABC note for its staff position (no accidentals, so no ♯/♭ are drawn). */
  abc: string;
  /** General MIDI percussion number. */
  gm: number;
  /** Notehead shape (abcjs percmap); cymbals use crosses. */
  head?: 'x';
  /** Sample name in the LM-2 drum machine. */
  sample: string;
}

export const DRUMS: Drum[] = [
  { n: 1, label: tr("大鼓"), abc: 'F', gm: 36, sample: 'kick' },
  { n: 2, label: tr("小鼓"), abc: 'c', gm: 38, sample: 'snare-m' },
  { n: 3, label: tr("腳踏鈸"), abc: 'g', gm: 42, head: 'x', sample: 'hhclosed' },
  { n: 4, label: tr("高音鼓"), abc: 'e', gm: 50, sample: 'tom-h' },
  { n: 5, label: tr("中音鼓"), abc: 'd', gm: 47, sample: 'tom-m' },
  { n: 6, label: tr("落地鼓"), abc: 'A', gm: 43, sample: 'tom-l' },
  { n: 7, label: tr("碎音鈸"), abc: 'a', gm: 49, head: 'x', sample: 'crash' },
  { n: 8, label: tr("疊音鈸"), abc: 'f', gm: 51, head: 'x', sample: 'ride' },
  { n: 9, label: tr("開放腳踏鈸"), abc: 'b', gm: 46, head: 'x', sample: 'hhopen' },
];

export const DRUM_INSTRUMENT = 'drums';
export const isDrums = (instrument: string | undefined) => instrument === DRUM_INSTRUMENT;

/** `%%percmap` lines that tell abcjs how to draw and sound each drum. */
export function percmapDirectives(): string[] {
  return DRUMS.map((d) => `%%percmap ${d.abc} ${d.gm}${d.head ? ` ${d.head}` : ''}`);
}

/** Diatonic step of a drum's staff position (same numbering as edit.ts: C4 = 28). */
export function drumStep(d: Drum): number {
  const letter = d.abc[0];
  let o = letter === letter.toLowerCase() ? 5 : 4;
  for (const c of d.abc.slice(1)) o += c === "'" ? 1 : c === ',' ? -1 : 0;
  return 'CDEFGAB'.indexOf(letter.toUpperCase()) + 7 * o;
}

export const drumByKey = (n: number) => DRUMS.find((d) => d.n === n);
export const drumByStep = (step: number) => DRUMS.find((d) => drumStep(d) === step);

/** LM-2 sample for a General MIDI drum number (nearest kit piece for unmapped ones). */
export function sampleForGm(gm: number): string {
  const exact = DRUMS.find((d) => d.gm === gm);
  if (exact) return exact.sample;
  if (gm <= 36) return 'kick';
  if (gm <= 40) return 'snare-m';
  if (gm <= 46) return 'hhclosed';
  if (gm <= 50) return 'tom-m';
  return 'crash';
}

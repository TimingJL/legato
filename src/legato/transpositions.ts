import { t as tr } from '../i18n';
// Transposing instruments: `semitones` is how far the written part sits above
// the sounding (concert) pitch. A B♭ trumpet sounds a whole step below what it
// reads, so its part is written 2 semitones higher.
export interface Transposition {
  id: string;
  short: string; // shown after the voice name on the score
  label: string; // shown in the picker
  semitones: number;
}

export const TRANSPOSITIONS: Transposition[] = [
  { id: 'C', short: 'C', label: tr("C：實際音高、C 調小號"), semitones: 0 },
  { id: 'Bb', short: 'B♭', label: tr("B♭：小號、單簧管、高音薩克斯"), semitones: 2 },
  { id: 'Eb', short: 'E♭', label: tr("E♭：中音薩克斯"), semitones: 9 },
  { id: 'F', short: 'F', label: tr("F：法國號、英國管"), semitones: 7 },
  { id: 'A', short: 'A', label: tr("A：A 調單簧管"), semitones: 3 },
  { id: 'G', short: 'G', label: tr("G：中音長笛"), semitones: 5 },
  { id: 'Bb-low', short: 'B♭', label: tr("B♭ 低八度：次中音薩克斯、低音單簧管"), semitones: 14 },
  { id: 'Eb-low', short: 'E♭', label: tr("E♭ 低八度：上低音薩克斯"), semitones: 21 },
  { id: 'octave', short: '8vb', label: tr("低八度記譜：吉他、貝斯、低音提琴"), semitones: 12 },
];

export function findTransposition(id: string): Transposition | undefined {
  const key = id.trim().toLowerCase().replace('♭', 'b');
  return TRANSPOSITIONS.find((t) => t.id.toLowerCase() === key);
}

/** The usual transposition for an instrument, used when it is picked in the UI. */
export const DEFAULT_TRANSPOSITION: Record<string, string> = {
  trumpet: 'Bb',
  clarinet: 'Bb',
  horn: 'F',
  altosax: 'Eb',
  tenorsax: 'Bb-low',
  guitar: 'octave',
  bass: 'octave',
  contrabass: 'octave',
};

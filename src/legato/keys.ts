import { t as tr } from '../i18n';
// Key names and the semitone math behind the key picker.

export interface KeyInfo {
  pc: number; // pitch class of the tonic, 0 = C
  minor: boolean;
}

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const MAJOR = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

/** Parse an ABC key such as `C`, `Bb`, `F#m`, `Amin`. Returns null for `none` etc. */
export function parseKey(key: string): KeyInfo | null {
  const m = key.trim().match(/^([A-Ga-g])([#b♯♭]?)\s*(m(?:in(?:or)?)?|maj(?:or)?)?(?![a-z])/i);
  if (!m) return null;
  let pc = LETTER_PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  const mode = (m[3] ?? '').toLowerCase();
  return { pc: (pc + 12) % 12, minor: mode.startsWith('m') && !mode.startsWith('maj') };
}

export function keyName(pc: number, minor: boolean): string {
  const p = ((pc % 12) + 12) % 12;
  return minor ? tr("{p0} 小調", { p0: MINOR[p] }) : tr("{p0} 大調", { p0: MAJOR[p] });
}

/** All 12 keys of the same mode, for the picker. */
export function keyOptions(minor: boolean): { pc: number; label: string }[] {
  return Array.from({ length: 12 }, (_, pc) => ({ pc, label: keyName(pc, minor) }));
}

/**
 * Semitones to move from `orig` to `targetPc`: the smallest move from the
 * original key (-5..+6), which is what singers usually want.
 */
export function transposeTo(origPc: number, targetPc: number): number {
  const up = (((targetPc - origPc) % 12) + 12) % 12;
  return up > 6 ? up - 12 : up;
}

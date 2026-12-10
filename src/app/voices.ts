// Changing the open score's voices: instrument and transposition, the
// practice mix (volume, mute, solo per voice), and deleting a voice.
import { duplicateVoice, moveVoice, parseLegato, removeVoice, setVoiceAttr } from '../legato/format';
import { contextOf, isMusic, voiceTokens } from '../legato/edit';
import { DEFAULT_TRANSPOSITION } from '../legato/transpositions';
import { DEFAULT_PRACTICE, type Practice } from './preferences';
import { getSrc, setSrc } from '../stores/library';
import { applyEdit } from '../stores/editor';
import { setPractice, usePlayback } from '../stores/playback';
import { useScore } from '../stores/score';
import { toast } from '../stores/ui';
import { t as tr } from '../i18n';

const voices = () => useScore.getState().parsed.score.voices;

/** One practice row per voice: the stored list can be empty or short (it resets per score). */
export const withRows = (prev: Practice[]) => voices().map((_, j) => prev[j] ?? DEFAULT_PRACTICE);

export const updatePractice = (i: number, patch: Partial<Practice>) =>
  setPractice((prev) => withRows(prev).map((p, j) => (j === i ? { ...p, ...patch } : p)));

/** This voice loud, the others soft. */
export const focusVoice = (i: number) =>
  setPractice((prev) => withRows(prev).map((p, j) => ({ ...p, muted: false, solo: false, volume: j === i ? 1 : 0.2 })));

export const resetMix = () => setPractice(() => voices().map(() => DEFAULT_PRACTICE));

/** Change a voice's instrument; its transposition follows the instrument's usual one unless changed by hand. */
export function pickInstrument(i: number, id: string): void {
  const voice = voices()[i];
  if (!voice) return;
  const oldDefault = DEFAULT_TRANSPOSITION[voice.instrument] ?? 'C';
  const newDefault = DEFAULT_TRANSPOSITION[id] ?? 'C';
  setSrc((s) => {
    let next = setVoiceAttr(s, i, 'instrument', id);
    if (voice.transposition === oldDefault && newDefault !== oldDefault) {
      next = setVoiceAttr(next, i, 'in', newDefault === 'C' ? null : newDefault);
    }
    return next;
  });
}

export const pickTransposition = (i: number, id: string) => setSrc((s) => setVoiceAttr(s, i, 'in', id === 'C' ? null : id));

/** Delete a whole voice (undoable). */
export function deleteVoice(i: number): void {
  const v = voices()[i];
  if (!v || voices().length <= 1) return;
  // The mix rows before the voice goes (the score re-parses as soon as the text changes).
  const rows = withRows(usePlayback.getState().practice).filter((_, j) => j !== i);
  applyEdit({ src: removeVoice(getSrc(), i), sel: null });
  setPractice(rows);
  toast(tr("已刪除聲部「{name}」，按 ⌘Z / Ctrl+Z 可以復原", { name: v.name }));
}

/** Copy a voice under the next free name ("Alto 2"), select its first note, and return the name. */
export function duplicateVoiceAt(i: number): string | null {
  const list = voices();
  if (!list[i]) return null;
  const base = list[i].name.replace(/\s+\d+$/, '');
  const names = new Set(list.map((v) => v.name));
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  const name = `${base} ${n}`;
  const next = duplicateVoice(getSrc(), i, name);
  const parsed = parseLegato(next);
  const first = voiceTokens(parsed, i + 1, contextOf(parsed)).find(isMusic);
  const rows = withRows(usePlayback.getState().practice);
  rows.splice(i + 1, 0, rows[i] ?? DEFAULT_PRACTICE);
  applyEdit({ src: next, sel: first ? { voice: i + 1, at: first.abs } : null });
  setPractice(rows);
  return name;
}

/** Move a voice up (-1) or down (1), with its mix. */
export function moveVoiceBy(i: number, dir: -1 | 1): void {
  const j = i + dir;
  const rows = withRows(usePlayback.getState().practice);
  if (!rows[j]) return;
  [rows[i], rows[j]] = [rows[j], rows[i]];
  applyEdit({ src: moveVoice(getSrc(), i, dir), sel: null });
  setPractice(rows);
}

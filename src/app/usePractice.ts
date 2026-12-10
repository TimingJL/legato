// Practice mix, tempo override, and key / instrument edits. One row per voice.

import { useEffect, useState } from 'react';
import { setTranspose, setVoiceAttr, type Score } from '../legato/format';
import { transposeTo, type KeyInfo } from '../legato/keys';
import { DEFAULT_TRANSPOSITION } from '../legato/transpositions';
import { DEFAULT_PRACTICE, MAX_BPM, MIN_BPM, type Practice } from './preferences';

export function usePractice(
  score: Score,
  setSrc: (value: string | ((prev: string) => string)) => void,
  origKey: KeyInfo | null,
) {
  const [bpmOverride, setBpmOverride] = useState<number | null>(null);
  const [practice, setPractice] = useState<Practice[]>([]);
  const bpm = bpmOverride ?? score.tempo;

  // Keep one practice row per voice. The list is reset when switching scores.
  useEffect(() => {
    setPractice((prev) => score.voices.map((_, i) => prev[i] ?? DEFAULT_PRACTICE));
  }, [score.voices.length]);

  const commitBpm = (value: number) => {
    if (!Number.isFinite(value)) return;
    const v = Math.round(Math.max(MIN_BPM, Math.min(MAX_BPM, value)));
    setBpmOverride(v === score.tempo ? null : v);
  };

  const withRows = (prev: Practice[]) => score.voices.map((_, j) => prev[j] ?? DEFAULT_PRACTICE);

  const updatePractice = (i: number, patch: Partial<Practice>) =>
    setPractice((prev) => withRows(prev).map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const focusVoice = (i: number) =>
    setPractice((prev) => withRows(prev).map((p, j) => ({ ...p, muted: false, solo: false, volume: j === i ? 1 : 0.2 })));

  const resetMix = () => setPractice(() => score.voices.map(() => DEFAULT_PRACTICE));

  const pickKey = (targetPc: number) => {
    if (!origKey) return;
    setSrc((s) => setTranspose(s, transposeTo(origKey.pc, targetPc)));
  };

  const transposeBy = (d: number) => {
    const next = Math.max(-12, Math.min(12, score.transpose + d));
    setSrc((s) => setTranspose(s, next));
  };

  const pickInstrument = (i: number, id: string) => {
    const voice = score.voices[i];
    const oldDefault = DEFAULT_TRANSPOSITION[voice.instrument] ?? 'C';
    const newDefault = DEFAULT_TRANSPOSITION[id] ?? 'C';
    setSrc((s) => {
      let next = setVoiceAttr(s, i, 'instrument', id);
      // Follow the instrument's usual transposition unless the user picked a different one.
      if (voice.transposition === oldDefault && newDefault !== oldDefault) {
        next = setVoiceAttr(next, i, 'in', newDefault === 'C' ? null : newDefault);
      }
      return next;
    });
  };

  const pickTransposition = (i: number, id: string) =>
    setSrc((s) => setVoiceAttr(s, i, 'in', id === 'C' ? null : id));

  return {
    practice,
    setPractice,
    bpm,
    bpmOverride,
    setBpmOverride,
    commitBpm,
    withRows,
    updatePractice,
    focusVoice,
    resetMix,
    pickKey,
    transposeBy,
    pickInstrument,
    pickTransposition,
  };
}

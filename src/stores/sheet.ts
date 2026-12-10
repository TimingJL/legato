// The score as drawn on screen: the abcjs tune (null until drawn), where each
// measure starts, and the practice range clamped to the measures that exist.
// ScoreView draws the score and fills this in; the top bar, the patch panel
// and the export dialog read it.
import { useMemo } from 'react';
import { create } from 'zustand';
import type { TuneObject } from 'abcjs';
import { measureCount, measureStarts } from '../legato/measures';
import { useEditor } from './editor';

interface SheetState {
  tune: TuneObject | null;
  /** Where each measure starts, in whole notes (one extra entry for the end). */
  starts: number[];
  /** Select a reminder's measures on the score and flash them; set by ScoreView. */
  goToNote: (note: string, delay?: number) => void;
}

export const useSheet = create<SheetState>()(() => ({
  tune: null,
  starts: [0],
  goToNote: () => {},
}));

export function setTune(tune: TuneObject | null): void {
  useSheet.setState({ tune, starts: tune ? measureStarts(tune) : [0] });
}

export const setGoToNote = (goToNote: SheetState['goToNote']) => useSheet.setState({ goToNote });

export const useTotalMeasures = () => useSheet((s) => measureCount(s.starts));

/** The practice range within the measures the score has, or null. */
export function activeRangeOf(range: { from: number; to: number } | null, total: number) {
  return range && total > 0
    ? { from: Math.min(Math.max(1, range.from), total), to: Math.min(Math.max(range.from, range.to), total) }
    : null;
}

export function useActiveRange() {
  const total = useTotalMeasures();
  const range = useEditor((e) => e.range);
  const active = activeRangeOf(range, total);
  const from = active?.from;
  const to = active?.to;
  // The same object while the range is the same.
  return useMemo(() => (from === undefined || to === undefined ? null : { from, to }), [from, to]);
}

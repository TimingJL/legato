// Where each measure starts, in whole notes from the beginning — the same unit
// abcjs uses for audio. Measure 1 is the first measure (a pickup counts),
// matching the measure numbers printed on the score.
import type { TuneObject } from 'abcjs';

type El = {
  el_type: string;
  duration?: number;
  startTriplet?: number;
  tripletMultiplier?: number;
  endTriplet?: boolean;
};

/** Start of every measure, plus the end of the piece as the last entry. */
export function measureStarts(tune: TuneObject): number[] {
  const starts = [0];
  let pos = 0;
  let mult = 1;
  let inMeasure = false;
  for (const line of tune.lines ?? []) {
    const voice = line.staff?.[0]?.voices?.[0] as El[] | undefined;
    if (!voice) continue;
    for (const el of voice) {
      if (el.el_type === 'bar') {
        if (inMeasure) starts.push(pos);
        inMeasure = false;
      } else if (el.el_type === 'note') {
        if (el.startTriplet) mult = el.tripletMultiplier ?? 1;
        pos += (el.duration ?? 0) * mult;
        if (el.endTriplet) mult = 1;
        inMeasure = true;
      }
    }
  }
  if (inMeasure) starts.push(pos);
  return starts;
}

/** Number of measures described by a measureStarts() result. */
export function measureCount(starts: number[]): number {
  return Math.max(0, starts.length - 1);
}

/** The measure (1-based) containing a position. */
export function measureAt(starts: number[], whole: number): number {
  let m = 1;
  for (let i = 0; i < starts.length - 1; i++) if (whole >= starts[i] - 1e-9) m = i + 1;
  return m;
}

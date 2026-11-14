// Where a reminder points in the score: its measure (or measures) and the
// parts it names. Reminders are the "//" lines an import leaves, such as
//   "Alto：第 62 小節其他聲部都在唱…"
//   "自動修正：第 39 小節 Alto、Tenor、Bass：補上八分休止符"
//   "Tenor：第 3–5 小節低到 B1…"
//   "Piano: measure 116 is 4.333 beats…"

export interface NotePlace {
  from: number;
  to: number;
  /** Indexes of the parts named, in score order; empty when none is named. */
  voices: number[];
}

const MEASURE = /第\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*小節|\bmeasures?\s+(\d+)(?:\s*[–-]\s*(\d+))?/i;

export function notePlace(text: string, voiceNames: string[]): NotePlace | null {
  const m = text.match(MEASURE);
  if (!m) return null;
  const from = Number(m[1] ?? m[3]);
  const to = Number(m[2] ?? m[4] ?? from);
  if (!from || to < from) return null;

  // Part names: before the first colon ("Alto：…"), or between the measure and
  // the next colon ("…第 39 小節 Alto、Tenor：…").
  const at = m.index ?? 0;
  const before = text.slice(0, at).match(/^([^：:]+)[：:]\s*$/)?.[1] ?? '';
  const after = text.slice(at + m[0].length).match(/^[\s,，]*([^：:，,。]+)[：:]/)?.[1] ?? '';
  const names = [before, after]
    .flatMap((s) => s.split(/[、,，]\s*|\s+and\s+/))
    .map((s) => s.trim())
    .filter(Boolean);

  const voices = new Set<number>();
  for (const name of names) {
    const exact = voiceNames.indexOf(name);
    if (exact >= 0) voices.add(exact);
    // "Piano" names both "Piano RH" and "Piano LH".
    else voiceNames.forEach((v, i) => v.startsWith(`${name} `) && voices.add(i));
  }
  return { from, to, voices: [...voices].sort((a, b) => a - b) };
}

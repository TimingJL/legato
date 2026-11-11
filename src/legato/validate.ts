// Structural checks on a Legato score: parse errors, measures whose length
// doesn't match the meter, and voices with different measure counts.
import abcjs from 'abcjs';
import { parseLegato } from './format';
import { t as tr } from '../i18n';


export interface ScoreIssue {
  voice?: string;
  measure?: number;
  message: string;
}

function meterLength(meter: string): number | null {
  if (meter === 'C') return 1;
  if (meter === 'C|') return 1;
  const m = meter.match(/^(\d+)\/(\d+)$/);
  return m ? Number(m[1]) / Number(m[2]) : null;
}

export function checkScore(src: string): ScoreIssue[] {
  const { score, abc, errors } = parseLegato(src, { concert: true, barNumbers: 'none' });
  const issues: ScoreIssue[] = errors.map((message) => ({ message }));
  const expected = meterLength(score.meter);

  let tune;
  try {
    [tune] = abcjs.parseOnly(abc);
  } catch (e) {
    return [...issues, { message: tr("無法解析：{message}", { message: (e as Error).message }) }];
  }
  for (const w of tune.warnings ?? []) issues.push({ message: String(w).replace(/<[^>]+>/g, '') });

  // Sum note/rest durations between bar lines, per voice.
  const perVoice: number[][] = score.voices.map(() => [0]);
  // The last element of each staff so far (across lines).
  const prevOf = new Map<number, { el_type: string } | null>();
  for (const line of tune.lines ?? []) {
    (line.staff ?? []).forEach((staff, si) => {
      const bars = perVoice[si];
      if (!bars) return;
      for (const voice of staff.voices ?? []) {
        // abcjs marks a tuplet's multiplier on its first note and flags its last.
        let mult = 1;
        type El = {
          el_type: string;
          duration?: number;
          startTriplet?: number;
          tripletMultiplier?: number;
          endTriplet?: boolean;
          startEnding?: string;
        };
        let prev = (prevOf.get(si) ?? null) as El | null;
        for (const el of voice as El[]) {
          // "| [1": the ending marker right after a bar line starts no measure of its own.
          if (el.el_type === 'bar' && el.startEnding && prev?.el_type === 'bar') {
            prev = el;
            continue;
          }
          prev = el;
          prevOf.set(si, el);
          if (el.el_type === 'bar') bars.push(0);
          else if (el.el_type === 'note') {
            if (el.startTriplet) mult = el.tripletMultiplier ?? 1;
            bars[bars.length - 1] += (el.duration ?? 0) * mult;
            if (el.endTriplet) mult = 1;
          }
        }
      }
    });
  }

  const counts: number[] = [];
  perVoice.forEach((raw, vi) => {
    const bars = raw[raw.length - 1] === 0 ? raw.slice(0, -1) : raw;
    counts.push(bars.length);
    if (expected === null) return;
    bars.forEach((len, i) => {
      if (Math.abs(len - expected) < 1e-6) return;
      // A short first measure is a pickup; a short last measure completes it.
      if (len < expected && (i === 0 || i === bars.length - 1)) return;
      const beats = (x: number) => +(x * 4).toFixed(3);
      issues.push({
        voice: score.voices[vi].name,
        measure: i + 1,
        message: tr("第 {p0} 小節是 {p1} 拍，拍號 {meter} 應該是 {p3} 拍", { p0: i + 1, p1: beats(len), meter: score.meter, p3: beats(expected) }),
      });
    });
  });

  if (new Set(counts).size > 1) {
    issues.push({
      message: tr("各聲部的小節數不一致：{join}", { join: score.voices.map((v, i) => `${v.name} ${counts[i]}`).join('、') }),
    });
  }
  return issues;
}

export function formatIssues(issues: ScoreIssue[]): string {
  return issues.map((i) => (i.voice ? `${i.voice}：${i.message}` : i.message)).join('\n');
}

// Checks on a Legato score: parse errors, measures whose length doesn't match
// the meter, voices with different measure counts, and signs of a misread
// note in recognized choir parts: a part resting where the others sing the
// same words, a note out of the part's range (usually a wrong octave), and
// two characters on one note (usually a note that was not read).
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
  // The length each measure should have: the meter can change on the way ([M:2/4]).
  const meterOf: (number | null)[][] = score.voices.map(() => [expected]);
  // What is sung in each measure, per voice.
  const sung: Bar[][] = score.voices.map(() => [emptyBar()]);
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
          type?: string;
          value?: { num: string; den: string }[];
          rest?: unknown;
          pitches?: { pitch: number }[];
          lyric?: { syllable: string }[];
        };
        let prev = (prevOf.get(si) ?? null) as El | null;
        const marks = sung[si];
        for (const el of voice as El[]) {
          // "| [1": the ending marker right after a bar line starts no measure of its own.
          if (el.el_type === 'bar' && el.startEnding && prev?.el_type === 'bar') {
            prev = el;
            continue;
          }
          prev = el;
          prevOf.set(si, el);
          const meters = meterOf[si];
          if (el.el_type === 'bar') {
            bars.push(0);
            marks.push(emptyBar());
            meters.push(meters[meters.length - 1]);
          } else if (el.el_type === 'meter') {
            const v = el.value?.[0];
            meters[meters.length - 1] =
              el.type === 'common_time' || el.type === 'cut_time' ? 1 : v ? meterLength(`${v.num}/${v.den}`) : null;
          } else if (el.el_type === 'note') {
            if (el.startTriplet) mult = el.tripletMultiplier ?? 1;
            bars[bars.length - 1] += (el.duration ?? 0) * mult;
            if (el.endTriplet) mult = 1;
            const bar = marks[marks.length - 1];
            if (!el.rest && el.pitches?.length) {
              bar.notes++;
              for (const p of el.pitches) {
                bar.low = Math.min(bar.low, p.pitch);
                bar.high = Math.max(bar.high, p.pitch);
              }
            }
            for (const l of el.lyric ?? []) {
              const text = l.syllable.trim();
              if (!text) continue;
              bar.words.push(text);
              if ((text.match(/\p{Script=Han}/gu) ?? []).length > 1) bar.doubled.push(text);
            }
          }
        }
      }
    });
  }

  const counts: number[] = [];
  perVoice.forEach((raw, vi) => {
    const bars = raw[raw.length - 1] === 0 ? raw.slice(0, -1) : raw;
    counts.push(bars.length);
    bars.forEach((len, i) => {
      const expected = meterOf[vi][i] ?? null;
      if (expected === null) return;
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

  issues.push(...choirIssues(score.voices, sung));

  if (new Set(counts).size > 1) {
    issues.push({
      message: tr("各聲部的小節數不一致：{join}", { join: score.voices.map((v, i) => `${v.name} ${counts[i]}`).join('、') }),
    });
  }
  return issues;
}

interface Bar {
  /** Sung notes (not rests). */
  notes: number;
  /** Lowest and highest written pitch, in note names from middle C (C4 = 0). */
  low: number;
  high: number;
  words: string[];
  /** Syllables holding more than one character. */
  doubled: string[];
}

const emptyBar = (): Bar => ({ notes: 0, low: Infinity, high: -Infinity, words: [], doubled: [] });

/**
 * Where each choir part can sing, in note names from middle C (C4 = 0), as it
 * sounds, with room to spare: a note well past it is nearly always a misread octave.
 */
const RANGES: [RegExp, number, number][] = [
  [/^(soprano|sop|s\d?|女高音?)\b/i, -2, 14], // A3–C6
  [/^(alto|a\d?|女低音?)\b/i, -5, 10], // E3–F5
  [/^(tenor|ten|t\d?|男高音?)\b/i, -8, 6], // B2–B4
  [/^(bass|bas|b\d?|男低音?)\b/i, -12, 2], // D2–E4
];

const NOTE_NAMES = 'CDEFGAB';
const noteName = (step: number) => `${NOTE_NAMES[((step % 7) + 7) % 7]}${4 + Math.floor(step / 7)}`;

/** "第 3 小節" or "第 3–5 小節". */
const measures = (from: number, to: number) =>
  from === to ? tr("第 {p0} 小節", { p0: from }) : tr("第 {p0}–{p1} 小節", { p0: from, p1: to });

function choirIssues(voices: { name: string; clef: string }[], sung: Bar[][]): ScoreIssue[] {
  const issues: ScoreIssue[] = [];
  // Parts with words are the singers; the rules below are about them.
  const singers = voices.map((_, i) => i).filter((i) => sung[i].some((b) => b.words.length));
  const say = (vi: number, measure: number, message: string) => issues.push({ voice: voices[vi].name, measure, message });

  for (const vi of singers) {
    const bars = sung[vi];
    // A part resting through a measure where two or more others sing, while
    // it sang the same words as one of them right before or after.
    bars.forEach((bar, m) => {
      if (bar.notes > 0 || !bars[m - 1] && !bars[m + 1]) return;
      const singing = singers.filter((o) => o !== vi && sung[o][m]?.notes > 0 && sung[o][m].words.length);
      if (singing.length < 2) return;
      const together = (k: number) =>
        bars[k]?.words.length > 0 && singing.some((o) => sung[o][k]?.words.join('') === bars[k].words.join(''));
      if (!together(m - 1) && !together(m + 1)) return;
      say(vi, m + 1, tr("第 {p0} 小節其他聲部都在唱，這一部卻是休止符，可能漏讀了音符", { p0: m + 1 }));
    });

    // Two characters on one note.
    bars.forEach((bar, m) => {
      for (const text of bar.doubled)
        say(vi, m + 1, tr("第 {p0} 小節一個音唱「{p1}」兩個字，可能漏讀了一個音符", { p0: m + 1, p1: text }));
    });

    // Out of range: runs of measures, so a misread octave is one note, not ten.
    const range = RANGES.find(([re]) => re.test(voices[vi].name.trim()));
    if (!range) continue;
    // Written an octave above the sound (tenor clef "treble-8").
    const shift = voices[vi].clef.endsWith('-8') ? -7 : voices[vi].clef.endsWith('+8') ? 7 : 0;
    const out = (b: Bar) => b.notes > 0 && (b.low + shift < range[1] || b.high + shift > range[2]);
    for (let m = 0; m < bars.length; m++) {
      if (!out(bars[m])) continue;
      let end = m;
      while (end + 1 < bars.length && out(bars[end + 1])) end++;
      const run = bars.slice(m, end + 1);
      const low = Math.min(...run.map((b) => b.low)) + shift;
      const high = Math.max(...run.map((b) => b.high)) + shift;
      const what = low < range[1] ? tr("低到 {p0}", { p0: noteName(low) }) : tr("高到 {p0}", { p0: noteName(high) });
      say(vi, m + 1, tr("{p0}{p1}，超出這個聲部的音域，可能讀錯了八度", { p0: measures(m + 1, end + 1), p1: what }));
      m = end;
    }
  }
  return issues;
}

export function formatIssues(issues: ScoreIssue[]): string {
  return issues.map((i) => (i.voice ? `${i.voice}：${i.message}` : i.message)).join('\n');
}

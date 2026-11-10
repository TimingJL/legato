// Clicks on the beat: with the score, sharing its clock, or alone for practice.
import { beatOf } from './beam';
import { fraction } from './tokens';

export interface BeatMark {
  whole: number;
  measure: number;
  beat: number;
}

/** Every beat from `from` to `to` (whole notes), numbered within its measure. */
export function beatsInScore(starts: number[], meter: string, from: number, to: number): BeatMark[] {
  const beat = beatOf(meter);
  const marks: BeatMark[] = [];
  for (let i = 0; i < starts.length - 1; i++) {
    const a = starts[i];
    const b = starts[i + 1];
    for (let k = 0; ; k++) {
      const w = a + k * beat;
      if (w >= b - 1e-6) break;
      if (w >= from - 1e-9 && w < to - 1e-9) marks.push({ whole: w, measure: i + 1, beat: k + 1 });
    }
  }
  return marks;
}

/** Which measure and beat a score position falls in. */
export function placeAt(whole: number, starts: number[], meter: string): { measure: number; beat: number } {
  const beat = beatOf(meter);
  let m = 1;
  for (let i = 0; i < starts.length - 1; i++) if (whole >= starts[i] - 1e-9) m = i + 1;
  const origin = starts[m - 1] ?? 0;
  const end = starts[m] ?? origin + fraction(meter);
  const into = Math.max(0, Math.min(whole, end - 1e-6) - origin);
  return { measure: m, beat: Math.floor(into / beat + 1e-6) + 1 };
}

/** How many beats the meter counts in a bar (4/4 → 4, 6/8 → 2, 2/2 → 2). */
export function beatsPerBar(meter: string): number {
  const beat = beatOf(meter);
  const n = Math.round(fraction(meter) / beat);
  return Math.max(1, Math.min(12, n || 4));
}

export class Metronome {
  private timer = 0;
  private stopped = true;
  private ctx: AudioContext | null = null;
  private next = 0;
  private marks: BeatMark[] = [];
  private timeOf: (whole: number) => number = () => 0;
  private solo = false;
  private origin = 0;
  private secPerWhole = 1;
  private beatSec = 0.5;
  private perBar = 4;

  stop() {
    this.stopped = true;
    this.solo = false;
    window.clearInterval(this.timer);
  }

  get runningAlone(): boolean {
    return this.solo && !this.stopped;
  }

  /** Position of a solo metronome, in whole notes. */
  position(): number | null {
    if (!this.solo || this.stopped || !this.ctx) return null;
    return Math.max(0, this.ctx.currentTime - this.origin) / this.secPerWhole;
  }

  /** Clicks for a score that is already playing. `timeOf` maps a whole-note position to audio time. */
  follow(ctx: AudioContext, marks: BeatMark[], timeOf: (whole: number) => number) {
    this.stop();
    this.stopped = false;
    this.ctx = ctx;
    this.marks = marks;
    this.timeOf = timeOf;
    const now = ctx.currentTime;
    this.next = marks.findIndex((m) => timeOf(m.whole) >= now - 0.02);
    if (this.next < 0) return;
    this.timer = window.setInterval(() => this.pumpScore(), 25);
    this.pumpScore();
  }

  /** Clicks from beat 1, with no score playing. `bpm` is clicks per minute. */
  alone(ctx: AudioContext, bpm: number, beatsPerBar: number) {
    this.stop();
    this.stopped = false;
    this.solo = true;
    this.ctx = ctx;
    this.perBar = Math.max(1, Math.round(beatsPerBar));
    this.beatSec = 60 / Math.min(300, Math.max(20, bpm));
    this.secPerWhole = this.beatSec;
    this.origin = ctx.currentTime + 0.08;
    this.next = 0;
    this.timer = window.setInterval(() => this.pumpSolo(), 25);
    this.pumpSolo();
  }

  /** Where a solo metronome is, counted in its own beats per measure. */
  soloPlace(): { measure: number; beat: number } | null {
    if (!this.solo || this.stopped || !this.ctx) return null;
    const elapsed = this.ctx.currentTime - this.origin;
    if (elapsed < 0) return { measure: 1, beat: 1 };
    const i = Math.floor(elapsed / this.beatSec + 1e-6);
    return { measure: Math.floor(i / this.perBar) + 1, beat: (i % this.perBar) + 1 };
  }

  private pumpScore() {
    if (this.stopped || !this.ctx) return;
    const horizon = this.ctx.currentTime + 0.2;
    while (this.next < this.marks.length) {
      const t = this.timeOf(this.marks[this.next].whole);
      if (t > horizon) return;
      if (t >= this.ctx.currentTime - 0.02) this.click(t, this.marks[this.next].beat === 1);
      this.next++;
    }
    this.stop();
  }

  private pumpSolo() {
    if (this.stopped || !this.ctx) return;
    const horizon = this.ctx.currentTime + 0.2;
    while (this.next < 100000) {
      const t = this.origin + this.next * this.beatSec;
      if (t > horizon) return;
      if (t >= this.ctx.currentTime - 0.02) this.click(t, this.next % this.perBar === 0);
      this.next++;
    }
  }

  private click(time: number, accent: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1760 : 1175;
    gain.gain.setValueAtTime(accent ? 0.22 : 0.11, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.03);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.04);
  }
}

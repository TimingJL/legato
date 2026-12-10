// Playing the score: whether it is playing or paused, the practice tempo and
// mix, looping the range, following the notes, and the metronome. Choices the
// person makes once (clicks, sounding notes, even dynamics, metronome tempo)
// are remembered in localStorage.
import { create } from 'zustand';
import { storedNum, type Practice } from '../app/preferences';

type Next<T> = T | ((prev: T) => T);
const resolve = <T,>(next: Next<T>, prev: T): T => (typeof next === 'function' ? (next as (p: T) => T)(prev) : next);

export interface Place {
  measure: number;
  beat: number;
}

interface PlaybackState {
  playing: boolean;
  /** Instruments are loading before the first note. */
  loading: boolean;
  /** Where playback was paused (whole notes), or null when stopped. */
  pausedAt: number | null;
  /** Keep scrolling to the notes being played. */
  follow: boolean;
  /** Loop the practice range instead of playing it once. */
  loopRange: boolean;
  /** Practice tempo in quarter notes per minute; null follows the score. */
  bpmOverride: number | null;
  /** Volume, mute and solo per voice. */
  practice: Practice[];
  /** Click the beat while the score plays. */
  clickOn: boolean;
  /** Clicking a note sounds it. */
  hearClick: boolean;
  /** Every note at one loudness, ignoring pp / ff. */
  evenDynamics: boolean;
  /** The metronome running on its own (not with the score). */
  metroSolo: boolean;
  metroBpm: number;
  metroBeats: number;
  /** Measure and beat being played, while playing or clicking. */
  place: Place | null;
}

function stored(key: string, on: string): boolean {
  try {
    return localStorage.getItem(key) === on;
  } catch {
    return false;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function storedNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    return storedNum(key, fallback, min, max);
  } catch {
    return fallback;
  }
}

export const usePlayback = create<PlaybackState>()(() => ({
  playing: false,
  loading: false,
  pausedAt: null,
  follow: true,
  loopRange: false,
  bpmOverride: null,
  practice: [],
  clickOn: stored('legato:metronome', '1'),
  hearClick: !stored('legato:hearClick', '0'),
  evenDynamics: stored('legato:evenDynamics', '1'),
  metroSolo: false,
  metroBpm: storedNumber('legato:metroBpm', 100, 30, 300),
  metroBeats: storedNumber('legato:metroBeats', 4, 1, 12),
  place: null,
}));

const set = usePlayback.setState;
const field =
  <K extends keyof PlaybackState>(key: K) =>
  (next: Next<PlaybackState[K]>) =>
    set((s) => ({ [key]: resolve(next, s[key]) }) as Pick<PlaybackState, K>);

export const setPlaying = field('playing');
export const setLoading = field('loading');
export const setPausedAt = field('pausedAt');
export const setFollow = field('follow');
export const setLoopRange = field('loopRange');
export const setBpmOverride = field('bpmOverride');
export const setPractice = field('practice');
export const setMetroSolo = field('metroSolo');

export function setPlace(next: Place | null): void {
  const prev = usePlayback.getState().place;
  // Called every frame while playing: only store a change of measure or beat.
  if (prev === next || (prev && next && prev.measure === next.measure && prev.beat === next.beat)) return;
  set({ place: next });
}

export function setClickOn(on: boolean): void {
  set({ clickOn: on });
  remember('legato:metronome', on ? '1' : '0');
}

export function setHear(on: boolean): void {
  set({ hearClick: on });
  remember('legato:hearClick', on ? '1' : '0');
}

export function setEvenDynamics(on: boolean): void {
  set({ evenDynamics: on });
  remember('legato:evenDynamics', on ? '1' : '0');
}

export function setMetroBpm(bpm: number): void {
  const v = Math.min(300, Math.max(30, Math.round(bpm)));
  set({ metroBpm: v });
  remember('legato:metroBpm', String(v));
}

export function setMetroBeats(beats: number): void {
  const v = Math.min(12, Math.max(1, Math.round(beats) || 1));
  set({ metroBeats: v });
  remember('legato:metroBeats', String(v));
}

/** The practice tempo: within limits, and following the score again when set back to its tempo. */
export function setPracticeTempo(value: number, scoreTempo: number): void {
  if (!Number.isFinite(value)) return;
  const v = Math.round(Math.max(20, Math.min(300, value)));
  set({ bpmOverride: v === scoreTempo ? null : v });
}

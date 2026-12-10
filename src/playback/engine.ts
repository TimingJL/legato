// The sound and the lit notes. One player, one metronome and one set of lit
// notes for the page, kept outside React: they hold audio nodes and timers,
// and lighting a note changes a class on the SVG directly (a dozen times a
// second), never React state. The playback store says what is happening;
// this module makes it happen.
import abcjs, { type TuneObject } from 'abcjs';
import { Player, type VoiceMix } from '../legato/player';
import { Metronome, beatsInScore, placeAt } from '../legato/metronome';
import {
  setLoading,
  setMetroSolo,
  setPausedAt,
  setPlace,
  setPlaying,
  setFollow,
  setClickOn,
  setEvenDynamics as saveEvenDynamics,
  usePlayback,
  type Place,
} from '../stores/playback';
import { toast } from '../stores/ui';
import { t as tr } from '../i18n';

/** What to play: the drawn score and how to play it. App updates it on every render. */
export interface PlayContext {
  tune: TuneObject | null;
  mix: VoiceMix[];
  /** Practice tempo, quarter notes per minute. */
  bpm: number;
  transpose: number;
  /** Per voice: semitones the written part sits above concert pitch. */
  writtenOffsets: number[];
  /** Where each measure starts, in whole notes. */
  starts: number[];
  meter: string;
  /** The practice range, in whole notes. */
  range: { from: number; to: number } | null;
  /** The playback start point, in whole notes. */
  caretWhole: number | null;
  /** Bring the lit notes into view. */
  scrollToLit: (onlyIfNeeded: boolean) => void;
}

let ctx: PlayContext | null = null;
let player: Player | null = null;
let metronome: Metronome | null = null;
let timing: InstanceType<typeof abcjs.TimingCallbacks> | null = null;
// Notes lit up during playback, per voice: a held note stays lit until that
// voice moves on, however much the other voices move meanwhile.
const lit = new Map<number, Element[]>();

const getPlayer = () => (player ??= new Player());
const getMetronome = () => (metronome ??= new Metronome());

/** Keep the engine's picture of the score current. */
export function updatePlayContext(next: PlayContext): void {
  ctx = next;
}

/** The practice range changed before the next render (so a play started now uses it). */
export function setPlayRange(range: PlayContext['range']): void {
  if (ctx) ctx = { ...ctx, range };
}

export const isPlaying = () => player?.playing ?? false;
/** Where the sound is now, in whole notes from the start. */
export const position = () => player?.position() ?? 0;
export const setMix = (mix: VoiceMix[]) => player?.setMix(mix);

/** Sound one note (clicking or typing it). */
export function previewNote(voice: number, instrument: string, midi: number): void {
  void getPlayer().preview(voice, instrument, midi).catch(() => {});
}

export function litElements(): Element[] {
  return [...lit.values()].flat().filter((e) => e.isConnected);
}

export function clearHighlight(): void {
  lit.forEach((els) => els.forEach((e) => e.classList.remove('playing', 'playing-rest')));
  lit.clear();
}

/**
 * Stop the sound and the highlighting, keeping the paused position.
 * `keepLit` leaves the current notes lit, to show where playback paused.
 */
export function halt(keepLit = false): void {
  player?.stop();
  timing?.stop();
  metronome?.stop();
  setMetroSolo(false);
  if (!keepLit) clearHighlight();
  setPlaying(false);
  setLoading(false);
}

/** Full stop: the next play starts from the beginning (or the range start). */
export function stop(): void {
  halt();
  setPausedAt(null);
}

export function pause(): void {
  const pos = position();
  halt(true);
  setPausedAt(pos);
}

/** Where playback starting at `from` stops: the range end if inside the range, else the last measure. */
function endOf(c: PlayContext, from: number): number | undefined {
  return c.range && from < c.range.to - 1e-9 ? c.range.to : undefined;
}

/** Click the beats along with the sound, from `from` to where playback stops. */
function clickAlong(c: PlayContext, from: number, to: number | undefined): void {
  const timeline = getPlayer().timeline();
  if (!timeline) return;
  const end = to ?? c.starts[c.starts.length - 1] ?? from;
  getMetronome().follow(
    timeline.ctx,
    beatsInScore(c.starts, c.meter, from, end),
    (w) => timeline.startedAt + (w - timeline.offsetWhole) * timeline.secPerWhole,
  );
}

/** Light each note as it is played, and keep it in view while following. */
function lightNotes(c: PlayContext, tune: TuneObject, qpm: number, from: number, to: number | undefined) {
  // abcjs counts this tempo in the meter's beat (a half note in 2/2, a dotted
  // quarter in 6/8), while the audio counts quarter notes.
  const beatBpm = qpm / (4 * tune.getBeatLength());
  const next = new abcjs.TimingCallbacks(tune, {
    qpm: beatBpm,
    eventCallback: (ev) => {
      if (!ev?.elements) {
        clearHighlight();
        return undefined;
      }
      // Don't run the highlight past the end of the selection while the audio wraps around.
      if (to !== undefined && ev.milliseconds >= ((to * 240) / qpm) * 1000 - 5) {
        clearHighlight();
        return undefined;
      }
      // Each group is one note (or rest) starting now: it replaces what was lit
      // in its own voice only. Rests light up too, so a resting part can
      // still see where it is (and count its way to its entry).
      for (const group of ev.elements) {
        const first = group[0];
        if (!first) continue;
        const v = Number(first.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/)?.[1] ?? -1);
        lit.get(v)?.forEach((e) => e.classList.remove('playing', 'playing-rest'));
        const cls = first.classList.contains('abcjs-rest') ? 'playing-rest' : 'playing';
        group.forEach((el) => el.classList.add(cls));
        lit.set(v, [...group]);
      }
      if (usePlayback.getState().follow) c.scrollToLit(true);
      return undefined;
    },
  });
  // The constructor rounds qpm down to a whole number (66.7 → 66 in 6/8), which drifts.
  if (!Number.isInteger(beatBpm)) {
    (next as unknown as { qpm: number }).qpm = beatBpm;
    next.replaceTarget(tune);
  }
  timing = next;
  const fromSeconds = (from * 240) / qpm;
  window.setTimeout(() => next.start(fromSeconds, 'seconds'), getPlayer().leadIn() * 1000);
}

/**
 * Play from `fromWhole`; by default from the range start, else the caret,
 * else the beginning. Inside the practice range, playback stops (or loops)
 * at its end.
 */
export async function play(fromWhole?: number): Promise<void> {
  const c = ctx;
  if (!c?.tune) return;
  const tune = c.tune;
  // A fresh start (the play button, not a resume or a loop) follows again.
  const fresh = fromWhole === undefined;
  const from = fromWhole ?? c.range?.from ?? c.caretWhole ?? 0;
  const to = endOf(c, from);
  halt();
  setPausedAt(null);
  setLoading(true);
  const qpm = c.bpm;
  let started: boolean;
  try {
    started = await getPlayer().play({
      tune,
      mix: c.mix,
      tempo: qpm,
      transpose: c.transpose,
      writtenOffsets: c.writtenOffsets,
      fromWhole: from,
      toWhole: to,
      evenDynamics: usePlayback.getState().evenDynamics,
      onEnd: () => {
        const range = ctx?.range;
        if (usePlayback.getState().loopRange && range && to !== undefined) {
          void play(range.from);
          return;
        }
        timing?.stop();
        clearHighlight();
        setPlaying(false);
      },
    });
  } catch (err) {
    setLoading(false);
    toast(tr("載入音色失敗：{message}", { message: (err as Error).message }));
    return;
  }
  // Stopped, or another play started, while the instruments loaded.
  if (!started) return;
  setLoading(false);
  setPlaying(true);
  if (fresh) setFollow(true);
  if (usePlayback.getState().clickOn) clickAlong(c, from, to);
  lightNotes(c, tune, qpm, from, to);
}

/** Turn the clicks on or off while playing. */
export function clicksWhilePlaying(on: boolean): void {
  if (!isPlaying()) return;
  if (!on) {
    metronome?.stop();
    return;
  }
  const c = ctx;
  if (!c) return;
  const from = position();
  clickAlong(c, from, endOf(c, from));
}

/** Start the metronome on its own (stopping the score), or stop it. */
export function toggleSoloMetronome(): void {
  if (usePlayback.getState().metroSolo) {
    metronome?.stop();
    setMetroSolo(false);
    return;
  }
  if (isPlaying()) halt();
  setMetroSolo(true);
}

/** Run the metronome on its own at this tempo; returns a function that cancels a start still loading. */
export function runSoloMetronome(bpm: number, beats: number): () => void {
  let cancel = false;
  void getPlayer()
    .output()
    .then((audio) => {
      if (cancel || player?.playing) return;
      getMetronome().alone(audio, bpm, beats);
    });
  return () => {
    cancel = true;
  };
}

/** Follow the measure and beat being played (or clicked alone), once a frame. */
export function trackPlace(): () => void {
  let frame = 0;
  const tick = () => {
    const c = ctx;
    const { playing } = usePlayback.getState();
    const next: Place | null | undefined = playing
      ? c && placeAt(position(), c.starts, c.meter)
      : metronome?.soloPlace();
    if (next) setPlace(next);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/** The play button: pause while playing, else play (resuming where it paused). */
export function playOrPause(): void {
  const { playing, pausedAt } = usePlayback.getState();
  if (playing) pause();
  else void play(pausedAt ?? undefined);
}

/** The "find" button: stop following, or bring the lit notes into view (and follow while playing). */
export function findPlaying(): void {
  const { follow, playing } = usePlayback.getState();
  if (follow && playing) return setFollow(false);
  ctx?.scrollToLit(false);
  if (playing) setFollow(true);
}

/** The clicks switch: remembered, and applied at once if playing. */
export function setClicks(on: boolean): void {
  setClickOn(on);
  clicksWhilePlaying(on);
}

/** The even-dynamics switch: remembered, and while playing, carry on from the same spot with the new loudness. */
export function setEvenDynamics(on: boolean): void {
  saveEvenDynamics(on);
  if (isPlaying()) void play(position());
}

// Start the score from a whole-note position.
import abcjs, { type TuneObject } from 'abcjs';
import { t as tr } from '../i18n';
import { beatsInScore, type Metronome } from '../legato/metronome';
import type { Player, VoiceMix } from '../legato/player';
import { toast } from './uiStore';

export function runPlayback(
  fromWhole: number | undefined,
  opts: {
    tune: TuneObject | null;
    halt: (keepLit?: boolean) => void;
    setPausedAt: (at: number | null) => void;
    setLoading: (loading: boolean) => void;
    setPlaying: (playing: boolean) => void;
    setFollow: (follow: boolean) => void;
    bpm: number;
    meter: string;
    transpose: number;
    player: () => Player;
    heardMix: VoiceMix[];
    offsets: number[];
    evenDynamics: boolean;
    loopRef: { current: { rangeWhole: { from: number; to: number } | null; loop: boolean } };
    caretRef: { current: number | null };
    clickOnRef: { current: boolean };
    starts: number[];
    metro: () => Metronome;
    timingRef: { current: InstanceType<typeof abcjs.TimingCallbacks> | null };
    clearHighlight: () => void;
    highlighted: { current: Map<number, Element[]> };
    followRef: { current: boolean };
    scrollToPlaying: (onlyIfNeeded: boolean) => void;
    playRef: { current: (from: number) => void };
  },
): Promise<void> {
  const {
    tune, halt, setPausedAt, setLoading, setPlaying, setFollow, bpm, meter, transpose,
    player, heardMix, offsets, evenDynamics, loopRef, caretRef, clickOnRef, starts, metro,
    timingRef, clearHighlight, highlighted, followRef, scrollToPlaying, playRef,
  } = opts;
  return (async () => {
      if (!tune) return;
      // A fresh start (the play button, not a resume or a loop) follows again.
      const fresh = fromWhole === undefined;
      const r = loopRef.current.rangeWhole;
      const from = fromWhole ?? r?.from ?? caretRef.current ?? 0;
      // Inside (or before) the practice range: stop at its end.
      const to = r && from < r.to - 1e-9 ? r.to : undefined;
      halt();
      setPausedAt(null);
      setLoading(true);
      const qpm = bpm;
      let started: boolean;
      try {
        started = await player().play({
          tune,
          mix: heardMix,
          tempo: qpm,
          transpose: transpose,
          writtenOffsets: offsets,
          fromWhole: from,
          toWhole: to,
          evenDynamics,
          onEnd: () => {
            const { rangeWhole: cur, loop } = loopRef.current;
            if (loop && cur && to !== undefined) {
              void playRef.current(cur.from);
              return;
            }
            timingRef.current?.stop();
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
      if (clickOnRef.current) {
        const timeline = player().timeline();
        if (timeline) {
          const end = to ?? starts[starts.length - 1] ?? from;
          metro().follow(
            timeline.ctx,
            beatsInScore(starts, meter, from, end),
            (w) => timeline.startedAt + (w - timeline.offsetWhole) * timeline.secPerWhole,
          );
        }
      }

      // abcjs counts this tempo in the meter's beat (a half note in 2/2, a dotted
      // quarter in 6/8), while the audio counts quarter notes.
      const beatBpm = qpm / (4 * tune.getBeatLength());
      const timing = new abcjs.TimingCallbacks(tune, {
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
            highlighted.current.get(v)?.forEach((e) => e.classList.remove('playing', 'playing-rest'));
            const cls = first.classList.contains('abcjs-rest') ? 'playing-rest' : 'playing';
            group.forEach((el) => el.classList.add(cls));
            highlighted.current.set(v, [...group]);
          }
          if (followRef.current) scrollToPlaying(true);
          return undefined;
        },
      });
      // The constructor rounds qpm down to a whole number (66.7 → 66 in 6/8), which drifts.
      if (!Number.isInteger(beatBpm)) {
        (timing as unknown as { qpm: number }).qpm = beatBpm;
        timing.replaceTarget(tune);
      }
      timingRef.current = timing;
      const fromSeconds = (from * 240) / qpm;
      window.setTimeout(() => timing.start(fromSeconds, 'seconds'), player().leadIn() * 1000);

  })();
}

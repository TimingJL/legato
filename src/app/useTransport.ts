// Playback, the metronome, and the effects that restart or stop them.
// Switching scores stops first, before any effect that looks at `playing`.

import { useCallback, useEffect, useRef, useState } from 'react';
import abcjs, { type TuneObject } from 'abcjs';
import { loadPartView, type PartScore } from '../legato/parts';
import { Player, type VoiceMix } from '../legato/player';
import { Metronome, beatsInScore } from '../legato/metronome';
import { storedNum, type Practice } from './preferences';
import { runPlayback } from './playback';

export function useTransport(input: {
  tune: TuneObject | null;
  offsets: number[];
  meter: string;
  transpose: number;
  bpm: number;
  heardMix: VoiceMix[];
  mix: VoiceMix[];
  starts: number[];
  rangeWhole: { from: number; to: number } | null;
  loopRange: boolean;
  caretWhole: number | null;
  scoreRef: { current: HTMLDivElement | null };
  setBpmOverride: (bpm: number | null) => void;
  setPractice: (rows: Practice[]) => void;
  setRange: (range: { from: number; to: number } | null) => void;
  setCaret: (caret: null) => void;
  setSel: (sel: null) => void;
  setVoiceMenu: (menu: null) => void;
  history: { clear: () => void };
  scoreId: string;
  partStoreRef: { current: Record<string, PartScore[]> };
  setPartId: (id: string | null) => void;
  setCustomVoices: (voices: string[] | null) => void;
  partVoices: number[] | null;
}) {
  const {
    tune, offsets, meter, transpose, bpm, heardMix, mix, starts, rangeWhole, loopRange, caretWhole,
    scoreRef, setBpmOverride, setPractice, setRange, setCaret, setSel, setVoiceMenu,
    history, scoreId, partStoreRef, setPartId, setCustomVoices, partVoices,
  } = input;

  const [playing, setPlaying] = useState(false);
  // Clicks with the score. Remembered. Solo practice uses the same switch.
  const [clickOn, setClickOn] = useState(() => localStorage.getItem('legato:metronome') === '1');
  // Clicking a note sounds it. On unless it was turned off. Editing and reading share this.
  const [hearClick, setHearClick] = useState(() => localStorage.getItem('legato:hearClick') !== '0');
  // Plays every note at one loudness, ignoring pp/ff/fp. Remembered.
  const [evenDynamics, setEvenDynamicsState] = useState(() => localStorage.getItem('legato:evenDynamics') === '1');
  // Set when the switch is flipped, so a change mid-playback restarts from the same spot.
  const dynamicsSwitched = useRef(false);
  const setEvenDynamics = (next: boolean) => {
    dynamicsSwitched.current = true;
    setEvenDynamicsState(next);
    try {
      localStorage.setItem('legato:evenDynamics', next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  const setHear = (next: boolean) => {
    setHearClick(next);
    try {
      localStorage.setItem('legato:hearClick', next ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  const [metroSolo, setMetroSolo] = useState(false);
  const [metroBpm, setMetroBpm] = useState(() => storedNum('legato:metroBpm', 100, 30, 300));
  const [metroBeats, setMetroBeats] = useState(() => storedNum('legato:metroBeats', 4, 1, 12));
  // Position (whole notes) where playback was paused, or null when stopped.
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  // While playing: keep scrolling the score to the notes being played.
  // Playback follows the lit notes unless the listener turns it off.
  const [follow, setFollow] = useState(true);
  const followRef = useRef(false);
  followRef.current = follow;

  const playerRef = useRef<Player | null>(null);
  const timingRef = useRef<InstanceType<typeof abcjs.TimingCallbacks> | null>(null);
  const metroRef = useRef<Metronome | null>(null);
  const clickOnRef = useRef(clickOn);
  clickOnRef.current = clickOn;
  const metro = () => (metroRef.current ??= new Metronome());
  // Notes lit up during playback, per voice: a held note stays lit until that
  // voice moves on, however much the other voices move meanwhile.
  const highlighted = useRef(new Map<number, Element[]>());
  const player = () => (playerRef.current ??= new Player());

  const clearHighlight = () => {
    highlighted.current.forEach((els) => els.forEach((e) => e.classList.remove('playing', 'playing-rest')));
    highlighted.current.clear();
  };

  /** Bring these score elements into view (the pane, or the page on phones). */
  const scrollToEls = useCallback((els: Element[], onlyIfNeeded: boolean) => {
    const pane = scoreRef.current?.closest<HTMLElement>('.score-pane');
    if (!els.length || !pane) return false;
    const rs = els.map((e) => e.getBoundingClientRect());
    const top = Math.min(...rs.map((r) => r.top));
    const bottom = Math.max(...rs.map((r) => r.bottom));
    const left = Math.min(...rs.map((r) => r.left));
    const right = Math.max(...rs.map((r) => r.right));
    // On phones the page scrolls instead of the score pane.
    const inPane = pane.scrollHeight > pane.clientHeight + 1;
    const pr = pane.getBoundingClientRect();
    const bar = pane.querySelector('.score-bar')?.getBoundingClientRect().height ?? 0;
    const viewTop = (inPane ? pr.top : Math.max(pr.top, 0)) + bar;
    const viewBottom = inPane ? pr.bottom : window.innerHeight;
    const h = viewBottom - viewTop;
    const fitsV = top >= viewTop && bottom <= viewTop + h * 0.85;
    const fitsH = left >= pr.left && right <= pr.right;
    const dy = onlyIfNeeded && fitsV ? 0 : (top + bottom) / 2 - (viewTop + h * 0.4);
    const dx = onlyIfNeeded && fitsH ? 0 : fitsH ? 0 : (left + right) / 2 - (pr.left + pr.right) / 2;
    if (inPane) {
      if (dx || dy) pane.scrollBy({ top: dy, left: dx, behavior: 'smooth' });
    } else {
      if (dy) window.scrollBy({ top: dy, behavior: 'smooth' });
      if (dx) pane.scrollBy({ left: dx, behavior: 'smooth' });
    }
    return true;
  }, [scoreRef]);

  // Bring the lit notes into view. `onlyIfNeeded`: leave the view alone while they
  // are comfortably visible (used while following, so the page doesn't jitter).
  const scrollToPlaying = useCallback(
    (onlyIfNeeded: boolean) =>
      scrollToEls([...highlighted.current.values()].flat().filter((e) => e.isConnected), onlyIfNeeded),
    [scrollToEls],
  );

  // Stop the sound and the highlighting; keeps the paused position.
  // `keepLit` leaves the current notes lit, to show where playback paused.
  const halt = useCallback((keepLit = false) => {
    playerRef.current?.stop();
    timingRef.current?.stop();
    metroRef.current?.stop();
    setMetroSolo(false);
    if (!keepLit) clearHighlight();
    setPlaying(false);
    setLoading(false);
  }, []);

  // Full stop: the next play starts from the beginning (or the range start).
  const stop = useCallback(() => {
    halt();
    setPausedAt(null);
  }, [halt]);

  // onEnd runs later; read the latest range and loop setting through a ref.
  const loopRef = useRef({ rangeWhole, loop: loopRange });
  loopRef.current = { rangeWhole, loop: loopRange };
  const caretRef = useRef<number | null>(null);
  caretRef.current = caretWhole;

  // Switching scores: stop and reset practice settings. This effect is registered
  // before the ones that restart playback, so a tempo change cannot start the new score.
  useEffect(() => {
    stop();
    setBpmOverride(null);
    setPractice([]);
    setRange(null);
    setCaret(null);
    setSel(null);
    setVoiceMenu(null);
    history.clear();
    const view = loadPartView(scoreId);
    const known = view && 'id' in view && (partStoreRef.current[scoreId] ?? []).some((p) => p.id === view.id);
    if (known && view && 'id' in view) {
      setPartId(view.id);
      setCustomVoices(null);
    } else if (view && 'voices' in view) {
      setPartId(null);
      setCustomVoices(view.voices);
    } else {
      setPartId(null);
      setCustomVoices(null);
    }
  }, [scoreId, stop, history, partStoreRef, setBpmOverride, setPractice, setRange, setCaret, setSel, setVoiceMenu, setPartId, setCustomVoices]);

  // A different part is a different page: stop, and drop a caret that pointed into the old drawing.
  const partSig = partVoices == null ? '*' : partVoices.join(',');
  const partSeen = useRef(false);
  useEffect(() => {
    if (!partSeen.current) {
      partSeen.current = true;
      return;
    }
    halt();
    setPausedAt(null);
    setCaret(null);
    setSel(null);
  }, [partSig, halt, setCaret, setSel]);

  const play = useCallback(
    (fromWhole?: number) =>
      runPlayback(fromWhole, {
        tune,
        halt,
        setPausedAt,
        setLoading,
        setPlaying,
        setFollow,
        bpm,
        meter,
        transpose,
        player,
        heardMix,
        offsets,
        evenDynamics,
        loopRef,
        caretRef,
        clickOnRef,
        starts,
        metro,
        timingRef,
        clearHighlight,
        highlighted,
        followRef,
        scrollToPlaying,
        playRef,
      }),
    [tune, heardMix, bpm, meter, transpose, offsets, starts, halt, scrollToPlaying, evenDynamics],
  );

  // Scrolling the score by hand stops following. Looking around before play
  // does not, so the next playback still starts by following.
  useEffect(() => {
    if (!follow || !playing) return;
    const off = () => setFollow(false);
    window.addEventListener('wheel', off, { passive: true });
    window.addEventListener('touchmove', off, { passive: true });
    return () => {
      window.removeEventListener('wheel', off);
      window.removeEventListener('touchmove', off);
    };
  }, [follow, playing]);
  const playRef = useRef(play);
  playRef.current = play;

  // Switching dynamics while playing: carry on from the same spot with the new loudness.
  useEffect(() => {
    if (!dynamicsSwitched.current) return;
    dynamicsSwitched.current = false;
    if (playing) void playRef.current(playerRef.current?.position() ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evenDynamics]);

  const pause = () => {
    const pos = playerRef.current?.position() ?? 0;
    halt(true);
    setPausedAt(pos);
  };

  // Live mixer changes.
  useEffect(() => {
    playerRef.current?.setMix(mix);
  }, [mix]);

  // Tempo change while playing: continue from the current spot at the new tempo.
  const bpmRef = useRef(bpm);
  useEffect(() => {
    if (bpmRef.current === bpm) return;
    bpmRef.current = bpm;
    if (playerRef.current?.playing) void play(playerRef.current.position());
  }, [bpm, play]);

  useEffect(() => {
    if (!metroSolo) return;
    let cancel = false;
    void player().output().then((ctx) => {
      if (cancel || playerRef.current?.playing) return;
      metro().alone(ctx, metroBpm, metroBeats);
    });
    return () => {
      cancel = true;
    };
  }, [metroSolo, metroBpm, metroBeats]);

  useEffect(() => {
    localStorage.setItem('legato:metronome', clickOn ? '1' : '0');
    localStorage.setItem('legato:metroBpm', String(metroBpm));
    localStorage.setItem('legato:metroBeats', String(metroBeats));
  }, [clickOn, metroBpm, metroBeats]);

  const setClicks = (next: boolean) => {
    setClickOn(next);
    if (!playing) return;
    if (!next) {
      metro().stop();
      return;
    }
    const timeline = player().timeline();
    if (!timeline) return;
    const from = player().position();
    const end = toOf(from);
    metro().follow(
      timeline.ctx,
      beatsInScore(starts, meter, from, end),
      (w) => timeline.startedAt + (w - timeline.offsetWhole) * timeline.secPerWhole,
    );
  };

  const toggleSolo = () => {
    if (metroSolo) {
      metro().stop();
      setMetroSolo(false);
      return;
    }
    if (playing) halt();
    setMetroSolo(true);
  };

  const toOf = (from: number) => {
    const rangeEnd = loopRef.current.rangeWhole;
    return rangeEnd && from < rangeEnd.to - 1e-9 ? rangeEnd.to : (starts[starts.length - 1] ?? from);
  };

  useEffect(() => () => stop(), [stop]);

  return {
    playing,
    clickOn,
    hearClick,
    setHear,
    evenDynamics,
    setEvenDynamics,
    metroSolo,
    metroBpm,
    setMetroBpm,
    metroBeats,
    setMetroBeats,
    pausedAt,
    setPausedAt,
    loading,
    follow,
    setFollow,
    playerRef,
    metroRef,
    player,
    clearHighlight,
    scrollToPlaying,
    scrollToEls,
    halt,
    stop,
    loopRef,
    play,
    pause,
    setClicks,
    toggleSolo,
  };
}

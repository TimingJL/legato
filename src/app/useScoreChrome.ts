// The caret, the menu on a voice name, and dimming voices that are not being heard.
import { useEffect } from 'react';
import type { TuneObject } from 'abcjs';
import type { VoiceMix } from '../legato/player';
import { drawOverlay } from '../legato/overlay';

export function useScoreChrome(opts: {
  scoreRef: { current: HTMLDivElement | null };
  tune: TuneObject | null;
  activeRange: { from: number; to: number } | null;
  caret: { startChar: number } | null;
  editing: boolean;
  partVoicesRef: { current: number[] | null };
  setVoiceMenu: (menu: { voice: number; left: number; top: number } | null) => void;
  mix: VoiceMix[];
  partVoices: number[] | null;
}) {
  const { scoreRef, tune, activeRange, caret, editing, partVoicesRef, setVoiceMenu, mix, partVoices } = opts;
  // Blue selection band over measures; the clicked start note turns blue
  // (in edit mode the edit selection colors it instead).
  useEffect(() => {
    const root = scoreRef.current;
    if (!root || !tune) return;
    drawOverlay(root, activeRange, null);
    root.querySelectorAll('.legato-caret-note').forEach((el) => el.classList.remove('legato-caret-note'));
    if (!caret || editing) return;
    const el = tune.getElementFromChar(caret.startChar) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
    el?.abselem?.elemset?.forEach((x) => x.classList.add('legato-caret-note'));
  }, [tune, activeRange?.from, activeRange?.to, caret, editing]);

  // Voice names on the score open the voice menu.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest('.abcjs-voice-name');
      const v = el?.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/);
      if (!el || !v) return;
      const listed = partVoicesRef.current;
      const voice = listed ? listed[Number(v[1])] : Number(v[1]);
      if (voice === undefined) return;
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      setVoiceMenu({ voice, left: r.left, top: r.bottom + 6 });
    };
    root.addEventListener('click', onClick, true);
    return () => root.removeEventListener('click', onClick, true);
  }, []);

  // Fade the voices that are not being heard (others while "只聽這部", or muted ones),
  // so the eye follows the ear.
  const silentKey = mix
    .map((m, i) => ((mix.some((x) => x.solo) && !m.solo) || m.muted ? i : -1))
    .filter((i) => i >= 0)
    .join(',');
  useEffect(() => {
    const svg = scoreRef.current?.querySelector('svg');
    if (!svg) return;
    const silent = new Set(silentKey ? silentKey.split(',').map(Number) : []);
    const listed = partVoicesRef.current;
    for (const el of svg.querySelectorAll('[class*="abcjs-v"]')) {
      const v = el.getAttribute('class')?.match(/(?:^|\s)abcjs-v(\d+)/);
      if (!v) continue;
      const voice = listed ? listed[Number(v[1])] : Number(v[1]);
      const dim = voice !== undefined && silent.has(voice);
      // Bar numbers sit inside the top staff's bar lines: fade the line, keep the number readable.
      if (el.classList.contains('abcjs-bar') && el.querySelector('.abcjs-bar-number')) {
        el.classList.remove('legato-dim');
        for (const part of el.children) {
          if (!part.classList.contains('abcjs-bar-number')) part.classList.toggle('legato-dim', dim);
        }
        continue;
      }
      if (el.classList.contains('abcjs-bar-number')) continue;
      el.classList.toggle('legato-dim', dim);
    }
  }, [tune, silentKey, partVoices]);
}

// Keyboard: Space plays or pauses, Esc clears the selection, then the caret.

import { useEffect, useRef } from 'react';
import type { TuneObject } from 'abcjs';
import * as E from '../legato/edit';
import { dialogsOpen } from './uiStore';

export function useScoreKeys(k: {
  routeFile: unknown;
  routePatch: unknown;
  voiceMap: unknown;
  editing: boolean;
  editKey: (e: KeyboardEvent) => boolean;
  undo: () => void;
  redo: () => void;
  pickedLive: readonly unknown[];
  edit: { octave: (dir: 1 | -1) => void; semitone: (dir: 1 | -1) => void };
  caret: { startChar: number } | null;
  sheet: { lineMap: Parameters<typeof E.abcToSrc>[0] };
  env: E.Env;
  tune: TuneObject | null;
  clickRef: { current: (c: { whole: number; measure: number; startChar: number; shift: boolean; dragStep: number }) => void };
  hearClick: boolean;
  preview: (at: E.Sel | null) => void;
  activeRange: unknown;
  cutMeasures: () => void;
  playing: boolean;
  pause: () => void;
  play: (from?: number) => void;
  pausedAt: number | null;
  modulesOpenRef: { current: boolean };
  closePatch: () => void;
  setPicked: (picked: E.Sel[]) => void;
  range: unknown;
  extendNext: boolean;
  clearSelection: () => void;
  setCaret: (caret: null) => void;
}) {
  const keysRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keysRef.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.closest('input, textarea, select, [contenteditable]') || t.closest('[role="dialog"]'))) return;
    if (dialogsOpen() || k.routeFile || k.routePatch || k.voiceMap)
      return;
    // Undo / redo: Command+Z and Control+Z both step back. Shift, or Y, steps forward.
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const undoKey = key === 'z' || key === 'y' || e.code === 'KeyZ' || e.code === 'KeyY';
    if (mod && undoKey) {
      e.preventDefault();
      if (key === 'y' || e.code === 'KeyY' || e.shiftKey) k.redo();
      else k.undo();
      return;
    }
    if (k.editing && k.editKey(e)) {
      e.preventDefault();
      return;
    }
    // Several notes picked (⌘/Ctrl-drag), outside edit mode too: ↑↓ a semitone, with ⌘/Ctrl an octave.
    if (!k.editing && k.pickedLive.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      if (mod) k.edit.octave(dir);
      else k.edit.semitone(dir);
      return;
    }
    // A note clicked while reading: ← → go to the note before or after it in the same part, and sound it.
    if (!k.editing && k.caret && !k.pickedLive.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !mod && !e.altKey && !e.shiftKey) {
      const from = E.abcToSrc(k.sheet.lineMap, k.caret.startChar);
      const next = from && E.step(k.env, from, e.key === 'ArrowRight' ? 1 : -1);
      const abcChar = next && !next.after ? E.srcToAbc(k.sheet.lineMap, next.at) : null;
      const el =
        abcChar == null
          ? null
          : (k.tune?.getElementFromChar(abcChar) as unknown as {
              currentTrackWholeNotes?: number | number[];
              abselem?: { elemset?: SVGElement[] };
            } | null);
      const whole = Array.isArray(el?.currentTrackWholeNotes) ? el.currentTrackWholeNotes[0] : el?.currentTrackWholeNotes;
      const mm = el?.abselem?.elemset?.map((x) => x.getAttribute('class') ?? '').join(' ').match(/abcjs-mm(\d+)/);
      e.preventDefault();
      if (abcChar == null || typeof whole !== 'number' || !mm || !next) return;
      k.clickRef.current({ whole, measure: Number(mm[1]) + 1, startChar: abcChar, shift: false, dragStep: 0 });
      if (!k.hearClick) k.preview(next);
      el?.abselem?.elemset?.[0]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && k.activeRange && !k.editing) {
      e.preventDefault();
      k.cutMeasures();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (k.playing) k.pause();
      else void k.play(k.pausedAt ?? undefined);
    } else if (e.key === 'Escape') {
      if (k.modulesOpenRef.current) {
        k.closePatch();
        return;
      }
      if (k.pickedLive.length) {
        k.setPicked([]);
        return;
      }
      if (k.range || k.extendNext) k.clearSelection();
      else if (k.caret) k.setCaret(null);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keysRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

// The library: every project and score, and which score is open. Saved to
// localStorage on every change, and kept in step with other open tabs.
import { create } from 'zustand';
import { actions, currentScore, ensureCurrent, loadLibrary, saveLibrary, type Library } from '../legato/library';

interface LibraryState {
  lib: Library;
  /** Change the library with one of the `actions` in legato/library. */
  update: (fn: (lib: Library) => Library) => void;
  /** Change the open score's text. */
  setSrc: (next: string | ((src: string) => string)) => void;
}

export const useLibrary = create<LibraryState>()((set) => ({
  lib: loadLibrary(),
  update: (fn) => set((s) => ({ lib: fn(s.lib) })),
  setSrc: (next) =>
    set((s) => ({
      lib: actions.updateCurrentSrc(s.lib, typeof next === 'function' ? next(currentScore(s.lib).src) : next),
    })),
}));

export const { update: updateLibrary, setSrc } = useLibrary.getState();

/** The open score's text. */
export const useSrc = () => useLibrary((s) => currentScore(s.lib).src);
/** The open score's id. */
export const useScoreId = () => useLibrary((s) => s.lib.current.scoreId);
/** Read the open score's text without subscribing (in event handlers and timers). */
export const getSrc = () => currentScore(useLibrary.getState().lib).src;

/**
 * Save every change, and take changes made in other tabs (keeping this tab's
 * open score). Call once at start-up; returns a function that stops it.
 */
export function connectLibraryStorage(): () => void {
  // Don't echo another tab's change back: with different open scores the tabs would ping-pong.
  let fromOtherTab = false;
  const unsubscribe = useLibrary.subscribe((state, prev) => {
    if (state.lib === prev.lib) return;
    if (fromOtherTab) fromOtherTab = false;
    else saveLibrary(state.lib);
  });
  const onStorage = (e: StorageEvent) => {
    if (e.key !== 'legato:library' || !e.newValue) return;
    fromOtherTab = true;
    updateLibrary((mine) => ensureCurrent({ ...loadLibrary(), current: mine.current }));
  };
  window.addEventListener('storage', onStorage);
  return () => {
    unsubscribe();
    window.removeEventListener('storage', onStorage);
  };
}

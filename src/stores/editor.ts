// Working on the open score: the selected note, the playback start point and
// practice range, notes picked with a drag, edit mode, and undo / redo.
// Changes to the text go through `applyEdit`, so every change is undoable.
import { create } from 'zustand';
import { History } from '../app/history';
import type { Edit, Sel } from '../legato/edit';
import { getSrc, setSrc, useLibrary } from './library';

type Next<T> = T | ((prev: T) => T);
const resolve = <T,>(next: Next<T>, prev: T): T => (typeof next === 'function' ? (next as (p: T) => T)(prev) : next);

export interface Caret {
  /** Position in whole notes from the start. */
  whole: number;
  measure: number;
  startChar: number;
}

interface Step {
  src: string;
  sel: Sel | null;
}

interface EditorState {
  /** The selected note (or the cursor after the last note). */
  sel: Sel | null;
  /** A note added with "+" that has no pitch yet. */
  pending: Sel | null;
  /** Notes inside a Shift-drag box, moved up or down together. */
  picked: Sel[];
  /** Where playback starts, set by clicking a note. */
  caret: Caret | null;
  /** Practice range in measure numbers, inclusive. */
  range: { from: number; to: number } | null;
  /** Touch screens have no Shift key: the next tap extends the selection instead. */
  extendNext: boolean;
  editing: boolean;
  /** The length new notes get, in whole notes. */
  inputDur: number;
  canUndo: boolean;
  canRedo: boolean;
  solfege: 'fixed' | 'movable';
}

const history = new History<Step>();

export const useEditor = create<EditorState>()(() => ({
  sel: null,
  pending: null,
  picked: [],
  caret: null,
  range: null,
  extendNext: false,
  editing: false,
  inputDur: 1 / 4,
  canUndo: false,
  canRedo: false,
  solfege: (() => {
    try {
      return localStorage.getItem('legato:solfege') === 'movable' ? 'movable' : 'fixed';
    } catch {
      return 'fixed';
    }
  })(),
}));

const set = useEditor.setState;
const get = useEditor.getState;
const syncHistory = () => set({ canUndo: history.canUndo, canRedo: history.canRedo });

export const setSel = (next: Next<Sel | null>) => set((s) => ({ sel: resolve(next, s.sel) }));
export const setPending = (next: Next<Sel | null>) => set((s) => ({ pending: resolve(next, s.pending) }));
export const setPicked = (next: Next<Sel[]>) => set((s) => ({ picked: resolve(next, s.picked) }));
export const setCaret = (next: Next<Caret | null>) => set((s) => ({ caret: resolve(next, s.caret) }));
export const setRange = (next: Next<EditorState['range']>) => set((s) => ({ range: resolve(next, s.range) }));
export const setExtendNext = (next: Next<boolean>) => set((s) => ({ extendNext: resolve(next, s.extendNext) }));
export const setEditing = (next: Next<boolean>) => set((s) => ({ editing: resolve(next, s.editing) }));
export const setInputDur = (next: Next<number>) => set((s) => ({ inputDur: resolve(next, s.inputDur) }));

/** Remember the score as it is now, before a change made outside `applyEdit`. */
export function recordUndo(): void {
  history.record({ src: getSrc(), sel: get().sel });
  syncHistory();
}

/**
 * Apply an edit to the open score: undoable, and selecting what the edit says.
 * Returns whether the text changed.
 */
export function applyEdit(edit: Edit | null, keepPending = false): boolean {
  if (!keepPending) setPending(null);
  if (!edit) return false;
  if (edit.src === getSrc()) {
    setSel(edit.sel);
    return false;
  }
  recordUndo();
  setSrc(edit.src);
  setSel(edit.sel);
  return true;
}

export function undo(): void {
  const prev = history.undo({ src: getSrc(), sel: get().sel });
  if (!prev) return;
  setSrc(prev.src);
  set({ sel: prev.sel, picked: [] });
  syncHistory();
}

export function redo(): void {
  const next = history.redo({ src: getSrc(), sel: get().sel });
  if (!next) return;
  setSrc(next.src);
  set({ sel: next.sel, picked: [] });
  syncHistory();
}

/** Another score was opened: nothing selected, and its own undo history. */
export function resetForScore(): void {
  history.clear();
  set({ sel: null, pending: null, picked: [], caret: null, range: null, canUndo: false, canRedo: false });
}

/** Reset whenever the open score changes. Call once at start-up; returns a function that stops it. */
export function connectEditorToLibrary(): () => void {
  return useLibrary.subscribe((state, prev) => {
    if (state.lib.current.scoreId !== prev.lib.current.scoreId) resetForScore();
  });
}

/** Clear the practice range (and a pending "extend to the next tap"). */
export function clearRange(): void {
  set({ range: null, extendNext: false });
}

export type Solfege = 'fixed' | 'movable';

/** Digit keys: fixed notes (1 = C … 7 = B) or degrees of the key (簡譜 movable do). Remembered. */
export function setSolfege(solfege: Solfege): void {
  set({ solfege });
  try {
    localStorage.setItem('legato:solfege', solfege);
  } catch {
    /* storage unavailable */
  }
}

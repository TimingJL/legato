// Undo / redo for the score. Each step keeps the whole score text (a few KB)
// and the selection at the time: going back can never land in a broken state,
// and no command needs its own inverse.
import { useMemo, useState } from 'react';

export const MAX_UNDO = 200;

export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private readonly limit: number;

  constructor(limit = MAX_UNDO) {
    this.limit = limit;
  }

  /** Remember `current` before it changes. A new change clears what could be redone. */
  record(current: T): void {
    this.past.push(current);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  /** The state to go back to, given the one showing now; undefined when there is none. */
  undo(current: T): T | undefined {
    const prev = this.past.pop();
    if (prev !== undefined) this.future.push(current);
    return prev;
  }

  redo(current: T): T | undefined {
    const next = this.future.pop();
    if (next !== undefined) this.past.push(current);
    return next;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}

/**
 * A History kept across renders. `actions` is the same object on every render
 * (safe in effect dependencies); every change re-renders, so `canUndo` and
 * `canRedo` stay current for the buttons.
 */
export function useHistory<T>() {
  const [history] = useState(() => new History<T>());
  const [, bump] = useState(0);
  const actions = useMemo(() => {
    const changed = () => bump((n) => n + 1);
    return {
      record(current: T) {
        history.record(current);
        changed();
      },
      undo(current: T) {
        const prev = history.undo(current);
        if (prev !== undefined) changed();
        return prev;
      },
      redo(current: T) {
        const next = history.redo(current);
        if (next !== undefined) changed();
        return next;
      },
      clear() {
        history.clear();
        changed();
      },
    };
  }, [history]);
  return { actions, canUndo: history.canUndo, canRedo: history.canRedo };
}

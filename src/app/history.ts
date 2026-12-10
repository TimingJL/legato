// Undo / redo for the score. Each step keeps the whole score text (a few KB)
// and the selection at the time: going back can never land in a broken state,
// and no command needs its own inverse.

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

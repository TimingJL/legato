// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { actions, loadLibrary, saveLibrary } from '../legato/library';
import { getSrc, setSrc, updateLibrary, useLibrary } from './library';
import { applyEdit, connectEditorToLibrary, recordUndo, redo, setPicked, setRange, setSel, undo, useEditor } from './editor';

let disconnect = () => {};
beforeEach(() => {
  localStorage.removeItem('legato:library');
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  setSrc('A');
  disconnect = connectEditorToLibrary();
});
afterEach(() => disconnect());

describe('editor store', () => {
  it('applies an edit, selects what it says, and undoes and redoes it', () => {
    setSel({ voice: 0, at: 1 });
    expect(applyEdit({ src: 'B', sel: { voice: 0, at: 2 } })).toBe(true);
    expect(getSrc()).toBe('B');
    expect(useEditor.getState()).toMatchObject({ sel: { voice: 0, at: 2 }, canUndo: true, canRedo: false });

    undo();
    expect(getSrc()).toBe('A');
    expect(useEditor.getState()).toMatchObject({ sel: { voice: 0, at: 1 }, canUndo: false, canRedo: true });

    redo();
    expect(getSrc()).toBe('B');
    expect(useEditor.getState().sel).toEqual({ voice: 0, at: 2 });
  });

  it('an edit that changes nothing only moves the selection', () => {
    const before = useEditor.getState().canUndo;
    expect(applyEdit({ src: getSrc(), sel: { voice: 1, at: 0 } })).toBe(false);
    expect(useEditor.getState().sel).toEqual({ voice: 1, at: 0 });
    expect(useEditor.getState().canUndo).toBe(before);
  });

  it('undo clears notes picked with a drag', () => {
    applyEdit({ src: 'C', sel: null });
    setPicked([{ voice: 0, at: 0 }]);
    undo();
    expect(useEditor.getState().picked).toEqual([]);
  });

  it('records a change made outside applyEdit', () => {
    recordUndo();
    setSrc('outside');
    undo();
    expect(getSrc()).not.toBe('outside');
  });

  it('opening another score clears the selection, range and history', () => {
    applyEdit({ src: 'D', sel: { voice: 0, at: 0 } });
    setRange({ from: 1, to: 2 });
    updateLibrary((l) => actions.addScore(l, l.current.projectId, '# Other\n'));
    expect(useEditor.getState()).toMatchObject({ sel: null, range: null, canUndo: false, canRedo: false });
  });
});

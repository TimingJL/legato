// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLibrary, saveLibrary } from '../legato/library';
import { getSrc, setSrc, useLibrary } from '../stores/library';
import { connectScore } from '../stores/score';
import { connectEditorToLibrary, setEditing, setPicked, setSel, undo, useEditor } from '../stores/editor';
import { commands, editKey, editTarget } from './commands';

const SRC = '# T\nkey: C\nmeter: 4/4\n\n## S\nC D E F | G A B c |\n';
const line = () => getSrc().split('\n')[5];
const at = (text: string) => ({ voice: 0, at: SRC.indexOf(text) });
const key = (k: string, init: KeyboardEventInit = {}) => editKey(new KeyboardEvent('keydown', { key: k, ...init }));
const offs: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  offs.push(connectScore(), connectEditorToLibrary());
  setSrc(SRC);
  useEditor.setState({ sel: null, picked: [], inputDur: 1 / 4, solfege: 'fixed' });
  setEditing(true);
});
afterEach(() => offs.splice(0).forEach((off) => off()));

describe('editing commands', () => {
  it('asks for a selection before typing a note', () => {
    commands.degree(5);
    expect(getSrc()).toBe(SRC);
  });

  it('types a digit into the selected note and moves on', () => {
    setSel(at('D E F'));
    key('5'); // fixed do: 5 = G, in the octave closest to the old note
    expect(line()).toBe('C G, E F | G A B c |');
    expect(editTarget().curSel?.at).toBeGreaterThan(SRC.indexOf('D E F'));
  });

  it('moves a note by arrows: semitone, and octave with ⌘', () => {
    setSel(at('D E F'));
    key('ArrowUp');
    expect(line()).toBe('C ^D E F | G A B c |');
    undo();
    key('ArrowUp', { metaKey: true });
    expect(line()).toBe('C d E F | G A B c |');
  });

  it('changes the length with a letter, and turns a note into a rest with Backspace', () => {
    setSel(at('D E F'));
    key('h'); // half note
    expect(line()).toBe('C D2 F | G A B c |');
    undo();
    setSel(at('D E F'));
    key('Backspace');
    expect(line()).toBe('C z E F | G A B c |');
  });

  it('moves picked notes together', () => {
    setPicked([at('C D'), at('E F')]);
    commands.semitone(1);
    expect(line()).toBe('^C D F F | G A B c |'); // E up a semitone is spelled F
    expect(useEditor.getState().picked).toHaveLength(2);
  });

  it('Escape drops the selection', () => {
    setSel(at('D E F'));
    expect(key('Escape')).toBe(true);
    expect(useEditor.getState().sel).toBeNull();
    expect(key('Escape')).toBe(false);
  });
});

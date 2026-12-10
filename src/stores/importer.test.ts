// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLibrary, saveLibrary } from '../legato/library';
import { getSrc, setSrc, useLibrary } from './library';
import { connectEditorToLibrary, undo, useEditor } from './editor';
import {
  addPatchFiles,
  beginModule,
  closePatch,
  keepModule,
  movePatchFile,
  openPatch,
  removePatchFile,
  setPatchMode,
  useImporter,
} from './importer';

const SCORE = '# T\nkey: C\nmeter: 4/4\n\n## S\nC D E F | G A B c | c B A G |\n';
const PAGE = '# Page\nkey: C\nmeter: 4/4\n\n## S\nE E E E |\n';
const offs: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  offs.push(connectEditorToLibrary());
  setSrc(SCORE);
  useImporter.setState({ modules: [], files: [], railOpen: false, from: '', to: '', before: '' });
});
afterEach(() => offs.splice(0).forEach((off) => off()));

const file = (name: string) => new File(['x'], name);

describe('importer store', () => {
  it('opens the patch panel with the practice range filled in', () => {
    openPatch({ from: 2, to: 3 });
    expect(useImporter.getState()).toMatchObject({ railOpen: true, from: '2', to: '3', before: '2' });
    closePatch();
    expect(useImporter.getState().railOpen).toBe(false);
  });

  it('keeps the patch files in page order', () => {
    addPatchFiles([file('1.pdf'), file('2.pdf'), file('3.pdf')]);
    movePatchFile(2, -1);
    removePatchFile(0);
    expect(useImporter.getState().files.map((f) => f.name)).toEqual(['3.pdf', '2.pdf']);
  });

  it('remembers an imported score as a module once', () => {
    keepModule(PAGE);
    keepModule(PAGE);
    expect(useImporter.getState().modules).toHaveLength(1);
  });

  it('replaces measures with a module, as one undoable change', () => {
    keepModule(PAGE);
    setPatchMode('replace');
    openPatch({ from: 2, to: 2 });
    beginModule(useImporter.getState().modules[0], 3);
    expect(getSrc()).toContain('C D E F | E E E E | c B A G |');
    expect(useImporter.getState().railOpen).toBe(false);
    expect(useEditor.getState().canUndo).toBe(true);
    undo();
    expect(getSrc()).toBe(SCORE);
  });

  it('says what is missing instead of patching', () => {
    keepModule(PAGE);
    setPatchMode('replace');
    openPatch(null);
    beginModule(useImporter.getState().modules[0], 3);
    expect(getSrc()).toBe(SCORE);
    expect(useImporter.getState().railOpen).toBe(true);
  });
});

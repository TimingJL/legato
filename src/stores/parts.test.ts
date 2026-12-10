// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { actions, loadLibrary, saveLibrary } from '../legato/library';
import { setSrc, updateLibrary, useLibrary } from './library';
import { connectScore, useScore } from './score';
import { choosePart, chooseVoices, connectPartsToLibrary, deletePart, partVoicesOf, savePart, togglePartVoice, useParts } from './parts';

const SATB = '# T\n## S\nC |\n## A\nC |\n## T {clef: bass}\nC, |\n## B {clef: bass}\nC, |\n';
const current = () => partVoicesOf(useParts.getState(), useLibrary.getState().lib.current.scoreId, useScore.getState().parsed.score.voices);
const offs: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  useParts.setState({ saved: {}, partId: null, customVoices: null });
  offs.push(connectScore(), connectPartsToLibrary());
  setSrc(SATB);
});
afterEach(() => offs.splice(0).forEach((off) => off()));

describe('parts store', () => {
  it('shows every voice by default, and none when none are picked', () => {
    expect(current()).toBeNull();
    chooseVoices([]);
    expect(current()).toEqual([]);
  });

  it('toggles voices, and picking all of them shows the full score again', () => {
    togglePartVoice(0); // hide S
    expect(current()).toEqual([1, 2, 3]);
    togglePartVoice(0); // S back
    expect(current()).toBeNull();
  });

  it('saves a part score, matches it when the same voices are picked, and deletes it', () => {
    chooseVoices(['B']);
    savePart('只看 Bass', [3]);
    const id = useParts.getState().partId!;
    expect(current()).toEqual([3]);
    choosePart(null);
    chooseVoices(['B']);
    expect(useParts.getState().partId).toBe(id);
    deletePart(id);
    expect(useParts.getState().partId).toBeNull();
    expect(current()).toBeNull();
  });

  it('remembers what was showing for each score', () => {
    chooseVoices(['S', 'A']);
    const first = useLibrary.getState().lib.current;
    updateLibrary((l) => actions.addScore(l, l.current.projectId, SATB));
    expect(current()).toBeNull();
    updateLibrary((l) => actions.open(l, first.projectId, first.scoreId));
    expect(current()).toEqual([0, 1]);
  });
});

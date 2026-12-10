// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { actions, currentScore, loadLibrary, saveLibrary } from '../legato/library';
import { connectLibraryStorage, getSrc, setSrc, updateLibrary, useLibrary } from './library';

let disconnect = () => {};
beforeEach(() => {
  localStorage.removeItem('legato:library');
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  disconnect = connectLibraryStorage();
});
afterEach(() => disconnect());

describe('library store', () => {
  it('changes the open score, and saves it', () => {
    setSrc('# New\n## S\nC D E F |\n');
    expect(getSrc()).toBe('# New\n## S\nC D E F |\n');
    expect(currentScore(loadLibrary()).src).toBe('# New\n## S\nC D E F |\n');
  });

  it('takes a function of the current text', () => {
    setSrc('# A\n');
    setSrc((src) => src + '## S\n');
    expect(getSrc()).toBe('# A\n## S\n');
  });

  it('adds a score with a library action', () => {
    const before = useLibrary.getState().lib.projects[0].scores.length;
    updateLibrary((l) => actions.addScore(l, l.current.projectId, '# Added\n'));
    expect(useLibrary.getState().lib.projects[0].scores.length).toBe(before + 1);
  });

  it("takes another tab's changes but keeps this tab's open score", () => {
    const mine = useLibrary.getState().lib.current;
    // Another tab adds a score and saves.
    const theirs = actions.addScore(loadLibrary(), mine.projectId, '# From the other tab\n');
    localStorage.setItem('legato:library', JSON.stringify(theirs));
    window.dispatchEvent(new StorageEvent('storage', { key: 'legato:library', newValue: JSON.stringify(theirs) }));
    const lib = useLibrary.getState().lib;
    expect(lib.current).toEqual(mine);
    expect(lib.projects[0].scores.some((d) => d.src === '# From the other tab\n')).toBe(true);
  });
});

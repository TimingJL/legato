// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLibrary, saveLibrary } from '../legato/library';
import { setSrc, useLibrary } from './library';
import { connectScore, transposeBy, useScore } from './score';
import { setConcert } from './view';

const SRC = '# T\nkey: C\nmeter: 4/4\n\n## Trumpet {in: Bb}\nC D E F |\n';
let disconnect = () => {};
beforeEach(() => {
  const lib = loadLibrary();
  saveLibrary(lib);
  useLibrary.setState({ lib });
  setConcert(false);
  disconnect = connectScore();
  setSrc(SRC);
});
afterEach(() => disconnect());

describe('score store', () => {
  it('parses the open score when its text changes', () => {
    expect(useScore.getState().parsed.score.voices.map((v) => v.name)).toEqual(['Trumpet']);
    setSrc(SRC.replace('Trumpet', 'Horn'));
    expect(useScore.getState().parsed.score.voices[0].name).toBe('Horn');
  });

  it('parses again for concert pitch', () => {
    const written = useScore.getState().parsed.abc;
    setConcert(true);
    expect(useScore.getState().parsed.abc).not.toBe(written);
  });

  it('transposes within an octave either way', () => {
    transposeBy(2);
    expect(useScore.getState().parsed.score.transpose).toBe(2);
    transposeBy(20);
    expect(useScore.getState().parsed.score.transpose).toBe(12);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { setClickOn, setMetroBeats, setMetroBpm, setPlace, usePlayback } from './playback';

beforeEach(() => usePlayback.setState({ place: null }));

describe('playback store', () => {
  it('keeps the metronome tempo and beats in range, and remembers them', () => {
    setMetroBpm(500);
    expect(usePlayback.getState().metroBpm).toBe(300);
    setMetroBpm(12.4);
    expect(usePlayback.getState().metroBpm).toBe(30);
    setMetroBeats(0);
    expect(usePlayback.getState().metroBeats).toBe(1);
    setMetroBeats(7);
    expect(localStorage.getItem('legato:metroBeats')).toBe('7');
  });

  it('remembers the click switch', () => {
    setClickOn(true);
    expect(localStorage.getItem('legato:metronome')).toBe('1');
    setClickOn(false);
    expect(usePlayback.getState().clickOn).toBe(false);
  });

  it('stores the place only when the measure or beat changes', () => {
    setPlace({ measure: 1, beat: 1 });
    const first = usePlayback.getState().place;
    setPlace({ measure: 1, beat: 1 });
    expect(usePlayback.getState().place).toBe(first);
    setPlace({ measure: 1, beat: 2 });
    expect(usePlayback.getState().place).toEqual({ measure: 1, beat: 2 });
  });
});

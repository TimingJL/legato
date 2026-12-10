import { describe, expect, it } from 'vitest';
import { beamVoice } from './beam';
import { fraction, lenMul, lenStr, tokenize } from './tokens';
import { parseKey, transposeTo } from './keys';

describe('beams follow the beat', () => {
  it('joins eighth notes within a quarter-note beat in 4/4', () => {
    expect(beamVoice(['C/2 D/2 E/2 F/2 G A |'], '4/4', '1/4')).toEqual(['C/2D/2 E/2F/2 G A |']);
  });

  it('keeps three eighths together in a dotted-quarter beat in 6/8', () => {
    expect(beamVoice(['C/2D/2E/2 F/2G/2A/2 |'], '6/8', '1/8')).toEqual(['C/2D/2E/2F/2G/2A/2 |']);
  });
});

describe('tokens and lengths', () => {
  it('splits a line into notes, chords, rests and bars', () => {
    const toks = tokenize('^C/2 [CEG]2 z | _B,3/2').filter((t) => t.kind !== 'space');
    expect(toks.map((t) => t.kind)).toEqual(['note', 'chord', 'rest', 'bar', 'note']);
    expect(toks[0]).toMatchObject({ acc: '^', letter: 'C', len: '/2' });
    expect(toks[4]).toMatchObject({ acc: '_', letter: 'B', oct: ',', len: '3/2' });
  });

  it('reads and writes ABC length multipliers', () => {
    expect(lenMul('3/2')).toBe(1.5);
    expect(lenMul('/2')).toBe(0.5);
    expect(lenMul('2')).toBe(2);
    expect(lenStr(1)).toBe('');
    expect(lenStr(2)).toBe('2');
    expect(lenStr(0.5)).toBe('/');
    expect(lenStr(1.5)).toBe('3/2');
    expect(fraction('3/4')).toBe(0.75);
  });
});

describe('keys', () => {
  it('parses major and minor keys', () => {
    expect(parseKey('Bb')).toEqual({ pc: 10, minor: false });
    expect(parseKey('F#m')).toEqual({ pc: 6, minor: true });
    expect(parseKey('nonsense')).toBeNull();
  });

  it('transposes by the shortest way', () => {
    expect(transposeTo(0, 7)).toBe(-5); // C → G: down a fourth
    expect(transposeTo(0, 5)).toBe(5); // C → F: up a fourth
  });
});

import { describe, expect, it } from 'vitest';
import { parseLegato } from './format';
import * as E from './edit';

const SRC = `# T
key: C
meter: 4/4

## S
C D E F | G A B c |
> do re mi fa sol la ti do

## B {clef: bass}
C, D, E, F, | G, A, B, C |
`;

const env = (src = SRC): E.Env => {
  const parsed = parseLegato(src);
  return { src, parsed, ctx: E.contextOf(parsed) };
};
/** The soprano note line after an edit. */
const sopranoLine = (src: string | undefined) => src?.split('\n')[5];
/** Selection on the soprano D (second note). */
const onD: E.Sel = { voice: 0, at: SRC.indexOf('D E F') };

describe('reading a note', () => {
  it('knows its duration in whole notes and its MIDI pitch', () => {
    expect(E.durationOf(env(), onD)).toBe(0.25);
    expect(E.pitchOf(env(), onD)).toBe(62); // D4
  });

  it('maps an ABC character back to the source and forward again', () => {
    const { parsed } = env();
    const abcAt = E.srcToAbc(parsed.lineMap, onD.at);
    expect(abcAt).not.toBeNull();
    expect(parsed.abc[abcAt!]).toBe('D');
    expect(E.abcToSrc(parsed.lineMap, abcAt!)).toEqual(onD);
  });
});

describe('editing commands change only the note they touch', () => {
  it('raises a note a semitone', () => {
    expect(sopranoLine(E.shiftSemitones(env(), [onD], 1)?.src)).toBe('C ^D E F | G A B c |');
  });

  it('raises a note an octave', () => {
    expect(sopranoLine(E.shiftOctaves(env(), [onD], 1)?.src)).toBe('C d E F | G A B c |');
  });

  it('adds and removes a tie', () => {
    const tied = E.toggleTie(env(), onD)!;
    expect(sopranoLine(tied.src)).toBe('C D- E F | G A B c |');
    const untied = E.toggleTie(env(tied.src), onD)!;
    expect(sopranoLine(untied.src)).toBe('C D E F | G A B c |');
  });

  it('turns a note into a rest on backspace, so the measure keeps its beats', () => {
    const edit = E.backspace(env(), onD)!;
    expect(sopranoLine(edit.src)).toBe('C z E F | G A B c |');
    // The cursor moves back to the previous note.
    expect(edit.sel).toEqual({ voice: 0, at: SRC.indexOf('C D E F') });
  });

  it('deletes a note', () => {
    expect(sopranoLine(E.deleteNote(env(), onD)?.src)).toBe('C E F | G A B c |');
  });

  it('lengthens a note by borrowing from the next one', () => {
    // A half note (0.5 of a whole) where a quarter was: the E is taken over.
    expect(sopranoLine(E.setDuration(env(), onD, 0.5)?.src)).toBe('C D2 F | G A B c |');
  });

  it('leaves the other voices untouched', () => {
    const edited = E.shiftSemitones(env(), [onD], 1)!.src;
    expect(edited.split('\n').slice(9)).toEqual(SRC.split('\n').slice(9));
  });
});

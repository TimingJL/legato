// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { abcToLegato, isAbc } from './abc';
import { extractLegato, unescapeMarkdown } from './prompt';
import { toMidi, toMusicXml, toStandardAbc } from './export';
import { musicXmlToLegato } from './musicxml';
import { deleteMeasures } from './splice';
import { parseLegato } from './format';

const SRC = `# T
key: C
meter: 4/4

## S
C D E F | G A B c |
> do re mi fa sol la ti do

## B {clef: bass}
C, D, E, F, | G, A, B, C |
`;

describe('importing', () => {
  it('recognises ABC and converts it to Legato', () => {
    const abc = 'X:1\nT:Song\nM:3/4\nL:1/4\nK:G\nG A B|c2 B|';
    expect(isAbc(abc)).toBe(true);
    expect(isAbc('# A Legato score')).toBe(false);
    // The part name depends on the interface language, so only the rest is checked.
    expect(abcToLegato(abc)).toMatch(/^# Song\nkey: G\nmeter: 3\/4\n\n## .+ \{instrument: piano\}\nG A B\|c2 B\|\n$/);
  });

  it('takes the score out of a chat reply', () => {
    expect(extractLegato('Here you go:\n```\n# T\n## S\nC D|\n```\nEnjoy!')).toBe('# T\n## S\nC D|\n');
    expect(unescapeMarkdown('\\# a \\[x\\]')).toBe('# a [x]');
  });
});

describe('exporting', () => {
  it('writes standard ABC with both voices', () => {
    const abc = toStandardAbc(SRC);
    expect(abc).toContain('V:v1 clef=treble name="S"');
    expect(abc).toContain('V:v2 clef=bass name="B"');
    expect(abc).toContain('C D E F | G A B c |');
  });

  it('writes a Standard MIDI File', () => {
    const midi = toMidi(SRC);
    expect(String.fromCharCode(...midi.slice(0, 4))).toBe('MThd');
  });

  it('keeps the notes through a MusicXML round trip', () => {
    const back = musicXmlToLegato(toMusicXml(SRC));
    expect(parseLegato(back).score.voices.map((v) => v.name)).toEqual(['S', 'B']);
    expect(back).toContain('## S {instrument: choir}\nC D E F | G A B c |]\n> do re mi fa sol la ti do');
    expect(back).toContain('## B {clef: bass, instrument: choir}\nC, D, E, F, | G, A, B, C |]');
  });
});

describe('deleting measures', () => {
  it('removes the same measures from every voice', () => {
    const three = SRC.replace('G A B c |', 'G A B c | c d e f |').replace('G, A, B, C |', 'G, A, B, C | C D E F |');
    const result = deleteMeasures(three, 2, 2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.src).toContain('C D E F | c d e f |');
    expect(result.src).toContain('C, D, E, F, | C D E F |');
  });
});

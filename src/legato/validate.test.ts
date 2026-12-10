import { describe, expect, it } from 'vitest';
import { checkScore } from './validate';

const score = (soprano: string, bass: string) =>
  `# T\nkey: C\nmeter: 4/4\n\n## S\n${soprano}\n\n## B {clef: bass}\n${bass}\n`;
const BASS = 'C, D, E, F, | G, A, B, C | C D E F |';

describe('checkScore', () => {
  it('finds nothing wrong in a correct score', () => {
    expect(checkScore(score('C D E F | G A B c | c d e f |', BASS))).toEqual([]);
  });

  it('reports a measure that is too short', () => {
    expect(checkScore(score('C D E F | G A B | c d e f |', BASS))).toEqual([
      { voice: 'S', measure: 2, message: '第 2 小節是 3 拍，拍號 4/4 應該是 4 拍' },
    ]);
  });

  it('reports a measure that is too long', () => {
    expect(checkScore(score('C D E F | G A B c d | c d e f |', BASS))).toEqual([
      { voice: 'S', measure: 2, message: '第 2 小節是 5 拍，拍號 4/4 應該是 4 拍' },
    ]);
  });

  it('allows a short first measure (a pickup)', () => {
    expect(checkScore(score('E F | G A B c | c d e f |', BASS))).toEqual([]);
  });

  it('reports voices with different numbers of measures', () => {
    const issues = checkScore(score('C D E F | G A B c |', BASS));
    expect(issues.map((i) => i.message)).toContain('各聲部的小節數不一致：S 2、B 3');
  });
});

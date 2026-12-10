import { describe, expect, it } from 'vitest';
import { dropHeaderNote, dropHeaderNotes, headerNotes, isBeatNote } from './headerNotes';
import { patchJob } from './patch';
import { stepZoom } from './preferences';

const SRC = '// 第 3 小節是 5 拍，拍號 4/4 應該是 4 拍\n// Alto：可能讀錯八度\n\n# T\n## S\nC D E F |\n';

describe('reminders at the top of a score', () => {
  it('reads them', () => {
    expect(headerNotes(SRC)).toEqual(['第 3 小節是 5 拍，拍號 4/4 應該是 4 拍', 'Alto：可能讀錯八度']);
    expect(isBeatNote(headerNotes(SRC)[0])).toBe(true);
    expect(isBeatNote(headerNotes(SRC)[1])).toBe(false);
  });

  it('removes one, or all of them', () => {
    expect(headerNotes(dropHeaderNote(SRC, (t) => !isBeatNote(t)))).toEqual(['Alto：可能讀錯八度']);
    expect(dropHeaderNotes(SRC)).toBe('# T\n## S\nC D E F |\n');
  });
});

describe('patch form', () => {
  it('accepts a valid range to replace', () => {
    expect(patchJob('replace', '2', '3', 'start', '', 10)).toEqual({ ok: true, job: { mode: 'replace', from: 2, to: 3 } });
  });

  it('rejects ranges outside the score or backwards', () => {
    expect(patchJob('replace', '2', '12', 'start', '', 10).ok).toBe(false);
    expect(patchJob('replace', '5', '3', 'start', '', 10).ok).toBe(false);
    expect(patchJob('replace', '', '3', 'start', '', 10).ok).toBe(false);
  });

  it('inserts at the start, the end, or before a measure', () => {
    expect(patchJob('insert', '', '', 'start', '', 10)).toEqual({ ok: true, job: { mode: 'insert', at: 1, where: 'start' } });
    expect(patchJob('insert', '', '', 'end', '', 10)).toEqual({ ok: true, job: { mode: 'insert', at: 11, where: 'end' } });
    expect(patchJob('insert', '', '', 'before', '4', 10)).toEqual({ ok: true, job: { mode: 'insert', at: 4, where: 'before' } });
    expect(patchJob('insert', '', '', 'before', '12', 10).ok).toBe(false);
  });
});

describe('zoom steps', () => {
  it('moves one step and stops at the ends', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });
});

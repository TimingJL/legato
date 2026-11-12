// Clean-up for abcjs's own line wrapping (`wrap` / `lineBreaks`). Re-flowing the
// lines, abcjs puts a key signature (and meter) wherever a line of the text used
// to start, and it can pick the wrong one (e.g. a later key change). Only fields
// written in the text are real: drop the made-up ones and give each new line the
// key that is actually in force there.

interface El {
  el_type: string;
  startChar: number;
  root?: string;
  acc?: string;
  mode?: string;
  accidentals?: { acc: string }[];
}
interface Staff {
  key?: object;
  voices: El[][];
}
interface Line {
  staff?: Staff[];
}

const keyOf = (el: El) => ({
  root: el.root,
  acc: el.acc,
  mode: el.mode,
  accidentals: (el.accidentals ?? []).filter((a) => a.acc !== 'natural'),
});

export function fixWrappedFields(tune: { lines: unknown[] }, abc: string): void {
  // Is there an inline field like `[K:` written on this text line before `at`?
  const writtenBefore = (at: number, field: string) => {
    const start = abc.lastIndexOf('\n', at - 1) + 1;
    return abc.slice(start, at).includes(`[${field}:`);
  };
  const inForce: (object | undefined)[] = [];
  (tune.lines as Line[]).forEach((line, li) => {
    line.staff?.forEach((st, s) => {
      if (li > 0 && inForce[s]) st.key = inForce[s];
      else inForce[s] = st.key;
      for (const voice of st.voices) {
        for (let i = voice.length - 1; i >= 0; i--) {
          const el = voice[i];
          if (el.startChar !== -1 || (el.el_type !== 'key' && el.el_type !== 'meter')) continue;
          const next = voice.slice(i + 1).find((x) => x.startChar >= 0);
          if (!next || !writtenBefore(next.startChar, el.el_type === 'key' ? 'K' : 'M')) voice.splice(i, 1);
        }
      }
      for (const el of st.voices[0] ?? []) if (el.el_type === 'key') inForce[s] = keyOf(el);
    });
  });
  // A break on the final bar still opens the next system. That system has the
  // clefs and the next bar number, and no notes. Drop it.
  dropClefOnlyTail(tune.lines as Line[]);
}

const MUSIC = new Set(['note', 'rest', 'multimeasurerest']);

function musical(line: Line | undefined): boolean {
  return !!line?.staff?.some((st) => st.voices?.some((voice) => voice.some((el) => MUSIC.has(el.el_type))));
}

function dropClefOnlyTail(lines: Line[]): void {
  while (lines.length > 1) {
    const last = lines[lines.length - 1];
    if (!last?.staff || musical(last) || !lines.slice(0, -1).some(musical)) return;
    lines.pop();
  }
}

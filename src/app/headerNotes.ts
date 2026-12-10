// The `//` reminder lines an import leaves at the top of a score.

/** Plain-language notes at the top of a score (`// …`), before the title. */
export function headerNotes(src: string): string[] {
  const notes: string[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line) {
      if (notes.length) break;
      continue;
    }
    if (!line.startsWith('//')) break;
    const text = line.replace(/^\/\/\s*/, '').trim();
    if (text) notes.push(text);
  }
  return notes;
}

/** The text without one of the leading `//` reminder lines (matched by its text). */
export function dropHeaderNote(src: string, keep: (text: string) => boolean): string {
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const out = lines.slice(0, i);
  for (; i < lines.length && lines[i].trim().startsWith('//'); i++) {
    if (keep(lines[i].trim().replace(/^\/\/\s*/, '').trim())) out.push(lines[i]);
  }
  return [...out, ...lines.slice(i)].join('\n');
}

/** A reminder that a measure has the wrong number of beats (it can be fixed in place). */
export const isBeatNote = (text: string) => /第\s*\d+\s*小節是\s*[\d.]+\s*拍|has [\d.]+ beats/.test(text);

/** The text without the leading `//` lines that `headerNotes` reads. */
export function dropHeaderNotes(src: string): string {
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const start = i;
  while (i < lines.length && lines[i].trim().startsWith('//')) i++;
  if (i === start) return src;
  while (i < lines.length && !lines[i].trim()) i++;
  return [...lines.slice(0, start), ...lines.slice(i)].join('\n');
}

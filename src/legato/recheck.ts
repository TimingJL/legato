// "Check again": apply today's import rules to a score already in the library,
// without the original file. What can be fixed from the score alone is fixed
// (a triplet broken by a stray third-of-a-beat rest, measures with the wrong
// number of beats, a dynamic written twice, hairpins whose start and end don't
// pair up); the rest is listed again as reminders.
import * as E from './edit';
import { parseLegato } from './format';
import { checkScore } from './validate';
import { withIssueNotes } from './importer';
import { t as tr } from '../i18n';
import { withoutTrills } from './musicxml';

const DYNAMIC = /^!(?:p{1,4}|f{1,4}|mp|mf|sfz?|sffz|fp|sfp|rfz?|fz)!$/;
const HAIRPIN = /^!(crescendo|diminuendo|<|>)([()])!$/;
const hairpinKind = (name: string) => (name === '<' || name === 'crescendo' ? 'crescendo' : 'diminuendo');

export interface RecheckReport {
  src: string;
  measures: number;
  triplets: number;
  dynamics: number;
  hairpins: number;
  /** Trills taken out of sung parts. */
  trills: number;
  /** Reminders left, to check against the original. */
  left: number;
}

/** Is this line of a voice notes (not lyrics, a comment, or a header)? */
const isMusicLine = (line: string) => {
  const t = line.trim();
  return !!t && !t.startsWith('>') && !t.startsWith('//') && !t.startsWith('#') && !/^[a-z]+:/i.test(t);
};

/**
 * Within each voice: drop a dynamic repeated in the same measure, and make
 * hairpin starts and ends pair up (a repeated start or an orphan end goes; an
 * end of the wrong kind is corrected; a new start closes the open one first).
 */
export function tidyMarks(src: string): { src: string; dynamics: number; hairpins: number } {
  let dynamics = 0;
  let hairpins = 0;
  const parts = src.split(/^(?=## )/m);
  const out = parts.map((part) => {
    if (!part.startsWith('## ')) return part;
    let open: 'crescendo' | 'diminuendo' | null = null;
    let lastDyn = '';
    return part
      .split('\n')
      .map((line, i) => {
        if (i === 0 || !isMusicLine(line)) return line;
        return line.replace(/![^!\s]*!|\|/g, (tok) => {
          if (tok === '|') {
            lastDyn = '';
            return tok;
          }
          if (DYNAMIC.test(tok)) {
            if (tok === lastDyn) {
              dynamics++;
              return '';
            }
            lastDyn = tok;
            return tok;
          }
          const h = tok.match(HAIRPIN);
          if (!h) return tok;
          const kind = hairpinKind(h[1]);
          if (h[2] === '(') {
            if (open === kind) {
              hairpins++;
              return '';
            }
            const close = open ? `!${open})!` : '';
            if (open) hairpins++;
            open = kind;
            return close + tok;
          }
          if (!open) {
            hairpins++;
            return '';
          }
          const fixed = `!${open})!`;
          if (fixed !== tok) hairpins++;
          open = null;
          return fixed;
        });
      })
      .join('\n');
  });
  return { src: out.join(''), dynamics, hairpins };
}

/**
 * The reminders at the top, removed: every `//` line (and blank line) before
 * the first line of the score itself. They are written again from a fresh check.
 */
function withoutReminders(src: string): string {
  const lines = src.split('\n');
  let i = 0;
  while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith('//'))) i++;
  return lines.slice(i).join('\n');
}

const isBeatIssue = (message: string) => /第\s*\d+\s*小節是\s*[\d.]+\s*拍|has [\d.]+ beats/.test(message);

/** Take the trills out of the sung parts (those with lyrics under the notes). */
export function dropSungTrills(src: string): { src: string; trills: number } {
  let trills = 0;
  const parts = src.split(/^(?=## )/m).map((part) => {
    if (!part.startsWith('## ')) return part;
    const lines = part.split('\n');
    const sung = lines.some((l) => l.trim().startsWith('>'));
    if (!sung) return part;
    return lines
      .map((line, i) => {
        if (i === 0 || !isMusicLine(line)) return line;
        const r = withoutTrills(line);
        trills += r.removed;
        return r.text;
      })
      .join('\n');
  });
  return { src: parts.join(''), trills };
}

export function recheck(src: string): RecheckReport {
  const tidy = tidyMarks(withoutReminders(src));
  const sungTrills = dropSungTrills(tidy.src);
  let text = sungTrills.src;

  // Triplets a scan broke (a stray rest of about a third of a beat), before
  // fitting measures: put back, a triplet sounds as written.
  let triplets = 0;
  const voiceCount = parseLegato(text).score.voices.length;
  for (let v = 0; v < voiceCount; v++) {
    const parsed0 = parseLegato(text);
    const odd = new Set(
      E.voiceTokens(parsed0, v, E.contextOf(parsed0))
        .filter((t) => t.kind === 'rest' && [1 / 3, 2 / 3].some((x) => Math.abs(t.dur * 4 - x) < 0.07))
        .map((t) => t.measure + 1),
    );
    for (const m of odd) {
      const parsed = parseLegato(text);
      const edit = E.restoreTriplet({ src: text, parsed, ctx: E.contextOf(parsed) }, v, m);
      if (edit) {
        text = edit.src;
        triplets++;
      }
    }
  }

  // Measures with the wrong number of beats, one at a time (each fix moves the text).
  let measures = 0;
  const tried = new Set<string>();
  for (;;) {
    const parsed = parseLegato(text);
    const names = parsed.score.voices.map((v) => v.name);
    const issue = checkScore(text).find(
      (i) => i.voice && i.measure && isBeatIssue(i.message) && !tried.has(`${i.voice}|${i.measure}`),
    );
    if (!issue) break;
    tried.add(`${issue.voice}|${issue.measure}`);
    const voice = names.indexOf(issue.voice!);
    if (voice < 0) continue;
    const edit = E.fitMeasureLength({ src: text, parsed, ctx: E.contextOf(parsed) }, voice, issue.measure!);
    if (edit) {
      text = edit.src;
      measures++;
    }
  }

  const issues = checkScore(text);
  return {
    src: withIssueNotes(text, issues, tr("重新檢查：下列地方需要對照原譜確認")),
    measures,
    triplets,
    dynamics: tidy.dynamics,
    hairpins: tidy.hairpins,
    trills: sungTrills.trills,
    left: issues.length,
  };
}

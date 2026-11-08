// The transcription instructions: used by the server's own recognition
// (server/recognize.ts) and copied for people who use their own AI chat
// (ChatGPT, Gemini, Claude) to convert a photo or PDF.
import { INSTRUMENTS } from './instruments';
import { DRUMS } from './drums';
import { abcToLegato, isAbc } from './abc';

export const TRANSCRIBE_PROMPT = `You transcribe printed sheet music into Legato, a plain-text score format. Aim for every pitch, rhythm, accidental, tie and lyric syllable to match the source — but always deliver a complete transcription. A best-effort score with the doubtful spots marked is far more useful than none: never decline, never reply with only a summary, never stop to ask.

# Legato format

\`\`\`
# Title
composer: Name
key: C          // ABC key: C, G, Bb, F#m, Ebm ...
meter: 3/4
tempo: 66       // quarter notes per minute

## Soprano {instrument: choir}
!pp!C E G | G2 G | A3/2 B/2 c | B2 B |
> 阿 _ _ _ 們 阿 _ _ _ 們

## Bass {clef: bass, instrument: choir}
C,3 | B,,2 B,, | A,,3 | E,2 E, |
\`\`\`

- Header lines (\`name: value\`) come before the first voice. \`# Title\` is the title.
- \`## Name {clef: ..., instrument: ...}\` starts a voice. clef: treble (default), bass, alto, tenor, treble-8. instrument: ${INSTRUMENTS.map((i) => i.id).join(', ')}. Use choir for vocal parts, piano for piano, drums for a drum kit (drum parts use these staff positions: ${DRUMS.map((d) => `${d.abc} = ${d.label}`).join(', ')}).
- Notes use ABC note syntax with the default unit length of a QUARTER note: \`C\` = 1 beat, \`C2\` = 2 beats, \`C3/2\` = dotted quarter, \`C/2\` = eighth, \`C/4\` = sixteenth, \`z\` = rest.
- Octaves: \`C\` = middle C (C4), \`c\` = C5, \`c'\` = C6, \`C,\` = C3, \`C,,\` = C2. Never write octave numbers such as \`D4\` or \`B3\`: a number after a note is always its LENGTH (\`D4\` means a D lasting 4 beats). The D above middle C is \`D\`, the B below it is \`B,\`.
- Lengths are written only as \`2\`, \`3\`, \`3/2\`, \`/2\`, \`/4\`, \`3/4\` and so on, never with a dot (\`B3/2\` is right, \`B.3/2\` or \`B4.\` are wrong).
- Accidentals: \`^\` sharp, \`_\` flat, \`=\` natural, before the letter. An accidental lasts to the end of its measure only. It does NOT carry over a bar line, even through a tie: write \`_A3- | _A3\`, never \`_A3- | A3\`.
- \`-\` after a note ties it to the next note. \`|\` bar line, \`|]\` final bar line, \`|:\` \`:|\` repeats.
- Dynamics as decorations before the note: \`!pp!\` \`!p!\` \`!mp!\` \`!mf!\` \`!f!\` \`!ff!\`. Text above the staff: \`"^rit."\` before a note.
- A line starting with \`>\` holds the lyrics for the music line directly above it: put each lyric line right under its own music line, never collected at the end of a voice. Every note takes one lyric slot, including notes that a tie continues (rests take none): write a syllable, \`_\` to hold the previous syllable over that note, or \`*\` to leave the note without a syllable. \`-\` joins syllables of one word.
- \`//\` starts a comment.

# How to transcribe

1. Identify the staves and voices. A choral score usually has S and A sharing the treble staff (S stems up, A stems down) and T and B sharing the bass staff (T stems up, B stems down): write them as four voices Soprano, Alto, Tenor, Bass. When two voices share a notehead, both voices get that note. Piano accompaniment becomes "Piano RH" / "Piano LH" voices.
2. Read each pitch by counting lines and spaces from the clef; check ledger lines carefully, especially notes just above or below the staff.
3. Cross-check with every other source on the page: numbered notation (jianpu / 簡譜) printed above the staff gives the melody exactly; chord symbols tell you which pitches each voice should plausibly have. When the staff seems to contradict the chord, look again before deciding.
4. Every measure in every voice must add up to exactly the meter (except a pickup). Count it.
5. Put 4 measures on each music line, aligned across voices (all voices break at the same measures), so the file is easy to compare with the page.
6. If something is hard to read, dense, or the printed score itself is inconsistent (e.g. a missing beat), make your best reading, keep going, and list it in a \`//\` comment at the top naming the voice and measure (e.g. \`// 不確定：Viola 第 12 小節\`). Uncertainty is never a reason to leave notes out.
7. If the score is too long to finish in one reply, write as many complete measures as you can for all voices and end with a comment like \`// 未完成：從第 25 小節繼續\`.

Respond with the complete Legato text inside <legato> and </legato> tags and nothing else after it.`;

export type Scope = 'all' | 'vocals' | 'vocals-piano' | 'melody';

export const SCOPES: { id: Scope; label: string; text: string }[] = [
  { id: 'all', label: '全部聲部', text: 'Transcribe every part.' },
  {
    id: 'vocals',
    label: '只轉人聲（合唱）',
    text: 'Transcribe only the vocal parts (e.g. Soprano, Alto, Tenor, Bass) with their lyrics; leave out all instruments.',
  },
  {
    id: 'vocals-piano',
    label: '人聲＋鋼琴',
    text: 'Transcribe only the vocal parts (with lyrics) and the piano; leave out the other instruments.',
  },
  { id: 'melody', label: '只轉主旋律', text: 'Transcribe only the main melody (the top vocal line, with lyrics) as a single voice.' },
];

/**
 * What to paste into an outside AI chat, after attaching the photo or PDF.
 * It asks for standard ABC notation rather than Legato: chat models know ABC
 * well, and ABC has nothing that chat formatting (Markdown) would eat. The
 * reply is converted to Legato by abc.ts.
 */
export function externalPrompt(scope: Scope = 'all', pages = ''): string {
  const what = SCOPES.find((s) => s.id === scope)?.text ?? SCOPES[0].text;
  const where = pages.trim() ? ` Only transcribe page(s) ${pages.trim()} of the attachment.` : '';
  return `Transcribe the sheet music in the attached image or PDF into standard ABC notation (abc 2.1). ${what}${where}

Rules:
1. Header: X:1, T: title, C: composer (and lyricist, as printed), M: meter, L:1/8, Q:1/4=<tempo>, then K: key last (e.g. K:Db, K:Bbm).
2. Several parts: declare every voice in the header, e.g.
   V:S name="Soprano" clef=treble
   V:A name="Alto" clef=treble
   V:T name="Tenor" clef=treble-8
   V:B name="Bass" clef=bass
   Then write the music, starting each music line with its voice: [V:S] … On choral staves where two voices share one staff (S/A on the treble staff, T/B on the bass staff, told apart by stem direction) write them as separate voices; a notehead shared by both belongs to both. Piano: V:RH and V:LH clef=bass. Give instruments their real names (Violin I, Viola, Timpani …).
3. Every measure in every voice must add up to exactly the meter (a pickup measure excepted). Count each one. All voices have the same number of measures; break every voice's lines at the same measures, about 4 measures per line.
4. Read each pitch by counting lines and spaces from the clef; watch ledger lines. Use the key signature; an accidental lasts only to the bar line, so write it again after the bar even on a tied note.
5. Lyrics: a w: line directly under each music line of the voice that sings them, one syllable per note (- inside a word, _ to hold a syllable, * to skip a note).
6. Dynamics before the note: !pp! !p! !mp! !mf! !f! !ff!. Ties with -, slurs with ( ).
7. Never refuse, never reply with only a summary, never stop to ask. When something is hard to read, write your best reading and list it in a % comment at the top naming the voice and measure (e.g. % 不確定：Alto 第 12 小節). If it is too long for one reply, finish complete measures for all voices and end with % 未完成：從第 N 小節繼續.

Reply with ONE fenced code block that starts with \`\`\`abc and contains the whole tune, and nothing else.`;
}

/** Follow-up to send when the AI answers with a summary instead of the score. */
export const NUDGE =
  '請直接輸出完整的 ABC 記譜法，整份放在一個 ```abc 程式碼區塊裡。不確定的地方照你最好的判讀寫出來，並在最上面用 % 註解標明是哪個聲部、第幾小節，不要省略任何小節。';

/** Default prompt (all parts), kept for callers that don't pick a scope. */
export const EXTERNAL_PROMPT = externalPrompt();

/**
 * Undo Markdown escaping. Copying a chat reply rendered as Markdown can give
 * `\# Title`, `\<legato>`, `\_` and a `\` at the end of every line (a hard line
 * break); none of these backslashes belong to the score.
 */
export function unescapeMarkdown(text: string): string {
  if (!/\\[#<>*_\[\]]|\\\r?\n/.test(text)) return text;
  return text
    .replace(/\\(\r?\n)/g, '$1')
    .replace(/\\$/gm, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!<>|~^=])/g, '$1');
}

/** Pull the Legato text out of an AI reply: <legato> tags, a code block, or the bare text. */
export function extractLegato(raw: string): string {
  const reply = unescapeMarkdown(raw);
  const tagged = reply.match(/<legato>\s*([\s\S]*?)\s*<\/legato>/);
  if (tagged) return tagged[1].trim() + '\n';
  const fence = reply.match(/```[a-z]*\n([\s\S]*?)```/);
  if (fence) return fence[1].trim() + '\n';
  // Bare text: start at the title or the first header / voice line. Text copied
  // from a rendered chat lost the `## ` of voice lines that became headings:
  // `Soprano {instrument: choir}` gets it back.
  const lines = reply
    .split('\n')
    .map((l) => (/^[^#>/\s][^{}]*\{\s*(?:instrument|clef|in)\s*:[^}]*\}\s*$/.test(l) ? `## ${l.trim()}` : l));
  const start = lines.findIndex((l) => /^(# |## |[a-z]+\s*:)/i.test(l.trim()));
  if (start < 0) return lines.join('\n').trim() + '\n';
  const body = lines.slice(start);
  // A title whose `# ` was rendered away: the short line right before the headers.
  const before = lines.slice(0, start).filter((l) => l.trim());
  const title = before[before.length - 1]?.trim();
  if (!body[0].trim().startsWith('#') && title && title.length <= 60 && !/[:：。.!?]$/.test(title)) {
    body.unshift(`# ${title}`);
  }
  return body.join('\n').trim() + '\n';
}

/**
 * An AI reply (or pasted text) as Legato: standard ABC is converted, Legato is
 * taken as is. Handles code blocks, tags and Markdown escaping either way.
 */
export function extractScore(raw: string): string {
  const reply = unescapeMarkdown(raw);
  const fence = reply.match(/```[a-z]*\n([\s\S]*?)```/);
  const body = fence ? fence[1] : reply;
  if (isAbc(body)) return abcToLegato(body.slice(body.search(/^\s*X:/m)));
  return extractLegato(reply);
}

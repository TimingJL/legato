import { t as tr } from '../i18n';
// Standard ABC notation (abc 2.1) → Legato. Legato's notes already are ABC,
// so this only rewrites the frame: header fields become Legato headers, each
// V: voice becomes a `## voice`, and w: lyric lines become `>` lines.
// Used for AI replies (outside chats know ABC well) and for .abc files.

/** Does this text look like an ABC tune? */
export function isAbc(text: string): boolean {
  return /^\s*X:\s*\d*/m.test(text) && /^\s*K:/m.test(text);
}

interface AbcVoice {
  id: string;
  name: string;
  clef: string;
  lines: string[];
}

const CLEFS = new Set(['treble', 'bass', 'alto', 'tenor', 'perc', 'treble-8', 'bass-8']);

/** `name="Soprano" clef=bass` → { name: 'Soprano', clef: 'bass' } */
function params(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/(\w+)\s*=\s*("([^"]*)"|\S+)/g)) out[m[1].toLowerCase()] = m[3] ?? m[2];
  return out;
}

function clefOf(value: string | undefined): string {
  if (!value) return '';
  const v = value.toLowerCase();
  if (CLEFS.has(v)) return v;
  if (v.startsWith('bass')) return 'bass';
  if (v.startsWith('treble')) return v.includes('-8') ? 'treble-8' : 'treble';
  if (v.startsWith('alto')) return 'alto';
  if (v.startsWith('tenor')) return 'tenor';
  if (v.startsWith('perc') || v === 'drum') return 'perc';
  return '';
}

/** Instrument id guessed from a voice name (choir for sung parts, piano when unsure). */
export function guessInstrument(name: string): string {
  const n = name.toLowerCase();
  const rules: [RegExp, string][] = [
    [/contra ?bass|double ?bass|kontrabass|低音提琴/, 'contrabass'],
    [/bass ?guitar|electric bass|e\. ?bass|貝斯/, 'bass'],
    [/piano|pno|鋼琴|rh\b|lh\b|right hand|left hand/, 'piano'],
    [/organ|管風琴/, 'organ'],
    [/violin|vln|vn\b|小提琴/, 'violin'],
    [/viola|vla|中提琴/, 'viola'],
    [/cello|vc\b|大提琴/, 'cello'],
    [/flute|fl\b|長笛/, 'flute'],
    [/oboe|ob\b|雙簧管/, 'oboe'],
    [/clarinet|cl\b|單簧管|豎笛/, 'clarinet'],
    [/bassoon|fg\b|bsn|低音管/, 'bassoon'],
    [/alto sax/, 'altosax'],
    [/tenor sax/, 'tenorsax'],
    [/sax/, 'altosax'],
    [/horn|hn\b|法國號/, 'horn'],
    [/trumpet|tpt|tr\b|小號/, 'trumpet'],
    [/trombone|tbn|長號/, 'trombone'],
    [/tuba|低音號/, 'tuba'],
    [/harp|豎琴/, 'harp'],
    [/timpani|timp|定音鼓/, 'timpani'],
    [/drum|perc|鼓/, 'drums'],
    [/guitar|gtr|吉他/, 'guitar'],
    [/string|弦樂/, 'strings'],
    [/sop|alto|tenor|bass|bari|choir|chorus|voice|vocal|^[satb]\d?$|女高|女低|男高|男低|合唱|聲/, 'choir'],
  ];
  return rules.find(([re]) => re.test(n))?.[1] ?? 'piano';
}

/** Q: in any form (`1/4=85`, `85`, `3/8=60`, `"Allegro" 1/4=120`) → quarter notes per minute. */
function tempoOf(q: string): number | null {
  const m = q.match(/(?:(\d+)\/(\d+)\s*=\s*)?(\d+(?:\.\d+)?)\s*(?:"[^"]*")?\s*$/) ?? q.match(/(\d+)\/(\d+)\s*=\s*(\d+)/);
  if (!m) return null;
  const bpm = Number(m[3]);
  const beat = m[1] ? Number(m[1]) / Number(m[2]) : 1 / 4;
  return Math.round(bpm * (beat / (1 / 4)));
}

/** Convert an ABC tune (the first one, if there are several) to Legato text. */
export function abcToLegato(abc: string): string {
  const lines = abc.replace(/\r/g, '').split('\n');
  const head: Record<string, string> = {};
  const voices: AbcVoice[] = [];
  const byId = new Map<string, AbcVoice>();
  let inBody = false;
  let seenX = false;
  let current: AbcVoice | null = null;
  let keyClef = '';
  const headComments: string[] = [];

  const voice = (id: string, attrs: Record<string, string> = {}): AbcVoice => {
    let v = byId.get(id);
    if (!v) {
      v = { id, name: attrs.name ?? attrs.nm ?? '', clef: clefOf(attrs.clef), lines: [] };
      byId.set(id, v);
      voices.push(v);
    } else {
      if (attrs.name || attrs.nm) v.name = attrs.name ?? attrs.nm;
      if (attrs.clef) v.clef = clefOf(attrs.clef) || v.clef;
    }
    return v;
  };
  const target = () => (current ??= voice('1'));

  for (const raw of lines) {
    const line = raw.trimEnd();
    const field = line.match(/^([A-Za-z]):\s*(.*)$/);
    if (/^\s*X:/.test(line)) {
      if (seenX) break; // only the first tune
      seenX = true;
      continue;
    }
    if (/^\s*%%/.test(line) || !line.trim()) continue; // directives, blank lines
    if (/^\s*%/.test(line)) {
      // Keep plain comments (e.g. the AI's notes on uncertain measures) as Legato comments.
      const c = line.replace(/^\s*%+\s*/, '').trim();
      if (c) (inBody && current ? current.lines : headComments).push(`// ${c}`);
      continue;
    }
    if (field && !inBody) {
      const [, f, value] = field;
      if (f === 'V') {
        const [id, ...rest] = value.split(/\s+/);
        voice(id, params(rest.join(' ')));
      } else if (f === 'K') {
        head.K = value.replace(/\s*\w+\s*=\s*("[^"]*"|\S+)/g, '').trim() || 'C';
        keyClef = clefOf(params(value).clef);
        inBody = true;
      } else if (!(f in head)) {
        head[f] = value.trim();
      }
      continue;
    }
    if (!inBody) continue;

    // Body.
    const vField = line.match(/^V:\s*(\S+)(.*)$/);
    if (vField) {
      current = voice(vField[1], params(vField[2]));
      continue;
    }
    if (field && field[1] === 'w') {
      target().lines.push(`> ${field[2].trim()}`);
      continue;
    }
    if (field && field[1] === 'W') continue; // words printed after the tune
    if (field) {
      // Other fields mid-tune (K:, M:, L:, Q:) become inline fields.
      if ('KMLQ'.includes(field[1])) target().lines.push(`[${field[1]}:${field[2].trim()}]`);
      continue;
    }
    // `[V:S] music…` — voice switch at the start of a music line.
    let music = line;
    const inline = music.match(/^\s*\[V:\s*([^\]\s]+)([^\]]*)\]\s*/);
    if (inline) {
      current = voice(inline[1], params(inline[2]));
      music = music.slice(inline[0].length);
    }
    music = music.replace(/\s%.*$/, '').trimEnd(); // trailing comment
    if (music.trim()) target().lines.push(music.trim());
  }

  const out: string[] = [];
  if (head.T) out.push(`# ${head.T}`);
  if (head.C) out.push(`composer: ${head.C}`);
  if (head.A) out.push(`lyricist: ${head.A}`);
  out.push(`key: ${head.K ?? 'C'}`);
  out.push(`meter: ${head.M && head.M !== 'none' ? head.M : '4/4'}`);
  if (head.L && head.L.trim() !== '1/4') out.push(`unit: ${head.L.trim()}`);
  else if (!head.L) {
    // ABC's default unit is 1/8 for meters of 3/4 or more, 1/16 below that.
    const [n, d] = (head.M ?? '4/4').split('/').map(Number);
    out.push(`unit: ${n && d && n / d < 0.75 ? '1/16' : '1/8'}`);
  }
  const tempo = head.Q ? tempoOf(head.Q) : null;
  if (tempo) out.push(`tempo: ${tempo}`);
  if (headComments.length) out.push('', ...headComments);

  const named = voices.filter((v) => v.lines.some((l) => !l.startsWith('//')));
  named.forEach((v, i) => {
    const name = v.name || (named.length === 1 ? tr("旋律") : tr("聲部 {p0}", { p0: i + 1 }));
    const instrument = v.clef === 'perc' ? 'drums' : guessInstrument(v.name || v.id);
    const clef = v.clef || (named.length === 1 ? keyClef : '');
    const attrs = [`instrument: ${instrument}`];
    if (clef && clef !== 'treble' && instrument !== 'drums') attrs.push(`clef: ${clef}`);
    out.push('', `## ${name} {${attrs.join(', ')}}`, ...v.lines);
  });
  return out.join('\n') + '\n';
}

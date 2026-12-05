// Audiveris often reads a lyric line and then drops it: choir text sits between
// staves, and Chinese has no spaces to split into syllables. After recognition,
// put each character under the note it sits on. One character per note is the
// usual case. A long note (one character held across later notes) is less
// common, and two characters on one note is rarer still.

const CJK = /[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;

/** A sung vowel held across many notes ("Woo", "Ooh", "Aah", "Hmm"): one syllable is a whole line. */
const VOWEL = /^(?:w?o{2,}h?|o+h|a+h|hm+|m{2,})$/i;
const isVowel = (text) => VOWEL.test(text.replace(/[^\p{L}]/gu, ''));

/**
 * Each lyric line read from the page goes to one row (one voice in one system),
 * matched line by line, so an extra line (a title, a second verse) or a missing
 * one (a voice singing "Woo") costs only that line, not the whole page.
 * A row whose lyrics recognition already read keeps them, unless the words
 * came from the PDF's own text, which is exact.
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string, x: number, y: number, w: number, h: number, conf?: number }[] }[]} pages
 * @param {string[]} [report] lines of the PDF's text that went to no voice are noted here
 */
export function attachLyrics(xml, pages, report = []) {
  const found = collectNotes(xml);
  if (!found) return xml;

  /** @type {{ at: number, end?: number, xml: string }[]} */
  const edits = [];
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p];
    if (!page?.width || !page?.height) continue;
    const systems = [
      ...new Set(found.notes.filter((n) => n.page === p).map((n) => n.system)),
    ].sort((a, b) => a - b);
    const lines = lyricLines(page);
    if (!systems.length || !lines.length) continue;
    const fallback = found.pageWidth > 0 && page.width > 0 ? page.width / found.pageWidth : 0;

    /** @type {{ system: number, notes: typeof found.notes, syllables: { text: string, x: number }[] | null }[]} */
    const rows = [];
    for (const system of systems) {
      for (let part = 0; part < found.parts; part++) {
        const notes = found.notes
          .filter((n) => n.page === p && n.system === system && n.part === part)
          .sort((a, b) => a.at - b.at);
        rows.push({ system, notes, syllables: null });
      }
    }
    const matched = matchLines(rows, lines, fallback);
    matched.forEach((line, r) => {
      if (line) rows[r].syllables = line.syllables;
    });
    // A line of the PDF's own text that went to no voice: its words are missing.
    // Only below the first line that did: above it are the title and credits.
    const firstY = Math.min(...matched.filter(Boolean).map((l) => l.y));
    if (page.exact) {
      for (const line of lines) {
        if (matched.includes(line) || !(line.y > firstY)) continue;
        const text = line.syllables.map((s) => s.text).join(CJK.test(line.syllables[0]?.text ?? '') ? '' : ' ');
        report.push(`第 ${p + 1} 頁有一行歌詞沒有放到任何聲部：「${text}」`);
      }
    }

    // The PDF's own text is the whole truth: a voice with no line there sings
    // no words (or a vowel), so whatever recognition read under it goes.
    if (page.exact) {
      for (const row of rows) {
        if (row.syllables) continue;
        for (const note of row.notes) edits.push(...note.lyrics.map((l) => ({ at: l.at, end: l.end, xml: '' })));
      }
    }

    for (const system of systems) {
      const inSystem = rows.filter((row) => row.system === system && row.syllables);
      if (!inSystem.length) continue;
      // The page's tenths are not the image's pixels. One scale and one
      // shift line the characters up with the notes; take them from the
      // voice whose reading is the fullest.
      const fit = fitSystem(inSystem) ?? (fallback > 0 ? { scale: fallback, offset: 0 } : null);
      for (const row of inSystem) {
        const read = row.notes.filter((n) => n.lyrics.length).length;
        if (!page.exact && read * 2 >= row.notes.length) continue;
        const placed = placeSyllables(row.notes, row.syllables, fit);
        if (!placed.length) continue;
        for (const note of row.notes) edits.push(...note.lyrics.map((l) => ({ at: l.at, end: l.end, xml: '' })));
        edits.push(...placed);
      }
    }
  }
  if (!edits.length) return xml;
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const edit of edits) out = out.slice(0, edit.at) + edit.xml + out.slice(edit.end ?? edit.at);
  return out;
}

/**
 * Pair lyric lines (top to bottom) with rows (system by system, voice by voice)
 * in order, skipping lines and rows as needed. A pair costs more the further
 * its syllable count is from the row's note count and the further the
 * characters sit from the notes.
 * @returns {({ syllables: { text: string, x: number }[] } | null)[]} the line for each row
 */
function matchLines(rows, lines, scale) {
  const skipLine = 1;
  const skipRow = (row) => (row.notes.length ? 1 : 0);
  const pair = rows.map((row) => lines.map((line) => pairCost(row, line, scale)));
  const R = rows.length;
  const L = lines.length;
  const cost = Array.from({ length: R + 1 }, () => Array(L + 1).fill(Infinity));
  const step = Array.from({ length: R + 1 }, () => Array(L + 1).fill(''));
  cost[0][0] = 0;
  for (let r = 0; r <= R; r++) {
    for (let l = 0; l <= L; l++) {
      const here = cost[r][l];
      if (!Number.isFinite(here)) continue;
      if (r < R && here + skipRow(rows[r]) < cost[r + 1][l]) {
        cost[r + 1][l] = here + skipRow(rows[r]);
        step[r + 1][l] = 'row';
      }
      if (l < L && here + skipLine < cost[r][l + 1]) {
        cost[r][l + 1] = here + skipLine;
        step[r][l + 1] = 'line';
      }
      if (r < R && l < L && here + pair[r][l] < cost[r + 1][l + 1]) {
        cost[r + 1][l + 1] = here + pair[r][l];
        step[r + 1][l + 1] = 'pair';
      }
    }
  }
  const out = Array(R).fill(null);
  for (let r = R, l = L; r > 0 || l > 0; ) {
    const s = step[r][l];
    if (s === 'pair') out[--r] = lines[--l];
    else if (s === 'row') r--;
    else l--;
  }
  return out;
}

function pairCost(row, line, scale) {
  const notes = row.notes.length;
  const syl = line.syllables.length;
  // Two characters on one note is rare; many more characters than notes is another line.
  if (!notes || syl > notes * 1.2 + 1) return Infinity;
  // A held vowel covers the whole row with one or two syllables; that is not a mismatch.
  const held = line.syllables.every((x) => isVowel(x.text));
  const count = held ? 0.3 : Math.abs(notes - syl) / notes;
  if (!(scale > 0)) return count;
  // Where the characters land on the notes, in staff spaces (10 tenths),
  // allowing a small shift between the page and the image.
  const noteX = notePositions(row.notes).map((n) => n.pos);
  const sylX = line.syllables.map((s) => s.x / scale);
  let best = Infinity;
  for (let shift = -40; shift <= 40; shift += 4) {
    let sum = 0;
    for (const x of sylX) {
      let d = Infinity;
      for (const n of noteX) d = Math.min(d, Math.abs(n - x - shift));
      sum += Math.min(d, 40);
    }
    best = Math.min(best, sum / syl / 10);
  }
  // Capped, so a rough scale never stops a line whose count fits from being used.
  return count + Math.min(best, 0.8);
}

/**
 * Image pixels and MusicXML tenths differ by a scale and a shift. The scale
 * near the lyric span over the note span is the right one; the shift is whichever
 * lines each character up with a note.
 * @param {{ notes: { x: number }[], syllables: { x: number }[] }[]} rows
 */
function fitSystem(rows) {
  const fullest = Math.max(0, ...rows.map((row) => row.syllables.length));
  if (fullest < 4) return null;
  let best = null;
  for (const row of rows) {
    if (row.syllables.length !== fullest || row.notes.length < 4) continue;
    const fit = fitLine(notePositions(row.notes).map((n) => n.pos), row.syllables.map((s) => s.x));
    if (fit && (!best || fit.cost < best.cost)) best = fit;
  }
  return best;
}

function fitLine(noteX, sylX) {
  const noteSpan = Math.max(...noteX) - Math.min(...noteX);
  const sylSpan = Math.max(...sylX) - Math.min(...sylX);
  if (noteSpan < 1 || sylSpan < 1) return null;
  const guess = sylSpan / noteSpan;
  let best = null;
  const score = (scale, offset) => {
    let cost = 0;
    for (const px of sylX) {
      const x = px / scale + offset;
      let dist = Infinity;
      for (const n of noteX) dist = Math.min(dist, Math.abs(n - x));
      cost += dist;
    }
    if (!best || cost < best.cost) best = { cost, scale, offset };
  };
  for (let i = -20; i <= 20; i++) {
    const scale = guess * (1 + i * 0.02);
    if (scale < 0.3) continue;
    const raw = sylX.map((px) => px / scale);
    const lo = Math.min(...noteX) - Math.max(...raw);
    const hi = Math.max(...noteX) - Math.min(...raw);
    const step = Math.max((hi - lo) / 60, 0.5);
    for (let offset = lo; offset <= hi; offset += step) score(scale, offset);
  }
  if (!best) return null;
  const { scale, offset } = best;
  for (let ds = -8; ds <= 8; ds++) {
    const next = scale * (1 + ds * 0.005);
    if (next < 0.3) continue;
    for (let dOff = -15; dOff <= 15; dOff++) score(next, offset + dOff * 0.4);
  }
  return best;
}

/**
 * Place syllables in order. One staff space is 10 tenths.
 * Skipping a note (the previous character is held) costs a little; two
 * characters on one note is not allowed unless there are more characters than notes.
 */
function assignSyllables(noteX, sylX, extra) {
  const noteCount = noteX.length;
  const sylCount = sylX.length;
  // One character per note: a note sung to two characters is rare enough to
  // leave to the user. Stack only when there are more characters than notes.
  const stack = sylCount <= noteCount ? Infinity : 14;
  const held = 8;
  const distant = 1e12;
  const cost = Array.from({ length: sylCount }, () => Array(noteCount).fill(distant));
  const prev = Array.from({ length: sylCount }, () => Array(noteCount).fill(-1));
  for (let note = 0; note < noteCount; note++) cost[0][note] = Math.abs(noteX[note] - sylX[0]) + extra[note];
  for (let syl = 1; syl < sylCount; syl++) {
    for (let note = 0; note < noteCount; note++) {
      const dist = Math.abs(noteX[note] - sylX[syl]) + extra[note];
      for (let from = 0; from <= note; from++) {
        const penalty = from === note ? stack : (note - from - 1) * held;
        const next = cost[syl - 1][from] + dist + penalty;
        if (next < cost[syl][note]) {
          cost[syl][note] = next;
          prev[syl][note] = from;
        }
      }
    }
  }
  let end = 0;
  for (let note = 1; note < noteCount; note++) if (cost[sylCount - 1][note] < cost[sylCount - 1][end]) end = note;
  const at = Array(sylCount);
  for (let syl = sylCount - 1, note = end; syl >= 0; note = prev[syl][note], syl--) at[syl] = note;
  return at;
}

/** Notes are in document order. Notes with no character of their own hold the previous one. */
function placeSyllables(notes, syllables, fit) {
  if (!notes.length || !syllables.length || !fit?.scale) return [];
  const placed = notePositions(notes);
  const noteX = placed.map((n) => n.pos);
  const sylX = syllables.map((s) => s.x / fit.scale + fit.offset);
  const at = assignSyllables(noteX, sylX, placed.map((n) => (n.tied ? 6 : 0)));
  const buckets = placed.map(() => []);
  syllables.forEach((s, i) => buckets[at[i]].push(s.text));
  const first = buckets.findIndex((b) => b.length);
  if (first < 0) return [];
  /** @type {{ at: number, xml: string }[]} */
  const edits = [];
  for (let i = first; i < placed.length; i++) {
    const text = buckets[i].join('');
    const held = i + 1 < placed.length && buckets[i + 1].length === 0;
    edits.push({ at: placed[i].at, xml: text ? lyricXml(text, held) : `<lyric number="1"><extend/></lyric>` });
  }
  return edits;
}

function lyricXml(text, extend) {
  return `<lyric number="1"><syllabic>single</syllabic><text>${escapeXml(text)}</text>${extend ? '<extend/>' : ''}</lyric>`;
}

function notePositions(notes) {
  let base = 0;
  let prev = null;
  return notes.map((note) => {
    if (prev != null && note.x < prev - 1) base += prev + 1;
    prev = note.x;
    return { ...note, pos: base + note.x };
  });
}

function escapeXml(text) {
  return text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
}

/** One Chinese character is its own syllable; a run of letters stays one word. Centers share the word box. */
function splitSyllables(word) {
  /** @type {string[]} */
  const parts = [];
  let latin = '';
  const flush = () => {
    const token = latin.trim();
    if (token && /[\p{L}\p{N}]/u.test(token)) parts.push(token);
    latin = '';
  };
  for (const ch of word.text) {
    if (CJK.test(ch)) {
      flush();
      parts.push(ch);
    } else if (/\s/.test(ch)) flush();
    else latin += ch;
  }
  flush();
  if (parts.length === 1 && CJK.test(parts[0])) {
    // A loose box runs into the next character and its center lands on that note.
    const slot = Math.min(word.w, word.h > 0 ? word.h : word.w);
    return [{ text: parts[0], x: word.x + slot / 2 }];
  }
  const n = parts.length || 1;
  return parts.map((text, i) => ({ text, x: word.x + ((i + 0.5) * word.w) / n }));
}

function lyricWord(word) {
  const conf = word.conf ?? 100;
  const cjk = [...word.text].filter((ch) => CJK.test(ch)).length;
  // A single very wide glyph is a staff line or bar number misread as 一.
  if (cjk === 1 && word.h > 0 && word.w > word.h * 3.2) return false;
  if (cjk) return conf >= 20;
  if (isVowel(word.text)) return conf >= 75;
  return conf >= 75 && /(?:(?![œŒæÆ])\p{L}){3,}/u.test(word.text) && !/copyright|vs\.?$/i.test(word.text);
}

function lyricLines(page) {
  const words = page.words.filter((w) => lyricWord(w));
  if (!words.length) return [];
  words.sort((a, b) => a.y - b.y || a.x - b.x);
  const heights = words.map((w) => w.h).sort((a, b) => a - b);
  const medH = heights[heights.length >> 1] || 12;
  /** @type {{ y: number, words: typeof words }[]} */
  const lines = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (!last || word.y - last.y > medH * 0.8) lines.push({ y: word.y, words: [word] });
    else last.words.push(word);
  }
  return lines
    .map((line) => {
      /** @type {{ text: string, x: number }[]} */
      const syllables = [];
      for (const word of [...line.words].sort((a, b) => a.x - b.x)) syllables.push(...splitSyllables(word));
      const cjk = syllables.filter((s) => CJK.test(s.text));
      const hs = line.words.map((w) => w.h).sort((a, b) => a - b);
      // In a Chinese line, keep the characters and any held vowel ("Woo") sung in it.
      const kept = syllables.filter((x) => CJK.test(x.text) || isVowel(x.text));
      return { y: line.y, h: hs[hs.length >> 1] || 0, syllables: cjk.length >= 2 ? kept : syllables };
    })
    .filter((line) => {
      const cjk = line.syllables.filter((s) => CJK.test(s.text)).length;
      if (line.y < page.height * 0.06 || line.y > page.height * 0.9) return false;
      // A title is set larger than the lyrics, and the composer and date lines smaller.
      if (line.h > medH * 1.25 || line.h < medH * 0.75) return false;
      if (cjk >= 2) return line.syllables.filter((s) => s.text === '一').length * 2 < cjk;
      if (line.syllables.length && line.syllables.every((x) => isVowel(x.text))) return true;
      return line.syllables.length >= 3;
    });
}

/**
 * Sounding notes in reading order. A part that uses staff 2 or lower is a
 * grand staff (piano) and is left out of the lyric lines.
 */
function collectNotes(xml) {
  const parts = [...xml.matchAll(/<part\s[^>]*>[\s\S]*?<\/part>/g)];
  if (!parts.length) return null;
  const keyboard = parts.map((part) => /<staff>\s*[2-9]/.test(part[0]));
  /** @type {{ part: number, page: number, system: number, x: number, at: number, tied: boolean, lyrics: { at: number, end: number }[] }[]} */
  const notes = [];
  let singing = 0;
  for (let part = 0; part < parts.length; part++) {
    if (keyboard[part]) continue;
    const singingPart = singing++;
    const body = parts[part][0];
    const origin = parts[part].index ?? 0;
    const pageLeft = Number(xml.match(/<page-margins\b[^>]*>[\s\S]*?<left-margin>([\d.]+)/)?.[1]) || 0;
    let page = 0;
    let system = 0;
    let cursor = pageLeft;
    for (const measure of body.matchAll(/<measure\b[^>]*>[\s\S]*?<\/measure>/g)) {
      const bar = measure[0];
      const print = bar.match(/<print\b[^>]*>/);
      const newPage = print && /new-page=["']yes["']/.test(print[0]);
      const newSystem = print && /new-system=["']yes["']/.test(print[0]);
      const systemLeft = bar.match(/<system-margins>[\s\S]*?<left-margin>([\d.]+)/);
      if (newPage) {
        page++;
        system++;
      } else if (newSystem) system++;
      if (systemLeft) cursor = pageLeft + Number(systemLeft[1]);
      else if (newPage) cursor = pageLeft;
      const width = Number(bar.match(/<measure\b[^>]*\bwidth="([\d.]+)"/)?.[1]) || 0;
      const measureAt = origin + (measure.index ?? 0);
      for (const note of bar.matchAll(/<note\b[^>]*>[\s\S]*?<\/note>/g)) {
        const block = note[0];
        if (/<rest[\s/>]/.test(block) || /<grace[\s/>]/.test(block) || /<chord[\s/>]/.test(block)) continue;
        if (!/<pitch>/.test(block)) continue;
        // The second half of a tie rarely takes a word, but recognition reads
        // some slurs as ties, so it stays a candidate at a small cost.
        const tied = /<tie\b[^>]*type=["']stop["']/.test(block) && !/<tie\b[^>]*type=["']start["']/.test(block);
        const dx = Number(block.match(/default-x=["']([\d.]+)["']/)?.[1]);
        const x = Number.isFinite(dx) ? cursor + dx : notes.length;
        const start = measureAt + (note.index ?? 0);
        const at = start + block.length - '</note>'.length;
        const lyrics = [...block.matchAll(/<lyric\b[^>]*\/>|<lyric\b[\s\S]*?<\/lyric>/g)].map((l) => ({
          at: start + (l.index ?? 0),
          end: start + (l.index ?? 0) + l[0].length,
        }));
        notes.push({ part: singingPart, page, system, x, at, tied, lyrics });
      }
      cursor += width;
    }
  }
  const pageWidth = Number(xml.match(/<page-width>([\d.]+)<\/page-width>/)?.[1]) || 0;
  return notes.length ? { parts: singing, notes, pageWidth } : null;
}

/** Pages of `pdftotext -bbox` output: words with their boxes in PDF points. */
export function parseBbox(html) {
  const decode = (s) =>
    s.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) =>
      e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e],
    );
  const pages = [];
  for (const page of html.matchAll(/<page\b[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"[^>]*>([\s\S]*?)<\/page>/g)) {
    const words = [];
    for (const w of page[3].matchAll(
      /<word\b[^>]*xMin="([\d.]+)"[^>]*yMin="([\d.]+)"[^>]*xMax="([\d.]+)"[^>]*yMax="([\d.]+)"[^>]*>([\s\S]*?)<\/word>/g,
    )) {
      // Some fonts draw common characters (自, 生) with the radical or
      // compatibility code points (⾃, ⽣); turn those back into the usual ones.
      // Only those: the music font's glyphs must stay as they are.
      const text = decode(w[5])
        .replace(/[\u2e80-\u2fdf\uf900-\ufaff]/gu, (ch) => ch.normalize('NFKC'))
        .trim();
      if (!text) continue;
      const [x0, y0, x1, y1] = [w[1], w[2], w[3], w[4]].map(Number);
      words.push({ text, x: x0, y: y0, w: x1 - x0, h: y1 - y0, exact: true });
    }
    pages.push({ width: Number(page[1]), height: Number(page[2]), exact: true, words });
  }
  return pages;
}

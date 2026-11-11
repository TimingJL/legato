// Audiveris often reads a lyric line and then drops it: choir text sits between
// staves, and Chinese has no spaces to split into syllables. After recognition,
// put each character under the note it sits on. One character per note is the
// usual case. A long note (one character held across later notes) is less
// common, and two characters on one note is rarer still.

const CJK = /[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;

export function hasLyrics(xml) {
  return /<lyric[\s>][^>]*>[\s\S]*?<text>\s*[^<\s][^<]*<\/text>/.test(xml);
}

/** @param {string} xml @param {{ width: number, height: number, words: { text: string, x: number, y: number, w: number, h: number, conf?: number }[] }[]} pages */
export function attachLyrics(xml, pages) {
  if (hasLyrics(xml)) return xml;
  const found = collectNotes(xml);
  if (!found) return xml;

  /** @type {{ at: number, xml: string }[]} */
  const edits = [];
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p];
    if (!page?.width || !page?.height) continue;
    const systems = [
      ...new Set(found.notes.filter((n) => n.page === p).map((n) => n.system)),
    ].sort((a, b) => a - b);
    const lines = lyricLines(page);
    if (!systems.length || lines.length !== systems.length * found.parts) continue;
    const fallback = found.pageWidth > 0 && page.width > 0 ? page.width / found.pageWidth : 0;
    systems.forEach((system, si) => {
      const rows = [];
      for (let part = 0; part < found.parts; part++) {
        const line = lines[si * found.parts + part];
        const notes = found.notes
          .filter((n) => n.page === p && n.system === system && n.part === part)
          .sort((a, b) => a.at - b.at);
        rows.push({ notes, syllables: line.syllables });
      }
      // The page's tenths are not the image's pixels. One scale and one
      // shift line the characters up with the notes; take them from the
      // voice whose reading is the fullest.
      const fit = fitSystem(rows) ?? (fallback > 0 ? { scale: fallback, offset: 0 } : null);
      for (const row of rows) edits.push(...placeSyllables(row.notes, row.syllables, fit));
    });
  }
  if (!edits.length) return xml;
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const edit of edits) out = out.slice(0, edit.at) + edit.xml + out.slice(edit.at);
  return out;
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
 * Skipping a note (the previous character is held) costs less than putting
 * two characters on the same note, and both cost more than a clean one-to-one.
 */
function assignSyllables(noteX, sylX) {
  const noteCount = noteX.length;
  const sylCount = sylX.length;
  const stack = 14;
  const held = 8;
  const distant = 1e12;
  const cost = Array.from({ length: sylCount }, () => Array(noteCount).fill(distant));
  const prev = Array.from({ length: sylCount }, () => Array(noteCount).fill(-1));
  for (let note = 0; note < noteCount; note++) cost[0][note] = Math.abs(noteX[note] - sylX[0]);
  for (let syl = 1; syl < sylCount; syl++) {
    for (let note = 0; note < noteCount; note++) {
      const dist = Math.abs(noteX[note] - sylX[syl]);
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
  const at = assignSyllables(noteX, sylX);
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
  return conf >= 75 && /[\p{L}]{3,}/u.test(word.text) && !/copyright|vs\.?$/i.test(word.text);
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
      return { y: line.y, syllables: cjk.length >= 2 ? cjk : syllables };
    })
    .filter((line) => {
      const cjk = line.syllables.filter((s) => CJK.test(s.text)).length;
      if (line.y < page.height * 0.06 || line.y > page.height * 0.9) return false;
      if (cjk >= 2) return line.syllables.filter((s) => s.text === '一').length * 2 < cjk;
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
  /** @type {{ part: number, page: number, system: number, x: number, at: number }[]} */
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
        if (/<tie\b[^>]*type=["']stop["']/.test(block) && !/<tie\b[^>]*type=["']start["']/.test(block)) continue;
        const dx = Number(block.match(/default-x=["']([\d.]+)["']/)?.[1]);
        const x = Number.isFinite(dx) ? cursor + dx : notes.length;
        const at = measureAt + (note.index ?? 0) + block.length - '</note>'.length;
        notes.push({ part: singingPart, page, system, x, at });
      }
      cursor += width;
    }
  }
  const pageWidth = Number(xml.match(/<page-width>([\d.]+)<\/page-width>/)?.[1]) || 0;
  return notes.length ? { parts: singing, notes, pageWidth } : null;
}

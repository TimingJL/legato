// Rhythm repair for Audiveris' MusicXML, run before lyrics are attached.
//
// A voice whose durations don't add up to its measure has been misread: most
// often a rest at the start of the measure was missed (every later note then
// comes too early), or a tuplet, dot or flag was read where there is none.
// Notes that sound together are drawn one above the other, so the voices that
// do add up are a ruler: each candidate fix gives every note a beat, and the
// fix whose beats land where the ruler says those x positions are wins. A fix
// is only taken when it fits the ruler clearly better than any other.
//
// A PDF exported from notation software also carries its music font as text,
// so a tuplet with no "3" printed near it is known to be a misreading.

const TYPES = ['1024th', '512th', '256th', '128th', '64th', '32nd', '16th', 'eighth', 'quarter', 'half', 'whole', 'breve'];

/**
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string, x: number, y: number, w: number, h: number }[] }[] | null} pages
 * @returns {{ xml: string, fixes: { part: string, measure: string, what: string }[] }}
 */
export function repairRhythm(xml, pages) {
  const parts = readParts(xml);
  if (!parts.length) return { xml, fixes: [] };
  const pageWidth = Number(xml.match(/<page-width>([\d.]+)<\/page-width>/)?.[1]) || 0;

  /** @type {{ at: number, end: number, xml: string }[]} */
  const edits = [];
  const fixes = [];
  const measureCount = Math.max(...parts.map((p) => p.measures.length));
  for (let mi = 0; mi < measureCount; mi++) {
    const here = parts.map((p) => p.measures[mi]).filter(Boolean);
    // The ruler: onset → x of every voice in this measure that already adds up.
    const ruler = [];
    for (const m of here) {
      for (const v of m.voices.values()) {
        if (v.total !== m.target) continue;
        let t = 0;
        for (const ev of v.events) {
          if (ev.x != null) ruler.push({ t, x: ev.x });
          t += ev.dur;
        }
      }
    }
    for (const [pi, part] of parts.entries()) {
      const m = part.measures[mi];
      if (!m || m.implicit) continue;
      for (const [voice, v] of m.voices) {
        const glyphless = tupletsWithoutNumber(v, m, pages, pageWidth);
        if (v.total === m.target && !glyphless.length) continue;
        if (!v.events.some((e) => e.kind === 'note' && !e.rest)) continue;
        const plan = choose(v, m.target, ruler, glyphless);
        if (!plan) continue;
        edits.push(...apply(plan, v, m, voice));
        fixes.push({ part: part.id, measure: m.number, what: [...new Set(plan.map((p) => p.label))].join('、') });
      }
    }
  }
  if (!edits.length) return { xml, fixes };
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.at) + e.xml + out.slice(e.end);
  return { xml: out, fixes };
}

/** Pick the fix, or null when none clearly fits. Tuplets with no printed number are always undone. */
function choose(v, target, ruler, glyphless) {
  const forced = glyphless.map((g) => ({ kind: 'untuplet', group: g, label: '拿掉譜上沒有的三連音' }));
  const base = simulate(v.events, forced);
  if (sum(base) === target) return forced.length ? forced : null;

  /** @type {{ plan: any[], cost: number }[]} */
  const fits = [];
  const consider = (extra) => {
    const plan = [...forced, extra];
    const durs = simulate(v.events, plan);
    if (!durs || sum(durs) !== target) return;
    fits.push({ plan, cost: misfit(v.events, durs, plan, ruler) });
  };
  const deficit = target - sum(base);
  if (deficit > 0 && restType(deficit, v.divisions)) {
    for (let i = 0; i <= v.events.length; i++) {
      consider({ kind: 'rest', before: i, dur: deficit, label: `補上${restName(deficit, v.divisions)}休止符` });
    }
  }
  v.events.forEach((ev, i) => {
    if (ev.kind !== 'note' || ev.tuplet) return;
    if (!ev.dots) consider({ kind: 'scale', index: i, factor: 1.5, dots: 1, label: '加上附點' });
    if (ev.dots === 1) consider({ kind: 'scale', index: i, factor: 2 / 3, dots: 0, label: '拿掉附點' });
    consider({ kind: 'scale', index: i, factor: 2, label: '時值加倍' });
    consider({ kind: 'scale', index: i, factor: 0.5, label: '時值減半' });
  });
  for (const g of tupletGroups(v.events)) {
    if (!glyphless.includes(g)) consider({ kind: 'untuplet', group: g, label: '拿掉三連音' });
  }
  if (!fits.length) return forced.length ? forced : null;
  fits.sort((a, b) => a.cost - b.cost);
  const [best, next] = fits;
  // Must line up with the ruler, and clearly better than the runner-up.
  if (!Number.isFinite(best.cost) || best.cost > 6) return forced.length ? forced : null;
  if (next && next.cost - best.cost < 4) return forced.length ? forced : null;
  return best.plan;
}

/** New durations per event (an inserted rest gets its own slot), or null if a duration stops being whole. */
function simulate(events, plan) {
  let durs = events.map((e) => e.dur);
  for (const p of plan) {
    if (p.kind === 'untuplet') for (const i of p.group.indices) durs[i] = (durs[i] * events[i].tuplet.actual) / events[i].tuplet.normal;
    if (p.kind === 'scale') durs[p.index] *= p.factor;
  }
  if (durs.some((d) => !Number.isInteger(d) || d <= 0)) return null;
  const rest = plan.find((p) => p.kind === 'rest');
  if (rest) durs = [...durs.slice(0, rest.before), rest.dur, ...durs.slice(rest.before)];
  return durs;
}

/** Average distance, in tenths, between where each note sits and where the ruler puts its beat. */
function misfit(events, durs, plan, ruler) {
  if (ruler.length < 2) return Infinity;
  const rest = plan.find((p) => p.kind === 'rest');
  const xs = events.map((e) => e.x);
  if (rest) xs.splice(rest.before, 0, null);
  const byT = new Map();
  for (const r of ruler) byT.set(r.t, [...(byT.get(r.t) ?? []), r.x]);
  const points = [...byT].map(([t, list]) => ({ t, x: list.sort((a, b) => a - b)[list.length >> 1] })).sort((a, b) => a.t - b.t);
  let t = 0;
  let total = 0;
  let n = 0;
  durs.forEach((d, i) => {
    const x = xs[i];
    if (x != null) {
      const exact = points.find((p) => p.t === t);
      if (exact) {
        total += Math.abs(exact.x - x);
        n++;
      } else {
        const lo = [...points].reverse().find((p) => p.t < t);
        const hi = points.find((p) => p.t > t);
        // Between two beats of the ruler the note must at least sit between them.
        if (lo && hi && (x < lo.x - 3 || x > hi.x + 3)) {
          total += Math.min(Math.abs(x - lo.x), Math.abs(x - hi.x)) + 10;
          n++;
        } else if (!lo && hi && x > hi.x + 3) {
          total += x - hi.x + 10;
          n++;
        }
      }
    }
    t += d;
  });
  return n ? total / n : Infinity;
}

/** XML edits for a chosen plan. Backups that returned to the start of the measure follow the new length. */
function apply(plan, v, m, voice) {
  const edits = [];
  const scaled = new Map();
  for (const p of plan) {
    if (p.kind === 'untuplet') {
      for (const i of p.group.indices) scaled.set(i, { factor: v.events[i].tuplet.actual / v.events[i].tuplet.normal, untuplet: true });
    }
    if (p.kind === 'scale') scaled.set(p.index, { factor: p.factor, dots: p.dots });
  }
  for (const [i, s] of scaled) {
    const ev = v.events[i];
    for (const el of [ev, ...ev.chord]) {
      let body = el.xml.replace(/<duration>\d+<\/duration>/, `<duration>${ev.dur * s.factor}</duration>`);
      if (s.untuplet) body = body.replace(/<time-modification>[\s\S]*?<\/time-modification>/, '').replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '');
      if (!s.untuplet) {
        const dots = s.dots ?? ev.dots;
        let step = s.factor === 2 ? 1 : s.factor === 0.5 ? -1 : 0;
        const type = el.xml.match(/<type>(\w+)<\/type>/)?.[1];
        if (type && step) {
          const next = TYPES[TYPES.indexOf(type) + step];
          if (next) body = body.replace(/<type>\w+<\/type>/, `<type>${next}</type>`);
        }
        body = body.replace(/<dot\/>\s*/g, '');
        if (dots) body = body.replace(/(<type>\w+<\/type>)/, `$1${'<dot/>'.repeat(dots)}`);
      }
      body = body.replace(/<notations>\s*<\/notations>/, '');
      edits.push({ at: el.at, end: el.at + el.xml.length, xml: body });
    }
  }
  const rest = plan.find((p) => p.kind === 'rest');
  if (rest) {
    const at = rest.before < v.events.length ? v.events[rest.before].at : v.endAt;
    const staff = v.events.find((e) => e.staff)?.staff;
    const type = restType(rest.dur, v.divisions);
    edits.push({
      at,
      end: at,
      xml: `<note><rest/><duration>${rest.dur}</duration><voice>${voice}</voice><type>${type.type}</type>${'<dot/>'.repeat(type.dots)}${staff ? `<staff>${staff}</staff>` : ''}</note>`,
    });
  }
  const change = sum(simulate(v.events, plan)) - v.total;
  if (change) {
    for (const b of m.backups) {
      if (b.voice === voice && b.dur === v.total) edits.push({ at: b.at, end: b.at + b.xml.length, xml: b.xml.replace(/<duration>\d+</, `<duration>${b.dur + change}<`) });
    }
  }
  return edits;
}

/** Tuplet groups of this voice with no "3" printed near them on a page whose music font is text. */
function tupletsWithoutNumber(v, m, pages, pageWidth) {
  const groups = tupletGroups(v.events);
  if (!groups.length || !pages || m.left == null) return [];
  const page = pages[m.page];
  if (!page?.exact || !pageWidth) return [];
  const glyphs = page.words.filter((w) => /^[œ˙]+$/.test(w.text)).length;
  if (glyphs < 10) return [];
  const scale = page.width / pageWidth;
  const numbers = page.words.filter((w) => /^\d$/.test(w.text) && w.y > page.height * 0.06 && w.y < page.height * 0.94);
  return groups.filter((g) => {
    const xs = g.indices.map((i) => v.events[i].x).filter((x) => x != null).map((x) => (m.left + x) * scale);
    if (!xs.length) return false;
    // The number sits over the middle of the group, and a scan may mark only the
    // group's first note; look well to the right (keeping a real tuplet is the safe side).
    const lo = Math.min(...xs) - 12;
    const hi = Math.max(...xs) + 45;
    const digit = String(v.events[g.indices[0]].tuplet.actual);
    return !numbers.some((w) => w.text === digit && w.x + w.w / 2 >= lo && w.x + w.w / 2 <= hi);
  });
}

function tupletGroups(events) {
  const groups = [];
  let cur = null;
  events.forEach((e, i) => {
    if (e.kind === 'note' && e.tuplet) {
      if (!cur) {
        cur = { indices: [] };
        groups.push(cur);
      }
      cur.indices.push(i);
      if (e.tupletStop) cur = null;
    } else cur = null;
  });
  return groups;
}

function restType(dur, divisions) {
  const quarters = dur / divisions;
  for (const [type, q] of [['whole', 4], ['half', 2], ['quarter', 1], ['eighth', 0.5], ['16th', 0.25], ['32nd', 0.125]]) {
    if (quarters === q) return { type, dots: 0 };
    if (quarters === q * 1.5) return { type, dots: 1 };
  }
  return null;
}

function restName(dur, divisions) {
  const t = restType(dur, divisions);
  const name = { whole: '全', half: '二分', quarter: '四分', eighth: '八分', '16th': '十六分', '32nd': '三十二分' }[t.type];
  return (t.dots ? '附點' : '') + name;
}

const sum = (a) => (a ? a.reduce((s, d) => s + d, 0) : NaN);

/** Parts → measures → voices → events, with offsets into the xml. */
function readParts(xml) {
  const pageLeft = Number(xml.match(/<page-margins\b[^>]*>[\s\S]*?<left-margin>([\d.]+)/)?.[1]) || 0;
  const parts = [];
  for (const pm of xml.matchAll(/<part\s+id="([^"]+)">([\s\S]*?)<\/part>/g)) {
    const origin = (pm.index ?? 0) + pm[0].indexOf('>') + 1;
    let divisions = 1;
    let beats = 4;
    let beatType = 4;
    let page = 0;
    let cursor = pageLeft;
    const measures = [];
    for (const mm of pm[2].matchAll(/(<measure\b[^>]*>)([\s\S]*?)<\/measure>/g)) {
      const head = mm[1];
      const body = mm[2];
      const bodyAt = origin + (mm.index ?? 0) + head.length;
      const d = body.match(/<divisions>(\d+)<\/divisions>/);
      if (d) divisions = Number(d[1]);
      const t = body.match(/<beats>(\d+)<\/beats>\s*<beat-type>(\d+)<\/beat-type>/);
      if (t) {
        beats = Number(t[1]);
        beatType = Number(t[2]);
      }
      const print = body.match(/<print\b[^>]*>/)?.[0] ?? '';
      if (/new-page=["']yes["']/.test(print)) {
        page++;
        cursor = pageLeft;
      }
      const sysLeft = body.match(/<system-margins>[\s\S]*?<left-margin>([\d.]+)/);
      if (sysLeft) cursor = pageLeft + Number(sysLeft[1]);
      const width = Number(head.match(/\bwidth="([\d.]+)"/)?.[1]) || 0;
      const measure = {
        at: bodyAt,
        body,
        number: head.match(/number="([^"]+)"/)?.[1] ?? String(measures.length + 1),
        implicit: /implicit="yes"/.test(head),
        target: (beats * 4 * divisions) / beatType,
        page,
        left: width ? cursor : null,
        voices: new Map(),
        backups: [],
      };
      cursor += width;
      let last = null;
      for (const em of body.matchAll(/<note\b[\s\S]*?<\/note>|<forward>[\s\S]*?<\/forward>|<backup>[\s\S]*?<\/backup>/g)) {
        const el = em[0];
        const at = bodyAt + (em.index ?? 0);
        const dur = Number(el.match(/<duration>(\d+)<\/duration>/)?.[1] ?? 0);
        const voice = el.match(/<voice>([^<]+)<\/voice>/)?.[1] ?? '1';
        if (el.startsWith('<backup')) {
          measure.backups.push({ at, xml: el, dur, voice: last });
          continue;
        }
        const v = measure.voices.get(voice) ?? { events: [], total: 0, divisions, endAt: at };
        measure.voices.set(voice, v);
        if (el.startsWith('<note') && /<chord\/>/.test(el)) {
          v.events[v.events.length - 1]?.chord.push({ at, xml: el });
          v.endAt = at + el.length;
          continue;
        }
        if (/<grace\b/.test(el)) continue;
        const tm = el.match(/<actual-notes>(\d+)<\/actual-notes>\s*<normal-notes>(\d+)<\/normal-notes>/);
        v.events.push({
          kind: el.startsWith('<note') ? 'note' : 'forward',
          rest: /<rest\b/.test(el),
          at,
          xml: el,
          dur,
          x: el.match(/default-x="(-?[\d.]+)"/) ? Number(el.match(/default-x="(-?[\d.]+)"/)[1]) : null,
          staff: el.match(/<staff>(\d+)<\/staff>/)?.[1],
          dots: (el.match(/<dot\/>/g) || []).length,
          tuplet: tm ? { actual: Number(tm[1]), normal: Number(tm[2]) } : null,
          tupletStop: /<tuplet\b[^>]*type="stop"/.test(el),
          chord: [],
        });
        v.total += dur;
        v.endAt = at + el.length;
        last = voice;
      }
      measures.push(measure);
    }
    parts.push({ id: pm[1], measures });
  }
  return parts;
}

/**
 * Note each fix in the file (identification > miscellaneous), so the importer can
 * list what was changed: `<miscellaneous-field name="legato-fix">P2|39|補上八分休止符</…>`.
 * @param {string} xml @param {{ part: string, measure: string, what: string }[]} fixes
 */
export function recordFixes(xml, fixes) {
  if (!fixes.length) return xml;
  const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const fields = fixes.map((f) => `<miscellaneous-field name="legato-fix">${esc(`${f.part}|${f.measure}|${f.what}`)}</miscellaneous-field>`).join('');
  if (/<\/miscellaneous>/.test(xml)) return xml.replace(/<\/miscellaneous>/, `${fields}</miscellaneous>`);
  if (/<\/identification>/.test(xml)) return xml.replace(/<\/identification>/, `<miscellaneous>${fields}</miscellaneous></identification>`);
  const block = `<identification><miscellaneous>${fields}</miscellaneous></identification>`;
  return xml.replace(/(<defaults\b|<credit\b|<part-list\b)/, `${block}$1`);
}

// A trill sign the PDF doesn't have. Notation software writes its music font as
// text, the trill sign included ("tr" in Maestro/Opus is Ù, SMuFL U+E566), so on
// such a page a trill Audiveris reports with no trill sign near it was misread
// (often a slur end, a stray dot or a bit of text).
const TRILL_SIGN = /tr|[Ù]/;
// Notation-font text: legacy fonts land in the private-use area (U+F0xx) or as
// œ ˙ ú Ï; SMuFL fonts in U+E000–U+F8FF.
const MUSIC_FONT = /^[-œ˙úÏ]+$/;

/**
 * Take out trill marks that have no trill sign printed near them, on pages whose
 * music font is text. Scans (no text layer) are left alone.
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string, x: number, y: number, w: number, h: number }[] }[] | null} pages
 */
export function dropUnprintedTrills(xml, pages) {
  if (!pages || !/<trill-mark\b/.test(xml)) return { xml, fixes: [], checked: false };
  const pageWidth = Number(xml.match(/<page-width>([\d.]+)<\/page-width>/)?.[1]) || 0;
  if (!pageWidth) return { xml, fixes: [], checked: false };
  const edits = [];
  const fixes = [];
  let checked = false;
  for (const part of readParts(xml)) {
    for (const m of part.measures) {
      const page = pages[m.page];
      if (!page?.exact || m.left == null) continue;
      if (page.words.filter((w) => MUSIC_FONT.test(w.text)).length < 10) continue;
      const scale = page.width / pageWidth;
      const signs = page.words.filter((w) => TRILL_SIGN.test(w.text));
      checked = true;
      let dropped = 0;
      for (const v of m.voices.values()) {
        for (const ev of v.events) {
          for (const n of [ev, ...ev.chord]) {
            const mark = n.xml.match(/<trill-mark\b[^>]*\/>|<trill-mark\b[^>]*>[\s\S]*?<\/trill-mark>/);
            if (!mark || ev.x == null) continue;
            const x = (m.left + ev.x) * scale;
            // The sign sits over the note head, a little either side.
            if (signs.some((w) => w.x <= x + 25 && w.x + w.w >= x - 15)) continue;
            const body = n.xml
              .replace(mark[0], '')
              .replace(/<ornaments>\s*<\/ornaments>/, '')
              .replace(/<notations>\s*<\/notations>/, '');
            edits.push({ at: n.at, end: n.at + n.xml.length, xml: body });
            dropped++;
          }
        }
      }
      if (dropped) fixes.push({ part: part.id, measure: m.number, what: '拿掉譜上沒有的顫音（tr）' });
    }
  }
  if (!edits.length) return { xml, fixes, checked };
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.at) + e.xml + out.slice(e.end);
  return { xml: out, fixes, checked };
}

/** The fermata in the usual music fonts (Maestro, Opus, Petrucci): U above the note, u below. */
const FERMATA_SIGN = /^[Uu\uf055\uf075]$/;

/**
 * Take out every fermata when the PDF's music font is text and prints none at
 * all: the curve of a slur or tie ending over a note is often read as one.
 * A score that does print fermatas keeps all of them.
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string }[] }[] | null} pages
 */
export function dropUnprintedFermatas(xml, pages) {
  if (!pages?.length || !/<fermata\b/.test(xml)) return { xml, fixes: [] };
  if (!pages.every((p) => p?.exact && p.words.filter((w) => MUSIC_FONT.test(w.text)).length >= 10)) return { xml, fixes: [] };
  if (pages.some((p) => p.words.some((w) => FERMATA_SIGN.test(w.text)))) return { xml, fixes: [] };
  const edits = [];
  const fixes = [];
  for (const part of readParts(xml)) {
    for (const m of part.measures) {
      let dropped = 0;
      for (const v of m.voices.values()) {
        for (const ev of v.events) {
          for (const n of [ev, ...ev.chord]) {
            if (!/<fermata\b/.test(n.xml)) continue;
            const body = n.xml
              .replace(/<fermata\b[^>]*\/>|<fermata\b[^>]*>[\s\S]*?<\/fermata>/g, '')
              .replace(/<notations>\s*<\/notations>/, '');
            edits.push({ at: n.at, end: n.at + n.xml.length, xml: body });
            dropped++;
          }
        }
      }
      if (dropped) fixes.push({ part: part.id, measure: m.number, what: '拿掉譜上沒有的延長記號' });
    }
  }
  if (!edits.length) return { xml, fixes };
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.at) + e.xml + out.slice(e.end);
  return { xml: out, fixes };
}

/**
 * The glyph each note mark is printed with in the usual music fonts (Maestro,
 * Opus, Petrucci and their kin), as a word of the PDF's text.
 */
const MARK_GLYPHS = {
  accent: ['>'],
  staccato: ['.'],
  tenuto: ['-', '_'],
  staccatissimo: ["'", '<', '|'],
  spiccato: ["'", '<', '|'],
  'strong-accent': ['^', 'v'],
  'breath-mark': [',', "'"],
  caesura: ['"', '//', '/'],
  'inverted-mordent': ['m', 'M'],
  mordent: ['m', 'M'],
};
const MARK_NAMES = {
  accent: '重音', staccato: '斷音', tenuto: '保持音', staccatissimo: '斷音', spiccato: '斷音',
  'strong-accent': '強重音', 'breath-mark': '換氣記號', caesura: '中斷記號', 'inverted-mordent': '波音', mordent: '波音',
};
/** A word made only of music-symbol characters (no letters, digits or Chinese) that holds the glyph. */
const symbolWord = (text, glyph) => text.length <= 3 && text.includes(glyph) && !/[\p{L}\p{N}]/u.test(text.replace(glyph, ''));

/**
 * Take out the marks the PDF does not print: on a page whose music font is
 * text, an accent, dot, line or dynamic is a word there. A note mark needs its
 * glyph near the note; a dynamic or a pedal mark needs its word on the page.
 * Scans (no text layer) are left alone.
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string, x: number, y: number, w: number, h: number }[] }[] | null} pages
 */
export function dropUnprintedMarks(xml, pages) {
  if (!pages?.length) return { xml, fixes: [] };
  const pageWidth = Number(xml.match(/<page-width>([\d.]+)<\/page-width>/)?.[1]) || 0;
  if (!pageWidth) return { xml, fixes: [] };
  const edits = [];
  const fixes = [];
  for (const part of readParts(xml)) {
    for (const m of part.measures) {
      const page = pages[m.page];
      if (!page?.exact || m.left == null) continue;
      if (page.words.filter((w) => MUSIC_FONT.test(w.text)).length < 10) continue;
      const scale = page.width / pageWidth;
      const onPage = (word) => page.words.some((w) => w.text === word);
      const dropped = new Set();

      for (const v of m.voices.values()) {
        for (const ev of v.events) {
          if (ev.x == null) continue;
          const x = (m.left + ev.x) * scale;
          for (const n of [ev, ...ev.chord]) {
            let body = n.xml;
            for (const [name, glyphs] of Object.entries(MARK_GLYPHS)) {
              const re = new RegExp(`<${name}\\b[^>]*/>|<${name}\\b[^>]*>[\\s\\S]*?</${name}>`, 'g');
              if (!re.test(body)) continue;
              const near = page.words.some(
                (w) => glyphs.some((g) => symbolWord(w.text, g)) && w.x <= x + 25 && w.x + w.w >= x - 15,
              );
              if (near) continue;
              body = body.replace(re, '');
              dropped.add(MARK_NAMES[name]);
            }
            // A dynamic written on the note itself.
            body = body.replace(/<dynamics\b[^>]*>([\s\S]*?)<\/dynamics>/g, (all, inner) => {
              const names = [...inner.matchAll(/<([a-z]+)\s*\/>/g)].map((d) => d[1]);
              if (!names.length || names.some(onPage)) return all;
              dropped.add('力度');
              return '';
            });
            if (body === n.xml) continue;
            body = body
              .replace(/<articulations>\s*<\/articulations>/, '')
              .replace(/<ornaments>\s*<\/ornaments>/, '')
              .replace(/<notations>\s*<\/notations>/, '');
            edits.push({ at: n.at, end: n.at + n.xml.length, xml: body });
          }
        }
      }

      for (const d of m.body.matchAll(/<direction\b[\s\S]*?<\/direction>/g)) {
        const el = d[0];
        const dyn = [...el.matchAll(/<dynamics\b[^>]*>([\s\S]*?)<\/dynamics>/g)].flatMap((x) =>
          [...x[1].matchAll(/<([a-z]+)\s*\/>/g)].map((y) => y[1]),
        );
        const pedal = /<pedal\b/.test(el);
        const words = [...el.matchAll(/<words\b[^>]*>([^<]*)<\/words>/g)].map((x) => x[1].trim()).filter(Boolean);
        const kinds = (dyn.length ? 1 : 0) + (pedal ? 1 : 0) + (words.length ? 1 : 0);
        if (kinds !== 1 || /<(metronome|rehearsal|segno|coda|wedge|octave-shift)\b/.test(el)) continue;
        let printed = true;
        if (dyn.length) printed = dyn.some(onPage);
        else if (pedal) printed = page.words.some((w) => /^(Ped\.?|¡|\*|‡)$/.test(w.text));
        // Words are only checked when they are plain letters (rit., a tempo…).
        else if (words.every((t) => /^[\p{L}\s.]+$/u.test(t))) {
          const text = page.words.map((w) => w.text).join(' ');
          printed = words.some((t) => text.includes(t));
        }
        if (printed) continue;
        const at = m.at + (d.index ?? 0);
        edits.push({ at, end: at + el.length, xml: '' });
        dropped.add(dyn.length ? '力度' : pedal ? '踏板記號' : '文字');
      }
      if (dropped.size) fixes.push({ part: part.id, measure: m.number, what: `拿掉譜上沒有的${[...dropped].join('、')}` });
    }
  }
  if (!edits.length) return { xml, fixes };
  edits.sort((a, b) => b.at - a.at);
  let out = xml;
  for (const e of edits) out = out.slice(0, e.at) + e.xml + out.slice(e.end);
  return { xml: out, fixes };
}

/** Say in the file that its trills were checked against the PDF (the importer then keeps them). */
export function markTrillsChecked(xml) {
  const field = '<miscellaneous-field name="legato-trills-checked">yes</miscellaneous-field>';
  if (/<\/miscellaneous>/.test(xml)) return xml.replace(/<\/miscellaneous>/, `${field}</miscellaneous>`);
  if (/<\/identification>/.test(xml)) return xml.replace(/<\/identification>/, `<miscellaneous>${field}</miscellaneous></identification>`);
  return xml.replace(/(<defaults\b|<credit\b|<part-list\b)/, `<identification><miscellaneous>${field}</miscellaneous></identification>$1`);
}

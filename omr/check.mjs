// Checks against the PDF's own text, after recognition. Nothing is changed:
// each finding goes into the MusicXML as a note the importer lists for the
// user to look at (the score may be fine and the PDF unusual).

/**
 * Each system starts with its measure number printed at its left edge. When
 * the measures recognition counted up to that system differ from the printed
 * number, a barline was missed or one was read where there is none.
 * @param {string} xml
 * @param {{ width: number, height: number, exact?: boolean, words: { text: string, x: number, y: number, w: number, h: number }[] }[] | null} pages
 * @returns {string[]}
 */
export function checkMeasureNumbers(xml, pages) {
  if (!pages?.length || !pages.every((p) => p?.exact)) return [];
  const printed = printedNumbers(pages);
  if (!printed) return [];
  const systems = systemStarts(xml);
  if (!systems.length) return [];

  const out = [];
  let drift = 0;
  for (let p = 0; p < pages.length; p++) {
    const here = systems.filter((s) => s.page === p);
    const nums = printed.filter((n) => n.page === p);
    if (!here.length || !nums.length) continue;
    // The first system of the piece usually prints no number.
    let list = here;
    if (nums.length === here.length - 1 && here[0].measure <= 1) list = here.slice(1);
    else if (nums.length !== here.length) continue;
    list.forEach((s, i) => {
      const d = s.measure - nums[i].value;
      if (d === drift) return;
      // Only the change: a measure missed earlier is already listed.
      const change = d - drift;
      drift = d;
      const what = change > 0 ? tr('多讀了', change) : tr('漏讀了', -change);
      out.push(
        `第 ${p + 1} 頁：原譜這一行從第 ${nums[i].value} 小節開始，辨識結果是第 ${s.measure} 小節，從上一行到這裡可能${what}`,
      );
    });
  }
  return out;
}

const tr = (verb, n) => `${verb} ${n} 個小節`;

/** Measure numbers at the left of the systems: small digits that all share one x. */
function printedNumbers(pages) {
  const all = [];
  pages.forEach((page, p) => {
    for (const w of page.words) {
      if (!/^\d{1,3}$/.test(w.text)) continue;
      // Not the page number in the header or footer.
      if (w.y < page.height * 0.06 || w.y > page.height * 0.94) continue;
      all.push({ page: p, value: Number(w.text), x: w.x, y: w.y, h: w.h });
    }
  });
  if (all.length < 3) return null;
  const hs = all.map((n) => n.h).sort((a, b) => a - b);
  const medH = hs[hs.length >> 1];
  const small = all.filter((n) => Math.abs(n.h - medH) < 1.5);
  // The x most of them share; a date or tempo number sits elsewhere.
  let best = null;
  for (const n of small) {
    const near = small.filter((m) => Math.abs(m.x - n.x) < 2).length;
    if (!best || near > best.near) best = { x: n.x, near };
  }
  if (!best || best.near < 3 || best.near * 2 < small.length) return null;
  const nums = small.filter((n) => Math.abs(n.x - best.x) < 2).sort((a, b) => a.page - b.page || a.y - b.y);
  // Numbers that keep going up: anything else is not a measure number.
  for (let i = 1; i < nums.length; i++) if (nums[i].value <= nums[i - 1].value) return null;
  return nums;
}

/** Page and measure number (counted as read) of each system's first measure, from the first part. */
function systemStarts(xml) {
  const part = xml.match(/<part\s[^>]*>([\s\S]*?)<\/part>/);
  if (!part) return [];
  const out = [];
  let page = 0;
  let count = 0;
  let first = true;
  for (const mm of part[1].matchAll(/<measure\b([^>]*)>([\s\S]*?)<\/measure>/g)) {
    // A pickup measure is numbered 0 on the page.
    if (!(first && /implicit="yes"/.test(mm[1]))) count++;
    const print = mm[2].match(/<print\b[^>]*>/)?.[0] ?? '';
    const newPage = /new-page=["']yes["']/.test(print);
    if (newPage) page++;
    if (first || newPage || /new-system=["']yes["']/.test(print)) out.push({ page, measure: count });
    first = false;
  }
  return out;
}

/** Note the findings in the file, for the importer to list. */
export function recordChecks(xml, messages) {
  if (!messages.length) return xml;
  const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const fields = messages.map((m) => `<miscellaneous-field name="legato-check">${esc(m)}</miscellaneous-field>`).join('');
  if (/<\/miscellaneous>/.test(xml)) return xml.replace(/<\/miscellaneous>/, `${fields}</miscellaneous>`);
  if (/<\/identification>/.test(xml)) return xml.replace(/<\/identification>/, `<miscellaneous>${fields}</miscellaneous></identification>`);
  return xml.replace(/(<defaults\b|<credit\b|<part-list\b)/, `<identification><miscellaneous>${fields}</miscellaneous></identification>$1`);
}

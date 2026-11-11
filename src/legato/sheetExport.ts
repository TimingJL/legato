// Export the score as it looks: a PDF laid out on A4 pages, or one long image
// (PNG / JPG). The score is drawn off screen with abcjs, the way the page draws
// it, then turned into pictures.
//
// Pages break only between systems (a line of staves with its lyrics), never
// through one. The pages are pictures (300 dpi) rather than PDF text: the
// lyrics are Chinese, and a PDF would otherwise need a CJK font of several MB
// embedded to show them.
import abcjs from 'abcjs';
import { parseLegato, toAbc } from './format';
import { fixWrappedFields } from './abcFix';
import { centerLyrics } from './overlay';
import { t as tr } from '../i18n';


export interface SheetOptions {
  /** Voice indexes to print (a part); all when omitted. */
  voices?: number[];
  /** How big the music prints, 1 = normal (0.7–1.4). Bigger fits fewer measures a line. */
  size?: number;
  /** Measures in every line; omitted, the lines are filled as space allows. */
  perLine?: number | null;
}

// A4 in PDF points, and the margins around the music.
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const MARGIN_TOP = 40;
const MARGIN_BOTTOM = 48; // room for the page footer
const DPI = 300;
// Width the score is laid out at, in abcjs units. A4 fits it at about 57%:
// staves print a little smaller than a published choral score, with room for
// about four measures of choir-and-piano music a line.
const LAYOUT_WIDTH = 900;
// Pictures (PNG / JPG) are pages too, at a resolution phones handle easily.
const IMAGE_DPI = 200;

interface Drawn {
  svg: SVGSVGElement;
  host: HTMLElement;
  title: string;
  /** Vertical extent of the title block and of each system, in SVG units. */
  header: { top: number; bottom: number } | null;
  systems: { top: number; bottom: number }[];
  /** Where to cut between system i and i+1 (a slur or mark can reach into the next one). */
  cuts: number[];
  view: DOMRect;
}

/** Draw the score off screen and measure where each system sits. */
function draw(src: string, opts: SheetOptions): Drawn {
  const parsed = parseLegato(src);
  const score = parsed.score;
  const abc = opts.voices?.length ? toAbc(score, { voices: opts.voices }).abc : parsed.abc;

  // The page is always the same width, so a narrower layout prints bigger.
  const size = Math.min(1.4, Math.max(0.7, opts.size ?? 1));
  let width = Math.round(LAYOUT_WIDTH / size);
  const breaking = opts.perLine
    ? // One list of break points per section of the tune.
      { lineBreaks: [Array.from({ length: 2000 }, (_, i) => (i + 1) * opts.perLine! - 1)] as unknown as number[] }
    : { wrap: { minSpacing: 1.8, maxSpacing: 2.7, minSpacingLimit: 1.6, preferredMeasuresPerLine: 0 } };

  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;color:#000;background:#fff`;
  document.body.appendChild(host);
  const render = () => {
    host.style.width = `${width + 30}px`;
    abcjs.renderAbc(host, abc, {
      ...breaking,
      staffwidth: width,
      afterParsing: (tune) => {
        fixWrappedFields(tune, abc);
        return tune;
      },
      add_classes: true,
      visualTranspose: score.transpose,
      paddingtop: 8,
      paddingbottom: 8,
    });
  };
  render();
  // Too many measures for a line (a fixed count on dense music): abcjs draws past
  // the right edge. Lay it out wider instead; the page then shrinks it to fit.
  for (let tries = 0; tries < 2; tries++) {
    const drawn = host.querySelector('svg');
    if (!drawn) break;
    const box = drawn.getBBox();
    const w = Number(drawn.getAttribute('width')) || width + 30;
    if (box.x + box.width <= w + 1) break;
    width = Math.ceil(width * ((box.x + box.width + 24) / w));
    render();
  }
  const svg = host.querySelector('svg');
  if (!svg) {
    host.remove();
    throw new Error(tr("畫不出這份譜"));
  }
  centerLyrics(svg);

  // Everything drawn for system n carries the class abcjs-l<n>; the rest (title,
  // composer, tempo) is the header.
  const lines = new Map<number, { top: number; bottom: number }>();
  const boxes = new Map<number, { top: number; bottom: number }[]>(); // every element, per system
  let header: { top: number; bottom: number } | null = null;
  const grow = (box: { top: number; bottom: number } | null | undefined, b: DOMRect) =>
    box ? { top: Math.min(box.top, b.y), bottom: Math.max(box.bottom, b.y + b.height) } : { top: b.y, bottom: b.y + b.height };
  for (const el of svg.querySelectorAll<SVGGraphicsElement>('path, text, rect, line, polygon, circle, ellipse, use')) {
    const b = el.getBBox();
    if (!b.width && !b.height) continue;
    const owner = el.closest('[class*="abcjs-l"]');
    const n = owner?.getAttribute('class')?.match(/(?:^|\s)abcjs-l(\d+)/)?.[1];
    if (n === undefined) {
      if (el.closest('.abcjs-title, .abcjs-subtitle, .abcjs-composer, .abcjs-tempo, .abcjs-meta-top, .abcjs-text')) header = grow(header, b);
      else header = header ?? null;
      continue;
    }
    lines.set(Number(n), grow(lines.get(Number(n)), b));
    const list = boxes.get(Number(n)) ?? [];
    list.push({ top: b.y, bottom: b.y + b.height });
    boxes.set(Number(n), list);
  }
  const order = [...lines.keys()].sort((a, b) => a - b);
  const systems = order.map((n) => lines.get(n)!);
  // The staff lines of each system: the cut between two systems goes in the gap
  // between their contents, or, where something overlaps, just above the next
  // system's top staff (so a stray mark is trimmed rather than a staff cut).
  const staves = new Map<number, { top: number; bottom: number }>();
  for (const el of svg.querySelectorAll<SVGGraphicsElement>('.abcjs-staff')) {
    const n = el.getAttribute('class')?.match(/(?:^|\s)abcjs-l(\d+)/)?.[1];
    if (n !== undefined) staves.set(Number(n), grow(staves.get(Number(n)), el.getBBox()));
  }
  const cuts = order.slice(0, -1).map((n, i) => {
    const hereStaff = staves.get(n)?.bottom ?? systems[i].bottom;
    const nextStaff = staves.get(order[i + 1])?.top ?? systems[i + 1].top;
    // The lowest thing of this system above the next staff, and the highest
    // thing of the next system below this staff: the cut goes midway between.
    // (A stray mark reaching all the way into the other system is ignored.)
    const above = Math.max(hereStaff, ...(boxes.get(n) ?? []).map((b) => b.bottom).filter((y) => y < nextStaff));
    const below = Math.min(nextStaff, ...(boxes.get(order[i + 1]) ?? []).map((b) => b.top).filter((y) => y > hereStaff));
    return below > above ? (above + below) / 2 : Math.max(hereStaff + 2, nextStaff - 32);
  });
  // Things outside any system above the first one belong to the header too
  // (tempo marks are drawn without a class in some abcjs versions).
  if (systems.length) {
    const first = systems[0].top;
    for (const el of svg.querySelectorAll<SVGGraphicsElement>('text')) {
      if (el.closest('[class*="abcjs-l"]')) continue;
      const b = el.getBBox();
      if (b.y + b.height <= first) header = grow(header, b);
    }
  }
  // abcjs sets a viewBox only when drawing responsively; otherwise width/height are the units.
  const vb = svg.viewBox?.baseVal;
  const view =
    vb && vb.width
      ? new DOMRect(vb.x, vb.y, vb.width, vb.height)
      : new DOMRect(0, 0, Number(svg.getAttribute('width')) || svg.getBBox().width, Number(svg.getAttribute('height')) || svg.getBBox().height);
  return {
    svg,
    host,
    title: score.title || tr("樂譜"),
    header,
    systems,
    cuts,
    view,
  };
}

/** The drawing as SVG text without its size, made once and reused for every band. */
const markup = new WeakMap<Drawn, string>();
function svgText(d: Drawn): string {
  let xml = markup.get(d);
  if (!xml) {
    const copy = d.svg.cloneNode(true) as SVGSVGElement;
    for (const a of ['viewBox', 'width', 'height', 'class', 'style']) copy.removeAttribute(a);
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    xml = new XMLSerializer().serializeToString(copy);
    markup.set(d, xml);
  }
  return xml;
}

/** The band [top, bottom] of the drawing (SVG units), as an image `widthPx` wide. */
async function band(d: Drawn, top: number, bottom: number, widthPx: number): Promise<HTMLImageElement> {
  const h = bottom - top;
  const size = `viewBox="${d.view.x} ${top} ${d.view.width} ${h}" width="${widthPx}" height="${Math.max(1, Math.round((widthPx * h) / d.view.width))}" style="color:#000;background:#fff"`;
  const xml = svgText(d).replace(/^<svg\b/, `<svg ${size}`);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(tr("畫譜面圖片失敗")));
      img.src = url;
    });
    return img;
  } finally {
    // The image is decoded by now; the URL can go after this tick.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/**
 * Where to get the picture of a band from. At print resolution each band is
 * drawn on its own (the whole score at once would be too big a picture); for
 * the small preview the whole score is drawn once and the bands cut from it.
 */
function bandSource(d: Drawn, widthPx: number, whole: boolean) {
  let all: Promise<HTMLImageElement> | null = null;
  const fullTop = d.view.y;
  const fullBottom = d.view.y + d.view.height;
  return async (top: number, bottom: number) => {
    if (!whole) {
      const img = await band(d, top, bottom, widthPx);
      return { img, sx: 0, sy: 0, sw: img.width, sh: img.height };
    }
    all ??= band(d, fullTop, fullBottom, widthPx);
    const img = await all;
    const k = img.height / (fullBottom - fullTop);
    return { img, sx: 0, sy: (top - fullTop) * k, sw: img.width, sh: (bottom - top) * k };
  };
}

/** Split the systems into pages (first and last system of each), breaking only between systems. */
function paginate(d: Drawn, unitsPerPage: number): { first: number; last: number }[] {
  const pages: { first: number; last: number }[] = [];
  let i = 0;
  while (i < d.systems.length) {
    let j = i;
    // Always at least one system a page, even one taller than the page (it's shrunk to fit).
    while (j + 1 < d.systems.length && bandBottom(d, j + 1) - bandTop(d, i) <= unitsPerPage) j++;
    pages.push({ first: i, last: j });
    i = j + 1;
  }
  return pages;
}

const PAD = 6; // a little air at the very top and bottom of the music
/** Top of system i's band (the first one starts with the title block). */
const bandTop = (d: Drawn, i: number) =>
  i === 0 ? Math.min(d.header?.top ?? Infinity, d.systems[0].top) - PAD : d.cuts[i - 1];
const bandBottom = (d: Drawn, i: number) => (i === d.systems.length - 1 ? d.systems[i].bottom + PAD : d.cuts[i]);

/**
 * Each page as a picture (A4 at `dpi`), with its footer. Like a printed score,
 * a page that is mostly full spreads its systems down to the bottom margin;
 * a nearly empty last page keeps them together at the top.
 */
async function renderPages(
  d: Drawn,
  dpi: number,
  onProgress?: (text: string) => void,
): Promise<HTMLCanvasElement[]> {
  const pxPerPt = dpi / 72;
  const contentW = PAGE_W - 2 * MARGIN_X;
  const contentH = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;
  const pages = paginate(d, (contentH / contentW) * d.view.width);
  const pageW = Math.round(PAGE_W * pxPerPt);
  const pageH = Math.round(PAGE_H * pxPerPt);
  const out: HTMLCanvasElement[] = [];
  // Every page shows the music at the same width unless a band is shrunk to fit.
  const fullW = Math.round(contentW * pxPerPt);
  const source = bandSource(d, fullW, dpi <= 100);
  for (let p = 0; p < pages.length; p++) {
    onProgress?.(tr("產生第 {p0}／{length} 頁…", { p0: p + 1, length: pages.length }));
    const { first, last } = pages[p];
    const units = bandBottom(d, last) - bandTop(d, first);
    // Fit the width; a single system taller than the page shrinks to fit it.
    const scale = Math.min(contentW / d.view.width, contentH / units); // pt per SVG unit
    const w = d.view.width * scale;
    const used = units * scale;
    const count = last - first + 1;
    // Spread out, but only so far (about 1 cm more between systems): two tall
    // systems on a page shouldn't fly apart to its top and bottom edges.
    const spread = count > 1 && used / contentH > 0.6 ? Math.min(28, (contentH - used) / (count - 1)) : 0;

    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, pageW, pageH);
    let y = MARGIN_TOP;
    for (let i = first; i <= last; i++) {
      const top = bandTop(d, i);
      const bottom = bandBottom(d, i);
      const h = (bottom - top) * scale;
      const b = await source(top, bottom);
      ctx.drawImage(b.img, b.sx, b.sy, b.sw, b.sh, ((PAGE_W - w) / 2) * pxPerPt, y * pxPerPt, w * pxPerPt, h * pxPerPt);
      y += h + spread;
    }
    // Footer: the page number, and the title on later pages.
    if (pages.length > 1) {
      ctx.fillStyle = '#666';
      ctx.font = `${9 * pxPerPt}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
      const footY = (PAGE_H - 22) * pxPerPt;
      ctx.textAlign = 'center';
      ctx.fillText(`${p + 1} / ${pages.length}`, (PAGE_W / 2) * pxPerPt, footY);
      if (p > 0) {
        ctx.textAlign = 'left';
        ctx.fillText(d.title, MARGIN_X * pxPerPt, footY);
      }
    }
    out.push(canvas);
  }
  return out;
}

/** The score on A4 pages, as a PDF. */
export async function toPdf(src: string, opts: SheetOptions = {}, onProgress?: (text: string) => void): Promise<Blob> {
  onProgress?.(tr("排版中…"));
  const d = draw(src, opts);
  try {
    const pages = await renderPages(d, DPI, onProgress);
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    pdf.setProperties({ title: d.title, creator: 'Legato' });
    pages.forEach((canvas, p) => {
      if (p > 0) pdf.addPage('a4', 'portrait');
      // JPEG keeps a page of notes to a few hundred KB; at 300 dpi it prints sharp.
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.85), 'JPEG', 0, 0, PAGE_W, PAGE_H, undefined, 'FAST');
    });
    return pdf.output('blob');
  } finally {
    d.host.remove();
  }
}

/**
 * The score as pictures, one per A4 page (long scores are too tall for one
 * picture on a phone). One page: the picture itself; more: a ZIP of them.
 */
export async function toImages(
  src: string,
  type: 'image/png' | 'image/jpeg',
  opts: SheetOptions = {},
  onProgress?: (text: string) => void,
): Promise<{ blob: Blob; zipped: boolean; pages: number }> {
  onProgress?.(tr("排版中…"));
  const d = draw(src, opts);
  try {
    const pages = await renderPages(d, IMAGE_DPI, onProgress);
    const blobs = await Promise.all(
      pages.map(
        (c) =>
          new Promise<Blob>((resolve, reject) =>
            c.toBlob((b) => (b ? resolve(b) : reject(new Error(tr("產生圖片失敗")))), type, 0.92),
          ),
      ),
    );
    if (blobs.length === 1) return { blob: blobs[0], zipped: false, pages: 1 };
    const { zipSync } = await import('fflate');
    const ext = type === 'image/png' ? 'png' : 'jpg';
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i < blobs.length; i++) {
      const name = `${d.title.replace(/[\\/:*?"<>|]/g, '_')}-${String(i + 1).padStart(2, '0')}.${ext}`;
      // Pictures are compressed already: store them as they are.
      files[name] = new Uint8Array(await blobs[i].arrayBuffer());
    }
    const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: 0 }]])));
    return { blob: new Blob([zip as BlobPart], { type: 'application/zip' }), zipped: true, pages: blobs.length };
  } finally {
    d.host.remove();
  }
}

/** Small pictures of the pages, for previewing the layout before downloading. */
export async function previewPages(src: string, opts: SheetOptions = {}): Promise<string[]> {
  const d = draw(src, opts);
  try {
    const pages = await renderPages(d, 60);
    return pages.map((c) => c.toDataURL('image/jpeg', 0.85));
  } finally {
    d.host.remove();
  }
}

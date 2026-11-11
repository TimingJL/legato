// Draws the practice selection (blue band over whole measures) and the start
// caret (blue line before a note) into the rendered abcjs SVG, behind the notes.

const NS = 'http://www.w3.org/2000/svg';
const OVERLAY = 'legato-overlay';

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function box(el: SVGGraphicsElement): Box | null {
  try {
    const b = el.getBBox();
    if (!b.width && !b.height) return null;
    return { x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height };
  } catch {
    return null;
  }
}

function union(boxes: (Box | null)[]): Box | null {
  const list = boxes.filter((b): b is Box => !!b);
  if (!list.length) return null;
  return {
    x1: Math.min(...list.map((b) => b.x1)),
    y1: Math.min(...list.map((b) => b.y1)),
    x2: Math.max(...list.map((b) => b.x2)),
    y2: Math.max(...list.map((b) => b.y2)),
  };
}

const classNum = (el: Element, prefix: string) => {
  const m = el.getAttribute('class')?.match(new RegExp(`(?:^|\\s)abcjs-${prefix}(\\d+)`));
  return m ? Number(m[1]) : null;
};

/** Vertical extent of each system (line), from its staff lines. */
function systemExtents(svg: SVGSVGElement): Map<number, Box> {
  const byLine = new Map<number, (Box | null)[]>();
  for (const el of svg.querySelectorAll<SVGGraphicsElement>('.abcjs-staff')) {
    const l = classNum(el, 'l');
    if (l === null) continue;
    if (!byLine.has(l)) byLine.set(l, []);
    byLine.get(l)!.push(box(el));
  }
  const out = new Map<number, Box>();
  byLine.forEach((boxes, l) => {
    const u = union(boxes);
    if (u) out.set(l, u);
  });
  return out;
}

export function drawOverlay(
  container: HTMLElement,
  selection: { from: number; to: number } | null,
  caret: SVGGraphicsElement | null,
) {
  const svg = container.querySelector('svg');
  if (!svg) return;
  svg.querySelectorAll(`.${OVERLAY}`).forEach((e) => e.remove());
  const systems = systemExtents(svg);
  // Draw into the same group as the staff lines so coordinates match.
  const layer = (svg.querySelector('.abcjs-staff')?.parentNode as SVGElement | null) ?? svg;
  const pad = 6;

  if (selection) {
    // Group the selected measures' elements by system.
    const perLine = new Map<number, (Box | null)[]>();
    for (const el of svg.querySelectorAll<SVGGraphicsElement>('[class*="abcjs-mm"]')) {
      if (el.closest(`.${OVERLAY}`)) continue;
      const mm = classNum(el, 'mm');
      const l = classNum(el, 'l');
      if (mm === null || l === null) continue;
      const measure = mm + 1;
      if (measure < selection.from || measure > selection.to) continue;
      if (!perLine.has(l)) perLine.set(l, []);
      perLine.get(l)!.push(box(el));
    }
    perLine.forEach((boxes, l) => {
      const u = union(boxes);
      const sys = systems.get(l);
      if (!u || !sys) return;
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('class', `${OVERLAY} legato-selection`);
      r.setAttribute('x', String(u.x1 - pad));
      r.setAttribute('y', String(sys.y1 - pad * 2));
      r.setAttribute('width', String(u.x2 - u.x1 + pad * 2));
      r.setAttribute('height', String(sys.y2 - sys.y1 + pad * 4));
      r.setAttribute('rx', '4');
      layer.insertBefore(r, layer.firstChild);
    });
  }

  if (caret) {
    const b = box(caret);
    const l = classNum(caret, 'l');
    const sys = l !== null ? systems.get(l) : undefined;
    if (b && sys) {
      const line = document.createElementNS(NS, 'rect');
      line.setAttribute('class', `${OVERLAY} legato-caret`);
      line.setAttribute('x', String(b.x1 - 5));
      line.setAttribute('y', String(sys.y1 - pad * 2));
      line.setAttribute('width', '2.5');
      line.setAttribute('height', String(sys.y2 - sys.y1 + pad * 4));
      layer.appendChild(line);
    }
  }
}

/** A trailing hyphen or comma hangs off the syllable; it is not part of the word. */
const lyricHanger = /[-‐-‒–—―~,.;:!?、。，．！？'’"]+$/u;

/** Screen x of the sung letters, leaving a trailing hyphen or comma out of the center. */
function lyricBodyCenter(lyric: SVGTextElement, box: DOMRect): number {
  const line = (lyric.querySelector('tspan')?.textContent ?? lyric.textContent ?? '').replace(/\u00a0/g, '');
  const body = line.replace(lyricHanger, '');
  if (!body || body === line) return box.left + box.width / 2;
  const probe = lyric.cloneNode(false) as SVGTextElement;
  probe.textContent = body;
  probe.setAttribute('visibility', 'hidden');
  lyric.parentNode?.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  if (!width || width > box.width) return box.left + box.width / 2;
  return box.left + width / 2;
}

/**
 * The syllable the pointer is on. Neighboring characters overlap when notes sit
 * close together, and the one drawn later covers the other, so a hit test of
 * the painted glyph picks the wrong note. The syllable whose center is nearest
 * the pointer is the one that was meant.
 */
export function closestLyric(svg: SVGSVGElement, x: number, y: number): SVGTextElement | null {
  let best: SVGTextElement | null = null;
  let bestDx = Infinity;
  for (const el of svg.querySelectorAll<SVGTextElement>('.abcjs-lyric')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (y < r.top - 4 || y > r.bottom + 4) continue;
    const dx = Math.abs(x - (r.left + r.width / 2));
    if (dx > r.width / 2 + 8) continue;
    if (dx < bestDx) {
      bestDx = dx;
      best = el;
    }
  }
  return best;
}

/**
 * abcjs anchors a lyric on the left edge of its notehead. Move each syllable so
 * the character itself sits on the middle of that same notehead.
 */
export function centerLyrics(svg: SVGSVGElement) {
  for (const lyric of svg.querySelectorAll<SVGTextElement>('.abcjs-lyric')) {
    const head = lyric.closest('.abcjs-note')?.querySelector<SVGGraphicsElement>('.abcjs-notehead');
    if (!head) continue;
    const box = lyric.getBoundingClientRect();
    const headBox = head.getBoundingClientRect();
    if (!box.width || !headBox.width) continue;
    const scale = Math.abs(lyric.getScreenCTM()?.a ?? 1) || 1;
    const shift = (headBox.left + headBox.width / 2 - lyricBodyCenter(lyric, box)) / scale;
    if (Math.abs(shift) < 0.3) continue;
    const move = (el: Element) => {
      const at = el.getAttribute('x');
      if (at != null && at !== '') el.setAttribute('x', String(Number(at) + shift));
    };
    move(lyric);
    lyric.querySelectorAll('tspan').forEach(move);
  }
  if (document.fonts?.status !== 'loaded') {
    void document.fonts.ready.then(() => {
      if (svg.isConnected) centerLyrics(svg);
    });
  }
}

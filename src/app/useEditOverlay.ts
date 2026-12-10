// Paint the selected notes, and the faint note that adds a chord tone.
import { useEffect } from 'react';
import type { TuneObject } from 'abcjs';
import * as E from '../legato/edit';
import type { Pitch, Sel } from '../legato/edit';

export function useEditOverlay(opts: {
  scoreRef: { current: HTMLDivElement | null };
  tune: TuneObject | null;
  tuneRef: { current: TuneObject | null };
  editing: boolean;
  curSel: Sel | null;
  pickedLive: Sel[];
  pending: Sel | null;
  sheet: { lineMap: Parameters<typeof E.srcToAbc>[0] };
  setSelEls: (els: Element[]) => void;
  scrolledFor: { current: string };
  selDrums: boolean;
  noteClicked: { current: boolean };
  chordRef: { current: { pitches: Pitch[]; name: (step: number) => string; add: (step: number) => void } };
}) {
  const {
    scoreRef, tune, tuneRef, editing, curSel, pickedLive, pending, sheet, setSelEls, scrolledFor,
    selDrums, noteClicked, chordRef,
  } = opts;
  // Mark the selected note on the staff.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    root
      .querySelectorAll('.legato-editsel, .legato-pending, .legato-editafter')
      .forEach((el) => el.classList.remove('legato-editsel', 'legato-pending', 'legato-editafter'));
    const shown = tuneRef.current;
    if (pickedLive.length && shown) {
      const all: Element[] = [];
      for (const s of pickedLive) {
        const c = E.srcToAbc(sheet.lineMap, s.at);
        if (c === null) continue;
        const el = shown.getElementFromChar(c) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
        for (const x of el?.abselem?.elemset ?? []) {
          x.classList.add('legato-editsel');
          all.push(x);
        }
      }
      setSelEls(all);
      return;
    }
    if (!editing || !curSel || !shown) {
      setSelEls([]);
      return;
    }
    const c = E.srcToAbc(sheet.lineMap, curSel.at);
    if (c === null) {
      setSelEls([]);
      return;
    }
    const el = shown.getElementFromChar(c) as unknown as { abselem?: { elemset?: SVGElement[] } } | null;
    const set = el?.abselem?.elemset ?? [];
    setSelEls(curSel.after ? [] : set);
    const isPending = pending?.voice === curSel.voice && pending.at === curSel.at;
    const cls = isPending ? 'legato-pending' : curSel.after ? 'legato-editafter' : 'legato-editsel';
    set.forEach((x) => x.classList.add(cls));
    // Keep the note visible below the sticky toolbar, scrolling only the score pane,
    // only when the selection moved to another note, and only as needed.
    const first = set[0] as Element | undefined;
    const pane = root.closest('.score-pane');
    const bar = pane?.querySelector('.score-bar');
    const key = `${curSel.voice}:${curSel.at}:${curSel.after ? 1 : 0}`;
    const moved = key !== scrolledFor.current;
    scrolledFor.current = key;
    if (moved && first?.isConnected && pane && bar) {
      const r = first.getBoundingClientRect();
      const top = bar.getBoundingClientRect().bottom + 12;
      const bottom = pane.getBoundingClientRect().bottom - 24;
      if (r.top < top) pane.scrollBy({ top: r.top - top, behavior: 'smooth' });
      else if (r.bottom > bottom) pane.scrollBy({ top: r.bottom - bottom, behavior: 'smooth' });
    }
  }, [tune, editing, curSel?.at, curSel?.voice, curSel?.after, pending, sheet.lineMap, pickedLive]);

  // Hovering above or below the selected note shows a faint note there, drawn on
  // the staff with ledger lines; clicking it adds that note to the chord (mouse
  // only: touch screens have no hover).
  useEffect(() => {
    const root = scoreRef.current;
    if (!root || !editing || !curSel || curSel.after || selDrums) return;
    const NS = 'http://www.w3.org/2000/svg';
    const STEP = 3.875; // one line-or-space in abcjs's SVG units
    let ghost: SVGGElement | null = null;
    let target: number | null = null;
    const hide = () => {
      target = null;
      ghost?.remove();
      ghost = null;
      root.classList.remove('chord-hover');
    };
    const heads = () =>
      [...root.querySelectorAll<SVGGraphicsElement>('.legato-editsel')].flatMap((g) =>
        g.matches('.abcjs-notehead') ? [g] : [...g.querySelectorAll<SVGGraphicsElement>('.abcjs-notehead')],
      );
    const onMove = (e: MouseEvent) => {
      // The words sit under the note. Hovering them is about selecting that note,
      // not about adding a chord tone on the staff.
      if ((e.target as Element | null)?.closest?.('.abcjs-lyric')) return hide();
      const hs = heads();
      const pitches = chordRef.current.pitches;
      const svg = hs[0]?.ownerSVGElement;
      const ctm = svg?.getScreenCTM();
      if (!hs.length || !pitches.length || !svg || !ctm || e.buttons) return hide();
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const boxes = hs.map((h) => h.getBBox());
      const left = Math.min(...boxes.map((b) => b.x));
      const right = Math.max(...boxes.map((b) => b.x + b.width));
      if (pt.x < left - 4 || pt.x > right + 4) return hide();
      // The lowest head is pitches[0]; count steps up from it.
      const lowIdx = boxes.reduce((a, b, i) => (b.y > boxes[a].y ? i : a), 0);
      const low = boxes[lowIdx];
      const lowEl = hs[lowIdx];
      const lowY = low.y + low.height / 2;
      const k = Math.round((lowY - pt.y) / STEP);
      if (Math.abs(k) > 14) return hide(); // stay near this staff
      const d = pitches[0].d + k;
      if (pitches.some((p) => p.d === d)) return hide();
      if (target === d && ghost) return;
      hide();
      target = d;
      root.classList.add('chord-hover');
      const y = lowY - k * STEP;

      // The staff this note sits on: of this system's staves, the nearest one.
      const line = hs[0].closest('[class*="abcjs-l"]')?.getAttribute('class')?.match(/abcjs-l(\d+)/)?.[1];
      const staves = [...svg.querySelectorAll<SVGGraphicsElement>(`.abcjs-staff${line ? `.abcjs-l${line}` : ''}`)].map((s) => s.getBBox());
      const dist = (b: DOMRect) => (lowY < b.y ? b.y - lowY : lowY > b.y + b.height ? lowY - b.y - b.height : 0);
      const staff = staves.sort((a, b) => dist(a) - dist(b))[0];

      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'chord-ghost');
      if (staff) {
        const top = staff.y;
        const bottom = staff.y + staff.height;
        const ledgers: number[] = [];
        for (let ly = top - 2 * STEP; ly >= y - STEP / 2; ly -= 2 * STEP) ledgers.push(ly);
        for (let ly = bottom + 2 * STEP; ly <= y + STEP / 2; ly += 2 * STEP) ledgers.push(ly);
        for (const ly of ledgers) {
          const l = document.createElementNS(NS, 'line');
          l.setAttribute('x1', String(low.x - 3));
          l.setAttribute('x2', String(low.x + low.width + 3));
          l.setAttribute('y1', String(ly));
          l.setAttribute('y2', String(ly));
          l.setAttribute('class', 'chord-ghost-ledger');
          g.appendChild(l);
        }
      }
      const head = lowEl.cloneNode(true) as SVGGraphicsElement;
      head.removeAttribute('class');
      head.setAttribute('class', 'chord-ghost-head');
      head.setAttribute('transform', `translate(0 ${y - lowY})`);
      g.appendChild(head);
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', String(right + 5));
      label.setAttribute('y', String(y + 3));
      label.setAttribute('class', 'chord-ghost-label');
      label.textContent = `＋ ${chordRef.current.name(d)}`;
      g.appendChild(label);
      (lowEl.parentNode?.parentNode ?? svg).appendChild(g);
      ghost = g;
    };
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('.abcjs-lyric')) return;
      // Only a click on the faint note itself adds it. Anywhere else, including
      // another note in the same column, must still select that note.
      if (target === null || e.button !== 0 || !(e.target as Element | null)?.closest?.('.chord-ghost')) return;
      e.preventDefault();
      e.stopPropagation();
      const d = target;
      hide();
      noteClicked.current = true; // not a click on empty space
      chordRef.current.add(d);
    };
    root.addEventListener('mousemove', onMove);
    root.addEventListener('mouseleave', hide);
    root.addEventListener('mousedown', onDown, true);
    const pane = root.closest('.score-pane');
    pane?.addEventListener('scroll', hide);
    return () => {
      root.removeEventListener('mousemove', onMove);
      root.removeEventListener('mouseleave', hide);
      root.removeEventListener('mousedown', onDown, true);
      pane?.removeEventListener('scroll', hide);
      hide();
    };
  }, [tune, editing, curSel?.at, curSel?.voice, curSel?.after, selDrums]);
}

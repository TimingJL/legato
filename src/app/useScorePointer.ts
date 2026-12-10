// Press, click empty space, and drag a box across the score.
import { useEffect, useRef } from 'react';
import type { TuneObject } from 'abcjs';
import * as E from '../legato/edit';
import type { Env, Sel } from '../legato/edit';

export function useScorePointer(opts: {
  scoreRef: { current: HTMLDivElement | null };
  tune: TuneObject | null;
  tuneRef: { current: TuneObject | null };
  editing: boolean;
  noteClicked: { current: boolean };
  marqueeRef: { current: boolean };
  pressRef: { current: { x: number; y: number; moved: boolean } | null };
  touchAt: { current: number };
  range: { from: number; to: number } | null;
  extendNext: boolean;
  caret: { measure: number } | null;
  curSel: Sel | null;
  picked: Sel[];
  setRange: (range: { from: number; to: number } | null) => void;
  setCaret: (caret: null) => void;
  setSel: (sel: Sel | null) => void;
  setPicked: (picked: Sel[]) => void;
  setExtendNext: (extend: boolean) => void;
  clearSelection: () => void;
  loopRef: { current: { rangeWhole: { from: number; to: number } | null; loop: boolean } };
  env: Env;
  sheet: { lineMap: Env['parsed']['lineMap'] };
}) {
  const {
    scoreRef, tune, tuneRef, editing, noteClicked, marqueeRef, pressRef, touchAt, range, extendNext,
    caret, curSel, picked, setRange, setCaret, setSel, setPicked, setExtendNext, clearSelection,
    loopRef, env, sheet,
  } = opts;
  // Screen movement of the current press. abcjs's own drag distance is not usable
  // (a click on a lyric looks like a long drag), so pitch changes only follow this.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pressRef.current = { x: e.clientX, y: e.clientY, moved: false };
    };
    const move = (e: PointerEvent) => {
      const p = pressRef.current;
      if (!p || p.moved) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) p.moved = true;
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    return () => {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
    };
  }, [tune]);

  // A click on the score's empty space (not on a note) lets go of everything:
  // the range, the start point, and the note being edited.
  const emptyClickRef = useRef<() => void>(() => {});
  emptyClickRef.current = () => {
    if (range || extendNext) {
      clearSelection();
      loopRef.current = { ...loopRef.current, rangeWhole: null };
    }
    if (caret) setCaret(null);
    if (curSel) setSel(null);
    if (picked.length) setPicked([]);
  };
  useEffect(() => {
    const onClick = (me: MouseEvent) => {
      if (me.shiftKey || me.button !== 0) return;
      if (!(me.target as Element | null)?.closest?.('.score-pane')) return;
      // abcjs picks the note nearest the pointer, so the target alone can't tell:
      // it reports note clicks (on mouseup) before the click event.
      if (noteClicked.current || marqueeRef.current) {
        marqueeRef.current = false;
        return;
      }
      const t = me.target as Element | null;
      if (t?.closest('button, a, input, select, textarea, .abcjs-voice-name, .zoom, .chord-ghost, .score-bar, [role="toolbar"]')) return;
      // Don't undo a text selection drag (e.g. copying lyrics).
      if (window.getSelection()?.toString()) return;
      emptyClickRef.current();
    };
    const onDown = () => (noteClicked.current = false);
    const markTouch = () => {
      touchAt.current = performance.now();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick);
    window.addEventListener('touchend', markTouch, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick);
      window.removeEventListener('touchend', markTouch, true);
    };
  }, []);

  // Drag a box across the score. A plain drag selects the measures it covers.
  // Command (Mac) or Ctrl (Windows) selects only the notes inside the box.
  // Shift is left alone so Shift+click can still extend a measure range.
  // While editing, a sideways drag still selects measures. Command or Ctrl
  // selects the notes inside the box. A vertical drag on a note changes its pitch.
  const envRef = useRef(env);
  envRef.current = env;
  const lineMapRef = useRef(sheet.lineMap);
  lineMapRef.current = sheet.lineMap;
  useEffect(() => {
    const root = scoreRef.current;
    const pane = root?.closest<HTMLElement>('.score-pane');
    if (!root || !pane) return;
    let origin: { x: number; y: number; notes: boolean; pitch: boolean; touch: boolean } | null = null;
    let band: HTMLDivElement | null = null;
    let dragged = false;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.shiftKey) return;
      const t = e.target as Element | null;
      if (!t || !pane.contains(t)) return;
      if (t.closest('button, a, input, select, textarea, .score-bar, .zoom, .abcjs-voice-name, .note-pop')) return;
      const box = pane.getBoundingClientRect();
      if (e.clientX > box.left + pane.clientWidth || e.clientY > box.top + pane.clientHeight) return;
      const command = e.metaKey || e.ctrlKey;
      const onNote = !!t.closest('.abcjs-note, .abcjs-lyric');
      origin = {
        x: e.clientX,
        y: e.clientY,
        notes: command,
        pitch: editing && onNote && !command,
        touch: e.pointerType === 'touch',
      };
      dragged = false;
    };
    const onMove = (e: PointerEvent) => {
      if (!origin) return;
      const w = Math.abs(e.clientX - origin.x);
      const h = Math.abs(e.clientY - origin.y);
      // Straight up or down on a note changes its pitch. A sideways drag is a box.
      // Wait until the drag is clearly sideways, so a small dip at the start
      // does not give up on the box.
      if (origin.pitch) {
        if (!(w >= 8 && w > h)) return;
        origin.pitch = false;
        root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
      }
      if (!dragged && w + h < (origin.touch ? 28 : 8)) return;
      dragged = true;
      marqueeRef.current = true;
      e.preventDefault();
      if (!band) {
        band = document.createElement('div');
        band.className = 'marquee';
        document.body.appendChild(band);
      }
      band.style.left = `${Math.min(origin.x, e.clientX)}px`;
      band.style.top = `${Math.min(origin.y, e.clientY)}px`;
      band.style.width = `${w}px`;
      band.style.height = `${h}px`;
    };
    const finish = (e: PointerEvent) => {
      if (!origin) return;
      const start = origin;
      origin = null;
      band?.remove();
      band = null;
      if (!dragged) return;
      const x1 = Math.min(start.x, e.clientX);
      const y1 = Math.min(start.y, e.clientY);
      const x2 = Math.max(start.x, e.clientX);
      const y2 = Math.max(start.y, e.clientY);
      const hits = (el: SVGGraphicsElement) => {
        const b = el.getBoundingClientRect();
        if (!b.width && !b.height) return false;
        return !(b.right < x1 || b.left > x2 || b.bottom < y1 || b.top > y2);
      };
      if (start.notes) {
        root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
        const list = (tuneRef.current as unknown as {
          getSelectableArray?: () => { svgEl: Element; absEl?: { abcelem?: { startChar?: number } } }[];
        } | null)?.getSelectableArray?.();
        const sels: E.Sel[] = [];
        const seen = new Set<string>();
        for (const el of root.querySelectorAll<SVGGraphicsElement>('.abcjs-note')) {
          if (!hits(el)) continue;
          const found = list?.[Number(el.getAttribute('data-index'))];
          if (!found || found.svgEl !== el) continue;
          const startChar = found.absEl?.abcelem?.startChar;
          if (typeof startChar !== 'number') continue;
          const hit = E.abcToSrc(lineMapRef.current, startChar);
          if (!hit) continue;
          const kind = E.kindOf(envRef.current, hit);
          if (kind !== 'note' && kind !== 'chord') continue;
          const key = `${hit.voice}:${hit.at}`;
          if (seen.has(key)) continue;
          seen.add(key);
          sels.push(hit);
        }
        if (sels.length) {
          setPicked(sels);
          setRange(null);
          setCaret(null);
          setSel(null);
          setExtendNext(false);
          loopRef.current = { ...loopRef.current, rangeWhole: null };
        }
      } else {
        let from = Infinity;
        let to = -Infinity;
        const byLine = new Map<number, { min: number; max: number }>();
        // A measure counts when something of it has its middle inside the box.
        // Only grazing an edge does not: the parts the line above hangs down
        // (low notes, lyrics) would pull in measures from that line. Bar lines and
        // bar numbers are skipped: abcjs files the line and the number at the
        // start of measure 10 under measure 9.
        const centred = (el: SVGGraphicsElement) => {
          const b = el.getBoundingClientRect();
          if (!b.width && !b.height) return false;
          const cx = (b.left + b.right) / 2;
          const cy = (b.top + b.bottom) / 2;
          return cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2;
        };
        for (const el of root.querySelectorAll<SVGGraphicsElement>('[class*="abcjs-mm"]')) {
          if (el.matches('.abcjs-bar, .abcjs-bar-number')) continue;
          if (!centred(el)) continue;
          const cls = el.getAttribute('class') ?? '';
          const m = cls.match(/(?:^|\s)abcjs-mm(\d+)/);
          if (!m) continue;
          const n = Number(m[1]) + 1;
          from = Math.min(from, n);
          to = Math.max(to, n);
          const line = Number(cls.match(/(?:^|\s)abcjs-l(\d+)/)?.[1] ?? 0);
          const span = byLine.get(line) ?? { min: n, max: n };
          byLine.set(line, { min: Math.min(span.min, n), max: Math.max(span.max, n) });
        }
        // Across several lines, read it like text: from the measure where the drag
        // started (on the top line) to where it ended (on the bottom line), not the
        // column the box happens to cover.
        if (byLine.size > 1) {
          const lines = [...byLine.keys()].sort((a, b) => a - b);
          const top = byLine.get(lines[0])!;
          const bottom = byLine.get(lines[lines.length - 1])!;
          const upper = start.y <= e.clientY ? start : { x: e.clientX, y: e.clientY };
          const lower = upper === start ? { x: e.clientX, y: e.clientY } : start;
          from = upper.x <= lower.x ? top.min : top.max;
          to = lower.x >= upper.x ? bottom.max : bottom.min;
        }
        if (from <= to) {
          root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
          setPicked([]);
          setRange({ from, to });
          setCaret(null);
          setSel(null);
          setExtendNext(false);
        }
      }
      window.setTimeout(() => {
        marqueeRef.current = false;
      }, 80);
    };
    pane.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    return () => {
      band?.remove();
      pane.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
    };
  }, [editing, tune]);
}

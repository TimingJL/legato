// Draw the score with abcjs, and follow the pane width when lines fit the screen.
import { useEffect } from 'react';
import abcjs, { type ClickListener, type TuneObject } from 'abcjs';
import { fixWrappedFields } from '../legato/abcFix';
import { centerLyrics, closestLyric } from '../legato/overlay';
import { breaksEvery, DEFAULT_STAFFWIDTH, type Layout } from './preferences';

export function useScoreDraw(opts: {
  scoreRef: { current: HTMLDivElement | null };
  tuneRef: { current: TuneObject | null };
  sheet: { abc: string; empty: boolean };
  layout: Layout;
  editing: boolean;
  fitWidth: number;
  setFitWidth: (width: number) => void;
  zoom: number;
  transpose: number;
  setTune: (tune: TuneObject | null) => void;
  touchAt: { current: number };
  noteClicked: { current: boolean };
  marqueeRef: { current: boolean };
  pressRef: { current: { moved: boolean } | null };
  clickRef: {
    current: (c: { whole: number; measure: number; startChar: number; shift: boolean; dragStep: number }) => void;
  };
}) {
  const {
    scoreRef, tuneRef, sheet, layout, editing, fitWidth, setFitWidth, zoom, transpose, setTune,
    touchAt, noteClicked, marqueeRef, pressRef, clickRef,
  } = opts;
  // Render the score.
  useEffect(() => {
    const root = scoreRef.current;
    if (!root) return;
    if (sheet.empty) {
      root.replaceChildren();
      tuneRef.current = null;
      setTune(null);
      return;
    }
    // "Fit the screen": abcjs picks the line breaks for a line as wide as the pane
    // (zoom changes that width). Otherwise the layout is fixed and zoom just scales
    // the whole picture (see the .score width below).
    const lines =
      layout === 'auto'
        ? { wrap: { minSpacing: 1.8, maxSpacing: 2.7, minSpacingLimit: 1.6, preferredMeasuresPerLine: 0 } }
        : typeof layout === 'number'
          ? // One list of break points per section of the tune.
            { lineBreaks: [breaksEvery(layout)] as unknown as number[] }
          : {};
    const reflowed =
      layout === 'source' ? {} : {
            afterParsing: (tune: TuneObject) => {
              fixWrappedFields(tune, sheet.abc);
              return tune;
            },
          };
    const render = (staffwidth: number) => abcjs.renderAbc(root, sheet.abc, {
      ...lines,
      ...reflowed,
      staffwidth,
      responsive: 'resize',
      add_classes: true,
      visualTranspose: transpose,
      paddingtop: 8,
      paddingbottom: 8,
      // abcjs's own click highlight is replaced by our caret and selection.
      selectionColor: 'currentColor',
      // While editing, notes can be dragged up and down; abcjs reports how far on release.
      dragging: editing,
      // abcjs passes the mouse event as a 6th argument its typings leave out.
      clickListener: ((el: unknown, _tune: number, classes: string, _analysis: unknown, drag: unknown, ev?: MouseEvent) => {
        if (ev?.type === 'mouseup' && performance.now() - touchAt.current < 800) {
          noteClicked.current = true;
          return;
        }
        if (marqueeRef.current) {
          root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
          noteClicked.current = true;
          return;
        }
        const abc = el as unknown as { currentTrackWholeNotes?: number | number[]; startChar?: number };
        // Only a mouse drag that really moved the pointer changes the pitch.
        // On touch screens the same gesture scrolls the page. A click on the
        // words reports a bogus distance, so it must not count as a drag either.
        let step = (drag as { step?: number } | undefined)?.step ?? 0;
        // Command (Mac) or Ctrl (Windows) belongs to the note box, not a pitch drag.
        if (ev instanceof MouseEvent && (ev.metaKey || ev.ctrlKey)) {
          if (step) root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          step = 0;
        }
        const dragged = step !== 0 && ev instanceof MouseEvent && ev.type === 'mouseup' && pressRef.current?.moved;
        if (!dragged) {
          if (step) root.querySelectorAll('[selectable][transform]').forEach((x) => x.removeAttribute('transform'));
          step = 0;
        }
        root.querySelector('svg')?.classList.remove('abcjs-dragging-in-progress');
        // A click on the words: overlapping syllables would otherwise select whichever
        // character was painted last. A drag still belongs to the note that was grabbed.
        let chosen = abc;
        let noteClasses = classes;
        const svg = root.querySelector('svg');
        const lyric = step || !(ev instanceof MouseEvent) || !svg ? null : closestLyric(svg, ev.clientX, ev.clientY);
        const lyricNote = lyric?.closest('.abcjs-note');
        if (lyricNote) {
          const index = Number(lyricNote.getAttribute('data-index'));
          const list = (tuneRef.current as unknown as { getSelectableArray?: () => { svgEl: Element; absEl?: { abcelem?: typeof abc } }[] } | null)?.getSelectableArray?.();
          const found = list?.[index];
          if (found && found.svgEl === lyricNote && found.absEl?.abcelem) {
            chosen = found.absEl.abcelem;
            noteClasses = lyricNote.getAttribute('class') ?? classes;
          }
        }
        // With repeats a note has several positions; use the first one.
        const whole = Array.isArray(chosen.currentTrackWholeNotes) ? chosen.currentTrackWholeNotes[0] : chosen.currentTrackWholeNotes;
        const mm = noteClasses.match(/abcjs-mm(\d+)/);
        if (typeof whole !== 'number' || !mm) return;
        const shift = !!ev?.shiftKey;
        noteClicked.current = true;
        clickRef.current({ whole, measure: Number(mm[1]) + 1, startChar: chosen.startChar ?? -1, shift, dragStep: step });
      }) as unknown as ClickListener,
    });
    let width = layout === 'auto' ? fitWidth : DEFAULT_STAFFWIDTH;
    let [t] = render(width);
    // abcjs doesn't squeeze a line that holds more than fits (e.g. 7 dense measures
    // on one line): the overflow is drawn past the right edge and clipped. Widen the
    // page by however much the content needs and draw again (re-layout can shift
    // things a little, so check again, a few times at most); the zoom then scales
    // the whole page to the pane. There is no upper limit: any score fits.
    for (let tries = 0; tries < 2; tries++) {
      const svg = root.querySelector('svg');
      const view = svg?.viewBox?.baseVal;
      if (!svg || !view?.width) break;
      const box = svg.getBBox();
      const right = box.x + box.width;
      if (right <= view.width + 1) break;
      width = Math.ceil(width * ((right + 24) / view.width));
      [t] = render(width);
    }
    // abcjs spreads notes to fill the line, so something (a last lyric syllable, a
    // closing bar line) can still stick out a little. Grow the drawing's visible area
    // to cover everything, and keep abcjs's aspect-ratio box in step with it.
    const svg = root.querySelector('svg');
    const view = svg?.viewBox?.baseVal;
    if (svg && view?.width) {
      const box = svg.getBBox();
      const x = Math.min(view.x, box.x - 4);
      const y = Math.min(view.y, box.y - 4);
      const w = Math.max(view.x + view.width, box.x + box.width + 6) - x;
      const h = Math.max(view.y + view.height, box.y + box.height + 6) - y;
      if (x < view.x || y < view.y || w > view.width + 0.5 || h > view.height + 0.5) {
        svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
        const host = svg.parentElement;
        if (host?.classList.contains('abcjs-container')) host.style.paddingBottom = `${(h / w) * 100}%`;
      }
    }
    // Dragging makes abcjs focus notes and move them with the arrow keys itself;
    // the arrow keys already have their own meaning here.
    root.querySelectorAll('[selectable][tabindex]').forEach((x) => x.removeAttribute('tabindex'));
    // setUpAudio annotates each note with its position, which makes click-to-play work.
    t.setUpAudio({});
    const drawn = root.querySelector('svg');
    if (drawn) centerLyrics(drawn);
    tuneRef.current = t;
    setTune(t);
  }, [sheet.abc, sheet.empty, transpose, editing, layout, fitWidth]);

  // "Fit the screen": follow the pane's width (and the zoom) to know how wide a line is.
  useEffect(() => {
    const box = scoreRef.current?.parentElement;
    if (layout !== 'auto' || !box) return;
    const measure = () => {
      // abcjs adds 15 units of padding on each side; steps of 16 avoid redrawing for tiny changes.
      const w = Math.max(300, Math.round((box.clientWidth / zoom - 30) / 16) * 16);
      setFitWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [layout, zoom]);
}

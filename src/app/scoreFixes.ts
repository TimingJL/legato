// Jump to a reminder, and the repairs that can be done without the original page.
import { t as tr } from '../i18n';
import * as E from '../legato/edit';
import type { Env, Sel } from '../legato/edit';
import { parseLegato } from '../legato/format';
import { notePlace } from '../legato/notePlace';
import { recheck } from '../legato/recheck';
import { deleteMeasures } from '../legato/splice';
import { checkScore } from '../legato/validate';
import { dropHeaderNote, isBeatNote } from './headerNotes';
import { closeDialog, toast } from './uiStore';

export function scoreFixes(opts: {
  apply: (edit: { src: string; sel: Sel | null } | null, sound?: boolean | Sel, keepPending?: boolean) => void;
  src: string;
  sel: Sel | null;
  history: { record: (step: { src: string; sel: Sel | null }) => void };
  setSrc: (next: string) => void;
  setSel: (sel: Sel | null) => void;
  setCaret: (caret: null) => void;
  setExtendNext: (extend: boolean) => void;
  setRange: (range: { from: number; to: number } | null) => void;
  setPausedAt: (at: number | null) => void;
  score: Env['parsed']['score'];
  notes: string[];
  env: Env;
  starts: number[];
  activeRange: { from: number; to: number } | null;
  playing: boolean;
  halt: (keepLit?: boolean) => void;
  loopRef: { current: { rangeWhole: { from: number; to: number } | null } };
  scoreRef: { current: HTMLDivElement | null };
  partVoicesRef: { current: number[] | null };
  scrollToEls: (els: Element[], onlyIfNeeded: boolean) => boolean;
}) {
  const {
    apply, src, sel, history, setSrc, setSel, setCaret, setExtendNext, setRange,
    setPausedAt, score, notes, env, starts, activeRange, playing, halt, loopRef, scoreRef, partVoicesRef,
    scrollToEls,
  } = opts;
  /**
   * A reminder points at measures (and maybe parts): select those measures, as
   * a range ready to loop, scroll there, and flash the notes it is about.
   */
  const goToNote = (text: string, delay = 60) => {
    const place = notePlace(text, score.voices.map((v) => v.name));
    if (!place) return;
    const from = Math.min(place.from, starts.length - 1);
    const to = Math.min(Math.max(place.to, from), starts.length - 1);
    closeDialog('notes');
    setCaret(null);
    setExtendNext(false);
    setRange({ from, to });
    loopRef.current = { ...loopRef.current, rangeWhole: { from: starts[from - 1], to: starts[to] } };
    // After the dialog closes and the range is drawn.
    window.setTimeout(() => {
      const svg = scoreRef.current?.querySelector('svg');
      if (!svg) return;
      const listed = partVoicesRef.current;
      const shown = (vi: number) => (listed ? listed.indexOf(vi) : vi);
      const staffs = place.voices.map(shown).filter((v) => v >= 0);
      const inRange = (el: Element) => {
        const mm = Number(el.getAttribute('class')?.match(/(?:^|\s)abcjs-mm(\d+)/)?.[1] ?? -1) + 1;
        return mm >= from && mm <= to;
      };
      const all = [...svg.querySelectorAll('.abcjs-note, .abcjs-rest')].filter(inRange);
      const named = all.filter((el) => staffs.some((v) => el.classList.contains(`abcjs-v${v}`)));
      const lit = named.length ? named : all;
      if (!lit.length) return;
      scrollToEls(lit, false);
      lit.forEach((el) => el.classList.remove('legato-flash'));
      void (lit[0] as SVGElement).getBoundingClientRect(); // restart the animation
      lit.forEach((el) => el.classList.add('legato-flash'));
      window.setTimeout(() => lit.forEach((el) => el.classList.remove('legato-flash')), 2600);
    }, delay);
  };

  /**
   * Every "wrong number of beats" reminder at once, as one change (one undo).
   * Reminders of other kinds need a look at the original, so they stay.
   */
  const fixAllNotes = () => {
    const names = score.voices.map((v) => v.name);
    let next = src;
    const done = new Set<string>();
    for (const text of notes.filter(isBeatNote)) {
      const place = notePlace(text, names);
      const voice = place?.voices[0];
      if (!place || voice === undefined) continue;
      const parsedNext = parseLegato(next);
      const edit = E.fitMeasureLength({ src: next, parsed: parsedNext, ctx: E.contextOf(parsedNext) }, voice, place.from);
      done.add(text); // fixed now, or already fine
      if (edit) next = edit.src;
    }
    if (!done.size) return;
    const still = new Set(checkScore(next).map((i) => i.message));
    next = dropHeaderNote(next, (line) => !done.has(line) && (!/^Music Line:/.test(line) || still.has(line)));
    apply({ src: next, sel: null });
    closeDialog('notes');
    toast(
      tr("已把 {n} 個拍數不對的小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", { n: done.size }),
    );
  };

  /** Apply the import rules again to this score as it is (no re-import), as one undoable change. */
  const recheckScore = () => {
    const r = recheck(src);
    closeDialog('notes');
    const fixed = [
      r.triplets ? tr("{n} 個被讀壞的三連音", { n: r.triplets }) : '',
      r.measures ? tr("{n} 個小節的拍數", { n: r.measures }) : '',
      r.dynamics ? tr("{n} 個重複的記號", { n: r.dynamics }) : '',
      r.hairpins ? tr("{n} 個漸強漸弱", { n: r.hairpins }) : '',
      r.trills ? tr("{n} 個人聲聲部的顫音（tr）", { n: r.trills }) : '',
    ].filter(Boolean);
    if (r.src !== src) apply({ src: r.src, sel: null });
    toast(
      (fixed.length ? tr("已修正 {list}", { list: fixed.join('、') }) : tr("沒有可以自動修正的地方")) +
        (r.left ? tr("；還有 {n} 個地方要對照原譜，列在提醒裡", { n: r.left }) : tr("；沒有其他提醒了")) +
        (r.src !== src ? tr("（按 ⌘Z / Ctrl+Z 可以復原）") : ''),
    );
  };

  /** "Measure 116 has 4⅓ beats": reshape that measure to fit, drop the reminder, and show it. */
  const fixNote = (text: string) => {
    const place = notePlace(text, score.voices.map((v) => v.name));
    const voice = place?.voices[0];
    if (!place || voice === undefined) return;
    const edit = E.fitMeasureLength(env, voice, place.from);
    if (!edit) {
      toast(tr("這一小節的拍數已經對了"));
      return;
    }
    // Drop this reminder, and the parser's own warnings the fix made go away.
    const still = new Set(checkScore(edit.src).map((i) => i.message));
    const next = dropHeaderNote(edit.src, (line) => line !== text && (!/^Music Line:/.test(line) || still.has(line)));
    apply({ src: next, sel: null });
    toast(
      tr("已把 {voice} 第 {measure} 小節調整成剛好一小節，請對照原譜（按 ⌘Z / Ctrl+Z 可以復原）", {
        voice: score.voices[voice].name,
        measure: place.from,
      }),
    );
    goToNote(text, 400);
  };

  const cutMeasures = () => {
    if (!activeRange) return;
    const result = deleteMeasures(src, activeRange.from, activeRange.to);
    if (!result.ok) {
      toast(tr(result.reason));
      return;
    }
    if (playing) halt();
    history.record({ src, sel });
    setSrc(result.src);
    setSel(null);
    setCaret(null);
    setRange(null);
    setExtendNext(false);
    setPausedAt(null);
    const span = activeRange.from === activeRange.to ? tr("第 {from} 小節", { from: activeRange.from }) : tr("第 {from}–{to} 小節", { from: activeRange.from, to: activeRange.to });
    toast(tr("已刪除{span}。", { span: span }));
  };

  return { goToNote, fixAllNotes, recheckScore, fixNote, cutMeasures };
}

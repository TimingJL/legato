// An on-screen piano under the staff while editing: press a key to put that
// note in (Shift adds it to the chord). Keys of the selected note light up.
import { useEffect, useRef, useState } from 'react';
import { ChevronIcon } from './Icons';
import { t as tr } from '../i18n';


const OPEN_KEY = 'legato.pianoOpen';

const LOW = 36; // C2
const HIGH = 96; // C7
const BLACK = new Set([1, 3, 6, 8, 10]);
const NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const WHITE_PC = [0, 2, 4, 5, 7, 9, 11];

const isBlack = (m: number) => BLACK.has(m % 12);

export function PianoKeys(props: {
  /** Sounding pitches to light up. */
  active: number[];
  onKey: (midi: number, chord: boolean) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // Tell the page how tall the piano is, so floating controls (zoom) sit above it.
  useEffect(() => {
    const el = box.current;
    const root = document.documentElement;
    if (!el) return;
    const set = () => root.style.setProperty('--piano-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--piano-h');
    };
  }, []);
  const shown = useRef(false);
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== '0');
  const toggle = () => {
    const next = !open;
    setOpen(next);
    shown.current = false;
    localStorage.setItem(OPEN_KEY, next ? '1' : '0');
  };
  const keys: number[] = [];
  for (let m = LOW; m <= HIGH; m++) keys.push(m);
  const whites = keys.filter((m) => !isBlack(m));
  const activeSet = new Set(props.active);
  const anchor = props.active.length ? Math.min(...props.active) : 60;

  // Keep the lit keys (or middle C) in view.
  useEffect(() => {
    const box = scroller.current;
    const key = box?.querySelector<HTMLElement>(`[data-midi="${anchor}"]`);
    if (!box || !key) return;
    const left = key.offsetLeft - box.clientWidth / 2 + key.offsetWidth / 2;
    if (!shown.current) {
      box.scrollLeft = left;
      shown.current = true;
    } else if (key.offsetLeft < box.scrollLeft + 24 || key.offsetLeft + key.offsetWidth > box.scrollLeft + box.clientWidth - 24) {
      box.scrollTo({ left, behavior: 'smooth' });
    }
  }, [anchor, open]);

  // A click (not pointer-down), so swiping sideways on a phone scrolls the keys instead.
  const press = (m: number) => (e: React.MouseEvent) => props.onKey(m, e.shiftKey);
  // Keep focus on the page so keyboard shortcuts keep working.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div ref={box} className={open ? 'piano open' : 'piano'}>
      <button
        type="button"
        className="piano-toggle"
        onMouseDown={keepFocus}
        onClick={toggle}
        aria-expanded={open}
        title={open ? tr("收起鋼琴（按一下琴鍵換成這個音，Shift＋按加進和弦）") : tr("打開鋼琴")}
        aria-label={open ? tr("收起鋼琴") : tr("打開鋼琴")}
      >
        <ChevronIcon dir={open ? 'down' : 'up'} />
      </button>
      {open && (
    <div className="piano-scroll" ref={scroller} role="group" aria-label={tr("鋼琴鍵盤：按一下輸入這個音，按住 Shift 加進和弦")}>
      <div className="piano-keys" style={{ width: `${whites.length * 28}px` }}>
        {whites.map((m, i) => {
          const letter = NAMES[WHITE_PC.indexOf(m % 12)];
          const name = `${letter}${Math.floor(m / 12) - 1}`;
          return (
            <button
              key={m}
              type="button"
              data-midi={m}
              className={activeSet.has(m) ? 'piano-white on' : 'piano-white'}
              style={{ left: `${i * 28}px` }}
              onMouseDown={keepFocus}
              onClick={press(m)}
              title={tr("{name}（Shift：加進和弦）", { name: name })}
              aria-label={name}
              aria-pressed={activeSet.has(m)}
            >
              {/* Every white key shows its letter; C also shows the octave to find your place. */}
              <span className={m % 12 === 0 ? 'piano-label c' : 'piano-label'}>{m % 12 === 0 ? name : letter}</span>
            </button>
          );
        })}
        {keys.filter(isBlack).map((m) => {
          const below = whites.indexOf(m - 1);
          const name = `${NAMES[WHITE_PC.indexOf((m - 1) % 12)]}♯${Math.floor(m / 12) - 1}`;
          return (
            <button
              key={m}
              type="button"
              data-midi={m}
              className={activeSet.has(m) ? 'piano-black on' : 'piano-black'}
              style={{ left: `${below * 28 + 19}px` }}
              onMouseDown={keepFocus}
              onClick={press(m)}
              title={tr("{name}（Shift：加進和弦）", { name: name })}
              aria-label={name}
              aria-pressed={activeSet.has(m)}
            />
          );
        })}
      </div>
    </div>
      )}
    </div>
  );
}

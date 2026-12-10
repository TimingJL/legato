// A small box that floats over the selected note while editing: octave, sharp
// and flat, and the lyric lines. Keeps the top toolbar short.
import { useLayoutEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n';

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The characters under the selected note. Blur or Enter writes them; clearing removes them. */
function LyricField(props: {
  label: string;
  text: string;
  held: boolean;
  onCommit: (text: string) => void;
  /** Take out this whole lyric line (only offered when the field is empty). Null: not possible. */
  onRemoveLine: (() => void) | null;
  /** Why the line can't be taken out, shown on the disabled ✕. */
  keepReason?: string;
  /** Shown after ✕ (the last line carries the + for another line). */
  after?: React.ReactNode;
}) {
  const [text, setText] = useState(props.text);
  const commit = (value: string) => {
    if (value.trim() === props.text) return;
    props.onCommit(value);
  };
  return (
    <span className="tb-lyric-line">
      <span>{props.label}</span>
      <input
        value={text}
        placeholder={props.held ? tr("接著唱上一個字") : tr("這個音的字")}
        aria-label={tr("這個音的歌詞")}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(text)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(text);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {props.text || props.held ? (
        <button type="button" onMouseDown={keepFocus} onClick={() => props.onCommit('')} title={tr("拿掉這個音的歌詞")}>
          ✕
        </button>
      ) : (
        <button
          type="button"
          disabled={!props.onRemoveLine}
          onMouseDown={keepFocus}
          onClick={() => props.onRemoveLine?.()}
          title={props.onRemoveLine ? tr("刪掉這一整行歌詞") : props.keepReason}
        >
          ✕
        </button>
      )}
      {props.after}
    </span>
  );
}

/**
 * One field per lyric line (Chinese, Korean, English… stacked under the staff),
 * and + to start another line.
 */
function LyricFields(props: {
  lines: { text: string; held: boolean }[];
  /** Per saved line: does it have words somewhere in the score? */
  used: boolean[];
  onCommit: (text: string, verse: number) => void;
  onRemoveLine: (verse: number) => void;
}) {
  // A line added with + shows an empty field until something is typed in it.
  const [extra, setExtra] = useState(0);
  const lines = [...props.lines, ...Array.from({ length: extra }, () => ({ text: '', held: false }))];
  const many = lines.length > 1;
  return (
    <div className="note-pop-lyrics" aria-label={tr("歌詞")}>
      {lines.map((l, v) => (
        <LyricField
          key={`${v}:${l.held ? '_' : ''}${l.text}`}
          label={many ? tr("歌詞 {n}", { n: v + 1 }) : tr("歌詞")}
          text={l.text}
          held={l.held}
          onRemoveLine={
            v >= props.lines.length
              ? () => setExtra((n) => n - 1)
              : props.used[v]
                ? null
                : () => props.onRemoveLine(v)
          }
          keepReason={tr("這一行在別的音還有字，要整行刪掉請先把那些字清掉")}
          after={
            v === lines.length - 1 && lines.length < 6 ? (
              <button
                type="button"
                className="tb-lyric-add"
                onMouseDown={keepFocus}
                onClick={() => setExtra((n) => n + 1)}
                title={tr("多加一行歌詞（例如另一種語言）")}
              >
                {tr("＋ 加一行")}
              </button>
            ) : null
          }
          onCommit={(text) => {
            if (v >= props.lines.length) setExtra(0);
            props.onCommit(text, v);
          }}
        />
      ))}
    </div>
  );
}

const DYNAMICS = new Set(['pppp', 'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'ffff', 'sfz', 'sf', 'fp', 'rfz']);
const MARK_NAMES: Record<string, [string, string]> = {
  trill: ['tr', '顫音（快速和上面的音交替）'],
  T: ['tr', '顫音（快速和上面的音交替）'],
  'trill(': ['tr~', '顫音（開始）'],
  'trill)': ['~tr', '顫音（結束）'],
  fermata: ['𝄐', '延長記號'],
  H: ['𝄐', '延長記號'],
  invertedfermata: ['𝄑', '延長記號'],
  staccato: ['·', '斷音'],
  '.': ['·', '斷音'],
  accent: ['>', '重音'],
  L: ['>', '重音'],
  '>': ['>', '重音'],
  tenuto: ['–', '保持音'],
  marcato: ['^', '強重音'],
  mordent: ['𝆙', '波音'],
  M: ['𝆙', '波音'],
  lowermordent: ['𝆙', '波音'],
  uppermordent: ['𝆙', '逆波音'],
  P: ['𝆙', '逆波音'],
  pralltriller: ['𝆙', '逆波音'],
  turn: ['∽', '迴音'],
  '~': ['∽', '迴音'],
  breath: [',', '換氣'],
  'crescendo(': ['<', '漸強（開始）'],
  'crescendo)': ['<', '漸強（結束）'],
  '<(': ['<', '漸強（開始）'],
  '<)': ['<', '漸強（結束）'],
  'diminuendo(': ['>', '漸弱（開始）'],
  'diminuendo)': ['>', '漸弱（結束）'],
  '>(': ['>', '漸弱（開始）'],
  '>)': ['>', '漸弱（結束）'],
  segno: ['𝄋', '反覆記號'],
  coda: ['𝄌', '尾聲記號'],
  arpeggio: ['⟆', '琶音'],
};

/** A short label and a plain explanation for one mark as written. */
function markName(raw: string): { label: string; title: string } {
  if (raw.startsWith('"')) {
    const text = raw.slice(1, -1).replace(/^[\^_<>@]/, '');
    return { label: text, title: tr("文字「{text}」", { text }) };
  }
  const name = raw.replace(/^[!+]|[!+]$/g, '');
  if (DYNAMICS.has(name)) return { label: name, title: tr("力度 {name}", { name }) };
  const known = MARK_NAMES[name];
  if (known) return { label: known[0], title: tr(known[1]) };
  return { label: name, title: name };
}

export function NotePopover(props: {
  /** The selected note's drawn parts on the staff. */
  target: Element[];
  /** What the box is placed inside of (positioned). */
  container: HTMLElement;
  lyrics: { text: string; held: boolean }[] | null;
  /** Per lyric line: does it have words somewhere in the score? */
  lyricUsed: boolean[];
  onLyric: (text: string, verse: number) => void;
  onRemoveLyricLine: (verse: number) => void;
  /** The marks on the note as written (`!trill!`, `"^rit."`, `T`…); none for several notes. */
  marks?: string[];
  onRemoveMark?: (n: number) => void;
  /** The curved lines on the note: a slur starting or ending here, a tie to the next note. */
  lines?: { starts: boolean; ends: boolean; tie: boolean };
  onRemoveSlur?: (side: 'start' | 'end') => void;
  onRemoveTie?: () => void;
  onOctave: (dir: 1 | -1) => void;
  onSemitone: (dir: 1 | -1) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; below: boolean } | null>(null);

  // Runs after every render on purpose: the box follows the note as the score
  // redraws, scrolls or zooms. It settles because an unchanged place keeps `prev`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !props.target.length) return;
    // The note itself: its lyrics sit under it and would push the box too far down.
    const rects = props.target
      .filter((x) => x.isConnected && !x.matches('.abcjs-lyric, .abcjs-lyric *'))
      .map((x) => x.getBoundingClientRect());
    if (!rects.length) return;
    const note = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const c = props.container.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    // Above the note, clear of the spot just over it (hovering there adds a chord note).
    const gap = 36;
    let top = note.top - c.top - h - gap;
    const below = top < 0;
    // No room above (first line): under the lyrics instead.
    if (below) top = note.bottom - c.top + 12;
    const mid = (note.left + note.right) / 2 - c.left;
    const left = Math.max(4, Math.min(mid - w / 2, c.width - w - 4));
    setAt((prev) =>
      prev && prev.left === left && prev.top === top && prev.below === below ? prev : { left, top, below },
    );
  });

  return (
    <div
      ref={ref}
      className="note-pop"
      role="toolbar"
      aria-label={tr("這個音")}
      style={at ? { left: at.left, top: at.top } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      <div className="note-pop-row">
        <button type="button" onMouseDown={keepFocus} onClick={() => props.onOctave(1)} title={tr("高八度（⌘/Ctrl+↑）")}>
          {tr("高八度")}
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={() => props.onOctave(-1)} title={tr("低八度（⌘/Ctrl+↓）")}>
          {tr("低八度")}
        </button>
        <span className="note-pop-sep" />
        <button type="button" onMouseDown={keepFocus} onClick={() => props.onSemitone(1)} title={tr("升半音（↑）")}>
          ♯
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={() => props.onSemitone(-1)} title={tr("降半音（↓）")}>
          ♭
        </button>
      </div>
      {((props.marks?.length ?? 0) > 0 || props.lines?.starts || props.lines?.ends || props.lines?.tie) && (
        <div className="note-pop-marks">
          <span>{tr("記號")}</span>
          {props.lines?.tie && (
            <button
              type="button"
              className="note-pop-mark plain"
              onMouseDown={keepFocus}
              onClick={() => props.onRemoveTie?.()}
              title={tr("拿掉連結線（接到下一個同音高的音，兩個音唱成一個長音）")}
            >
              {tr("連結線")} <span aria-hidden>✕</span>
            </button>
          )}
          {props.lines?.starts && (
            <button
              type="button"
              className="note-pop-mark plain"
              onMouseDown={keepFocus}
              onClick={() => props.onRemoveSlur?.('start')}
              title={tr("拿掉從這個音開始的圓滑線（連到後面幾個音的弧線）")}
            >
              {tr("圓滑線")} <span aria-hidden>✕</span>
            </button>
          )}
          {props.lines?.ends && (
            <button
              type="button"
              className="note-pop-mark plain"
              onMouseDown={keepFocus}
              onClick={() => props.onRemoveSlur?.('end')}
              title={tr("拿掉在這個音結束的圓滑線（從前面連過來的弧線）")}
            >
              {tr("圓滑線")} <span aria-hidden>✕</span>
            </button>
          )}
          {(props.marks ?? []).map((m, n) => {
            const { label, title } = markName(m);
            return (
              <button
                key={`${n}:${m}`}
                type="button"
                className="note-pop-mark"
                onMouseDown={keepFocus}
                onClick={() => props.onRemoveMark?.(n)}
                title={tr("拿掉：{title}", { title })}
              >
                {label} <span aria-hidden>✕</span>
              </button>
            );
          })}
        </div>
      )}
      {props.lyrics && <LyricFields lines={props.lyrics} used={props.lyricUsed} onCommit={props.onLyric} onRemoveLine={props.onRemoveLyricLine} />}
    </div>
  );
}

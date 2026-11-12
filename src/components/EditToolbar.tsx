// Toolbar for editing on the staff, laid out like a word processor's: one
// compact row of icon buttons in groups, with menus for the less common
// choices. Every button mirrors a keyboard shortcut, and on phones the row
// doubles as the on-screen keypad.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { instrumentGroups } from '../legato/instruments';
import { DRUMS } from '../legato/drums';
import { t as tr } from '../i18n';


export const DURATIONS = [
  { value: 1, title: tr("全音符"), key: 'W' },
  { value: 1 / 2, title: tr("二分音符"), key: 'H' },
  { value: 1 / 4, title: tr("四分音符"), key: 'Q' },
  { value: 1 / 8, title: tr("八分音符"), key: 'E' },
  { value: 1 / 16, title: tr("十六分音符"), key: 'S' },
];

const DEGREES = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];

const DYNAMICS = [
  { name: 'pp', title: tr("很弱") },
  { name: 'p', title: tr("弱") },
  { name: 'mp', title: tr("中弱") },
  { name: 'mf', title: tr("中強") },
  { name: 'f', title: tr("強") },
  { name: 'ff', title: tr("很強") },
];

export interface EditActions {
  degree: (n: number) => void;
  layer: (n: number) => void;
  add: () => void;
  semitone: (dir: 1 | -1) => void;
  octave: (dir: 1 | -1) => void;
  duration: (d: number) => void;
  dot: () => void;
  tie: () => void;
  decoration: (name: string) => void;
  remove: () => void;
  move: (dir: 1 | -1) => void;
  voice: (dir: 1 | -1) => void;
  addVoice: (instrument: string) => void;
  removeVoice: () => void;
  /** Change the key from the selected measure on (null: take out the change there). */
  keyFrom: (key: string | null) => void;
  undo: () => void;
  redo: () => void;
}

// Key signatures by their sharps and flats (named by the major key).
const KEY_CHOICES: { key: string; label: string; sig: string }[] = [
  { key: 'C', label: 'C', sig: tr("無") },
  { key: 'G', label: 'G', sig: '1♯' },
  { key: 'D', label: 'D', sig: '2♯' },
  { key: 'A', label: 'A', sig: '3♯' },
  { key: 'E', label: 'E', sig: '4♯' },
  { key: 'B', label: 'B', sig: '5♯' },
  { key: 'F#', label: 'F♯', sig: '6♯' },
  { key: 'F', label: 'F', sig: '1♭' },
  { key: 'Bb', label: 'B♭', sig: '2♭' },
  { key: 'Eb', label: 'E♭', sig: '3♭' },
  { key: 'Ab', label: 'A♭', sig: '4♭' },
  { key: 'Db', label: 'D♭', sig: '5♭' },
  { key: 'Gb', label: 'G♭', sig: '6♭' },
];

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** A key as one of KEY_CHOICES (a minor key shows as its relative major's signature). */
function normKey(key: string): string {
  const m = key.trim().match(/^([A-Ga-g])([#b]?)\s*(m(?!aj))?/);
  if (!m) return 'C';
  const name = m[1].toUpperCase() + m[2];
  if (!m[3]) return name;
  const RELATIVE: Record<string, string> = {
    A: 'C', E: 'G', B: 'D', 'F#': 'A', 'C#': 'E', 'G#': 'B', 'D#': 'F#',
    D: 'F', G: 'Bb', C: 'Eb', F: 'Ab', Bb: 'Db', Eb: 'Gb',
  };
  return RELATIVE[name] ?? name;
}

// ---------- Icons (drawn in currentColor) ----------

function NoteIcon({ value }: { value: number }) {
  const hollow = value >= 1 / 2;
  const stem = value < 1;
  const flags = value <= 1 / 16 ? 2 : value <= 1 / 8 ? 1 : 0;
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <ellipse
        cx="8"
        cy="14.5"
        rx="3.6"
        ry="2.6"
        transform="rotate(-20 8 14.5)"
        fill={hollow ? 'none' : 'currentColor'}
        stroke="currentColor"
        strokeWidth="1.4"
      />
      {stem && <line x1="11.2" y1="13.6" x2="11.2" y2="2.5" stroke="currentColor" strokeWidth="1.4" />}
      {Array.from({ length: flags }, (_, k) => (
        <path
          key={k}
          d={`M11.2 ${2.5 + k * 3.5} q4.5 2 3.2 6.2`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const Icon = {
  undo: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="M7 4 3 8l4 4M3 8h9a4.5 4.5 0 0 1 0 9H9" {...stroke} strokeWidth="1.6" />
    </svg>
  ),
  redo: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="m13 4 4 4-4 4m4-4H8a4.5 4.5 0 0 0 0 9h3" {...stroke} strokeWidth="1.6" />
    </svg>
  ),
  dot: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <ellipse cx="7" cy="14.5" rx="3.4" ry="2.5" transform="rotate(-20 7 14.5)" fill="currentColor" />
      <line x1="10" y1="13.6" x2="10" y2="3" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="15" cy="14" r="1.6" fill="currentColor" />
    </svg>
  ),
  tie: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <circle cx="4" cy="8" r="2.2" fill="currentColor" />
      <circle cx="16" cy="8" r="2.2" fill="currentColor" />
      <path d="M4 12q6 5 12 0" {...stroke} strokeWidth="1.5" />
    </svg>
  ),
  fermata: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <path d="M3 14a7 7 0 0 1 14 0" {...stroke} strokeWidth="1.8" />
      <circle cx="10" cy="12.5" r="1.6" fill="currentColor" />
    </svg>
  ),
  staccato: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <ellipse cx="9" cy="8" rx="3.4" ry="2.5" transform="rotate(-20 9 8)" fill="currentColor" />
      <circle cx="9" cy="15" r="1.7" fill="currentColor" />
    </svg>
  ),
  accent: (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
      <path d="M3 5l13 4-13 4" {...stroke} strokeWidth="1.8" />
    </svg>
  ),
  rest: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="M8 2.5l4 4.2-3 3.3 3.6 4.2c-2.4-1-4.2-.2-3.4 2.8-2.4-2.2-1.6-5.2 1.2-4.6L7.4 9.7l3-3.2z" fill="currentColor" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="M4 6h12M8 6V4h4v2m-6 0 .8 10h6.4L14 6" {...stroke} strokeWidth="1.5" />
    </svg>
  ),
  left: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="m12 4-6 6 6 6" {...stroke} strokeWidth="1.7" />
    </svg>
  ),
  right: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="m8 4 6 6-6 6" {...stroke} strokeWidth="1.7" />
    </svg>
  ),
  staff: (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path d="M2 6h11M2 9h11M2 12h11M2 15h11M16 7v8M12 11h8" {...stroke} strokeWidth="1.3" />
    </svg>
  ),
};

// ---------- Building blocks ----------

function Btn(props: {
  title: string;
  onClick: () => void;
  on?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={['tb-btn', props.on ? 'on' : '', props.className ?? ''].join(' ').trim()}
      title={props.title}
      aria-label={props.title}
      aria-pressed={props.on === undefined ? undefined : props.on}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

const Sep = () => <span className="tb-sep" aria-hidden />;

/** A button that opens a small menu below it (like a font-size picker). */
function Menu(props: {
  label: ReactNode;
  title: string;
  wide?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The width guessed on opening can be short (long text): pull the panel back on screen.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!at || !el) return;
    const over = el.getBoundingClientRect().right - (window.innerWidth - 8);
    if (over > 0.5) setAt({ ...at, left: Math.max(8, at.left - over) });
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null);
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) setAt(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [at]);
  const toggle = () => {
    if (at) return setAt(null);
    const r = btn.current!.getBoundingClientRect();
    const width = props.wide ? 320 : 220;
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: r.bottom + 4 });
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={at ? 'tb-btn tb-menu open' : 'tb-btn tb-menu'}
        title={props.title}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={toggle}
      >
        {props.label}
        <span className="tb-caret" aria-hidden>
          ▾
        </span>
      </button>
      {at && (
        // Fixed, so the scrolling toolbar doesn't clip it.
        <div
          ref={panel}
          className={props.wide ? 'tb-popover wide' : 'tb-popover'}
          role="menu"
          style={{ left: at.left, top: at.top }}
        >
          {props.children(() => setAt(null))}
        </div>
      )}
    </>
  );
}

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** The characters under the selected note. Blur or Enter writes them; clearing removes them. */
function LyricField(props: { text: string; held: boolean; onCommit: (text: string) => void }) {
  const [text, setText] = useState(props.text);
  const commit = (value: string) => {
    if (value.trim() === props.text) return;
    props.onCommit(value);
  };
  return (
    <label className="tb-lyric">
      <span>{tr("歌詞")}</span>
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
      <button
        type="button"
        disabled={!props.text && !props.held}
        onMouseDown={keepFocus}
        onClick={() => props.onCommit('')}
        title={tr("拿掉這個音的歌詞")}
      >
        {tr("刪除")}
      </button>
    </label>
  );
}

// ---------- Toolbar ----------

export function EditToolbar(props: {
  edit: EditActions;
  inputDur: number;
  decorations: string[];
  status: string;
  canUndo: boolean;
  canRedo: boolean;
  keyLabel: string;
  /** Digits are fixed notes (1 = C … 7 = B) rather than degrees of the key. */
  fixedDo: boolean;
  onFixedDo: (on: boolean) => void;
  /** The selected note is in a drum part: show drums instead of scale degrees. */
  drums?: boolean;
  /** The selected note's voice, offered for deletion. */
  voiceName?: string;
  /** The selected measure's key: for changing the key from there. */
  keyHere?: { measure: number; key: string; changesHere: boolean };
  /** Lyric under the selected note. Null hides the field (a rest, or nothing selected). */
  lyric: { text: string; held: boolean } | null;
  /** Empty text removes the lyric. */
  onLyric: (text: string) => void;
  onInfo: () => void;
  onDone: () => void;
}) {
  const { edit, inputDur, decorations } = props;
  const dotted = DURATIONS.some((d) => near(d.value * 1.5, inputDur));
  const base = dotted ? inputDur / 1.5 : inputDur;
  const dynamic = DYNAMICS.find((d) => decorations.includes(d.name));
  // Keep focus on the page so keyboard shortcuts keep working after a click.
  const noFocus = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) e.preventDefault();
  };

  return (
    <div className="doc-toolbar" role="toolbar" aria-label={tr("譜面編輯工具")} onMouseDown={noFocus}>
      <Btn title={tr("復原（⌘/Ctrl+Z）")} onClick={edit.undo} disabled={!props.canUndo}>
        {Icon.undo}
      </Btn>
      <Btn title={tr("重做（⌘/Ctrl+Shift+Z）")} onClick={edit.redo} disabled={!props.canRedo}>
        {Icon.redo}
      </Btn>
      <Sep />

      {props.drums
        ? DRUMS.map((d) => (
            <Btn
              key={d.n}
              title={tr("{label}（{n}；Shift+{n2} 疊加在同一拍）", { label: d.label, n: d.n, n2: d.n })}
              onClick={() => edit.degree(d.n)}
              className="tb-drum"
            >
              <b>{d.n}</b>
              <small>{d.label}</small>
            </Btn>
          ))
        : DEGREES.map((sol, k) => (
            <Btn key={sol} title={props.fixedDo ? `${'CDEFGAB'[k]}（${k + 1}）` : `${sol}（${k + 1}）`} onClick={() => edit.degree(k + 1)} className="tb-digit">
              {k + 1}
            </Btn>
          ))}
      <Btn title={tr("休止符（0）")} onClick={() => edit.degree(0)} className="tb-rest">
        {Icon.rest}
        <span className="tb-rest-label">{tr("休止")}</span>
      </Btn>
      <Btn title={tr("在後面新增一個音（+）")} onClick={edit.add} className="tb-add">
        ＋
      </Btn>
      <Sep />

      {!props.drums && (
        <>
          <Btn title={tr("升半音（↑）")} onClick={() => edit.semitone(1)} className="tb-glyph">
            ♯
          </Btn>
          <Btn title={tr("降半音（↓）")} onClick={() => edit.semitone(-1)} className="tb-glyph">
            ♭
          </Btn>
          <Btn title={tr("高八度（⌘/Ctrl+↑）")} onClick={() => edit.octave(1)} className="tb-small">
            8va
          </Btn>
          <Btn title={tr("低八度（⌘/Ctrl+↓）")} onClick={() => edit.octave(-1)} className="tb-small">
            8vb
          </Btn>
          <Sep />
        </>
      )}

      {DURATIONS.map((d) => (
        <Btn
          key={d.value}
          title={`${d.title}（${d.key}）`}
          on={near(base, d.value)}
          onClick={() => edit.duration(d.value)}
        >
          <NoteIcon value={d.value} />
        </Btn>
      ))}
      <Btn title={tr("附點（.）")} on={dotted} onClick={edit.dot}>
        {Icon.dot}
      </Btn>
      <Btn title={tr("連結線，接到下一個音（-）")} onClick={edit.tie}>
        {Icon.tie}
      </Btn>
      <Sep />

      <Menu title={tr("力度")} label={<span className={dynamic ? 'tb-dyn' : 'tb-dyn none'}>{dynamic?.name ?? 'mf'}</span>}>
        {(close) => (
          <>
            {DYNAMICS.map((d) => (
              <button
                key={d.name}
                type="button"
                role="menuitemcheckbox"
                aria-checked={dynamic?.name === d.name}
                className={dynamic?.name === d.name ? 'tb-item on' : 'tb-item'}
                onMouseDown={keepFocus}
                onClick={() => {
                  edit.decoration(d.name);
                  close();
                }}
              >
                <span className="tb-dyn">{d.name}</span>
                <span>{d.title}</span>
              </button>
            ))}
            {dynamic && (
              <button
                type="button"
                role="menuitem"
                className="tb-item muted"
                onMouseDown={keepFocus}
                onClick={() => {
                  edit.decoration(dynamic.name);
                  close();
                }}
              >
                {tr("拿掉力度記號")}
              </button>
            )}
          </>
        )}
      </Menu>
      <Btn title={tr("延長記號")} on={decorations.includes('fermata')} onClick={() => edit.decoration('fermata')}>
        {Icon.fermata}
      </Btn>
      <Btn title={tr("斷音")} on={decorations.includes('staccato')} onClick={() => edit.decoration('staccato')}>
        {Icon.staccato}
      </Btn>
      <Btn title={tr("重音")} on={decorations.includes('accent')} onClick={() => edit.decoration('accent')}>
        {Icon.accent}
      </Btn>
      <Sep />

      <Btn title={tr("上一個音（←）")} onClick={() => edit.move(-1)}>
        {Icon.left}
      </Btn>
      <Btn title={tr("下一個音（→）")} onClick={() => edit.move(1)}>
        {Icon.right}
      </Btn>
      <Btn title={tr("刪除這個音，變成休止符（Backspace）")} onClick={edit.remove}>
        {Icon.trash}
      </Btn>
      <Sep />
      {props.lyric && (
        <LyricField
          key={`${props.lyric.held ? '_' : ''}${props.lyric.text}`}
          text={props.lyric.text}
          held={props.lyric.held}
          onCommit={props.onLyric}
        />
      )}

      <Menu title={tr("調號：從這一小節開始換調")} wide label={<span className="tb-label">{tr("♯♭ 調號")}</span>}>
        {(close) =>
          props.keyHere ? (
            <div className="tb-groups">
              <p className="tb-menu-title">
                {tr("從第")} {props.keyHere.measure} {tr("小節開始換成（所有聲部一起換）：")}
              </p>
              <div className="tb-chips tb-key-chips">
                {KEY_CHOICES.map((k) => {
                  const on = normKey(props.keyHere!.key) === k.key;
                  return (
                    <button
                      key={k.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={on}
                      className={on ? 'tb-chip on' : 'tb-chip'}
                      onMouseDown={keepFocus}
                      onClick={() => {
                        edit.keyFrom(k.key);
                        close();
                      }}
                    >
                      <b>{k.label}</b> <small>{k.sig}</small>
                    </button>
                  );
                })}
              </div>
              <p className="tb-menu-title tb-menu-note">{tr("音符照新的調號讀：沒寫臨時記號的音會跟著變。")}</p>
              {props.keyHere.changesHere && (
                <button
                  type="button"
                  role="menuitem"
                  className="tb-item muted"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    edit.keyFrom(null);
                    close();
                  }}
                >
                  {tr("取消這裡的換調（沿用前面的調號）")}
                </button>
              )}
            </div>
          ) : (
            <p className="tb-menu-title">{tr("先點一個音，選好要從哪一小節開始換調。")}</p>
          )
        }
      </Menu>

      <Menu title={tr("新增聲部")} wide label={<span className="tb-label">{Icon.staff} {tr("聲部")}</span>}>
        {(close) => (
          <div className="tb-groups">
            <p className="tb-menu-title">{tr("新增一個聲部（樂器）")}</p>
            {instrumentGroups().map(([group, list]) => (
              <div key={group} className="tb-group">
                <span className="tb-group-name">{group}</span>
                <div className="tb-chips">
                  {list.map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      role="menuitem"
                      className="tb-chip"
                      onMouseDown={keepFocus}
                      onClick={() => {
                        edit.addVoice(inst.id);
                        close();
                      }}
                    >
                      {inst.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {props.voiceName && (
              <button
                type="button"
                role="menuitem"
                className="tb-item danger"
                onMouseDown={keepFocus}
                onClick={() => {
                  edit.removeVoice();
                  close();
                }}
              >
                {tr("刪除目前聲部「{name}」", { name: props.voiceName })}
              </button>
            )}
          </div>
        )}
      </Menu>

      <Btn title={tr("曲目資訊：曲名、作曲、作詞、檔名")} onClick={props.onInfo}>
        <span className="tb-label">{tr("曲目資訊")}</span>
      </Btn>
      <span className="tb-spacer" />
      <span className="tb-status">{props.status}</span>
      <Menu title={tr("鍵盤快捷鍵")} label={<span className="tb-small">⌨</span>}>
        {() => (
          <dl className="tb-keys">
            {props.drums ? (
              <>
                <dt>1–9</dt>
                <dd>{tr("換成大鼓、小鼓、腳踏鈸…（鼓的聲部）")}</dd>
                <dt>Shift 1–9</dt>
                <dd>{tr("把那個鼓疊加在同一拍（再按一次拿掉）")}</dd>
              </>
            ) : (
              <>
                <dt>1–7</dt>
                <dd>
                  {props.fixedDo
                    ? tr("把選中的音改成 C D E F G A B（照調號升降）")
                    : tr("把選中的音改成 Do–Si（{key}）", { key: props.keyLabel })}
                </dd>
                <dt />
                <dd>
                  <label className="tb-keys-opt">
                    <input type="checkbox" checked={props.fixedDo} onChange={(e) => props.onFixedDo(e.target.checked)} />{' '}
                    {tr("固定唱名：1 = C、4 = F，不管什麼調")}
                  </label>
                </dd>
              </>
            )}
            <dt>0</dt>
            <dd>{tr("改成休止符")}</dd>
            <dt>+</dt>
            <dd>{tr("在後面新增一個音")}</dd>
            <dt>↑ ↓</dt>
            <dd>{tr("升降半音")}</dd>
            <dt>⌘/Ctrl ↑ ↓</dt>
            <dd>{tr("升降八度")}</dd>
            <dt>← →</dt>
            <dd>{tr("上一個／下一個音")}</dd>
            <dt>Alt ↑ ↓</dt>
            <dd>{tr("換聲部")}</dd>
            <dt>W H Q E S</dt>
            <dd>{tr("全、二分、四分、八分、十六分音符")}</dd>
            <dt>. -</dt>
            <dd>{tr("附點、連結線")}</dd>
            <dt>Backspace</dt>
            <dd>{tr("往前刪（變成休止符，連按一直往前）")}</dd>
            <dt>Delete</dt>
            <dd>{tr("只刪選中的音")}</dd>
            <dt>⌘/Ctrl Z</dt>
            <dd>{tr("復原（加 Shift 重做）")}</dd>
          </dl>
        )}
      </Menu>
      <button type="button" className="tb-done" onClick={props.onDone} title={tr("結束編輯（回到播放與選取）")}>
        {tr("完成")}
      </button>
    </div>
  );
}

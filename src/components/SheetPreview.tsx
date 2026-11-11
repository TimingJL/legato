// Before downloading a PDF (or page pictures): see the pages, and adjust how
// big the music prints and how many measures go on a line.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './SheetPreview.css';
import { t as tr } from '../i18n';


const SIZE_KEY = 'legato:print-size';
const PER_LINE_KEY = 'legato:print-per-line';
const PER_LINE = [2, 3, 4, 5, 6, 8];

function stored(key: string, fallback: number | null): number | null {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '' ? null : Number(v);
  } catch {
    return fallback;
  }
}
function store(key: string, v: number | null) {
  try {
    localStorage.setItem(key, v === null ? '' : String(v));
  } catch {
    /* only a convenience */
  }
}

export function SheetPreview(props: {
  src: string;
  voices?: number[];
  /** What the download button makes. */
  format: 'pdf' | 'png' | 'jpg';
  fileName: string;
  onClose: () => void;
  /** Downloaded (or failed): a message for the page. */
  onDone: (message: string) => void;
}) {
  const [size, setSize] = useState(() => stored(SIZE_KEY, 1) ?? 1);
  const [perLine, setPerLine] = useState<number | null>(() => stored(PER_LINE_KEY, null));
  const [pages, setPages] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(true);
  const run = useRef(0);

  // Lay the pages out again whenever a setting changes (after a short pause,
  // so dragging the size slider doesn't redraw at every step).
  useEffect(() => {
    const id = ++run.current;
    setUpdating(true);
    const t = window.setTimeout(async () => {
      try {
        const { previewPages } = await import('../legato/sheetExport');
        const urls = await previewPages(props.src, { voices: props.voices, size, perLine });
        if (id === run.current) {
          setPages(urls);
          setError(null);
          setUpdating(false);
        }
      } catch (e) {
        if (id === run.current) {
          setError((e as Error).message);
          setUpdating(false);
        }
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [props.src, props.voices, size, perLine]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, props]);

  const pickSize = (v: number) => {
    setSize(v);
    store(SIZE_KEY, v);
  };
  const pickPerLine = (v: number | null) => {
    setPerLine(v);
    store(PER_LINE_KEY, v);
  };

  const download = async () => {
    setBusy(tr("準備中…"));
    try {
      const { toPdf, toImages } = await import('../legato/sheetExport');
      const { saveFile } = await import('../legato/download');
      const opts = { voices: props.voices, size, perLine };
      if (props.format === 'pdf') {
        saveFile(props.fileName, await toPdf(props.src, opts, setBusy), 'application/pdf');
        props.onDone(tr("已下載 PDF"));
      } else {
        const type = props.format === 'png' ? 'image/png' : 'image/jpeg';
        const r = await toImages(props.src, type, opts, setBusy);
        if (r.zipped) {
          saveFile(props.fileName.replace(/\.(png|jpg)$/, '.zip'), r.blob, 'application/zip');
          props.onDone(tr("已下載 {pages} 頁 {toUpperCase}（打包成 ZIP）", { pages: r.pages, toUpperCase: props.format.toUpperCase() }));
        } else {
          saveFile(props.fileName, r.blob, type);
          props.onDone(tr("已下載 {toUpperCase}", { toUpperCase: props.format.toUpperCase() }));
        }
      }
    } catch (e) {
      props.onDone(tr("匯出失敗：{message}", { message: (e as Error).message }));
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div className="modal-root open sheet-preview-root">
      <div className="modal-backdrop" onClick={() => !busy && props.onClose()} />
      <div className="modal sheet-preview" role="dialog" aria-modal="true" aria-label={tr("預覽")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("預覽")}</h2>
            <span className="modal-sub">{pages ? tr("A4 · {length} 頁{p1}", { length: pages.length, p1: updating ? tr(" · 重新排版中…") : '' }) : tr("排版中…")}</span>
          </div>
          <button className="icon" onClick={props.onClose} aria-label={tr("關閉")} disabled={!!busy}>
            ✕
          </button>
        </header>
        <div className="sheet-preview-body">
          <aside className="sheet-preview-controls">
            <label className="sp-field">
              <span>
                {tr("譜面大小")} <b>{Math.round(size * 100)}%</b>
              </span>
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.05}
                value={size}
                onChange={(e) => pickSize(Number(e.target.value))}
              />
              <span className="sp-hint">{tr("放大：音符比較大，一行放的小節比較少。")}</span>
            </label>
            <div className="sp-field">
              <span>{tr("每行小節數")}</span>
              <div className="segmented small sp-perline" role="radiogroup" aria-label={tr("每行小節數")}>
                <button
                  role="radio"
                  aria-checked={perLine === null}
                  className={perLine === null ? 'on' : ''}
                  onClick={() => pickPerLine(null)}
                >
                  {tr("自動")}
                </button>
                {PER_LINE.map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={perLine === n}
                    className={perLine === n ? 'on' : ''}
                    onClick={() => pickPerLine(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <span className="sp-hint">{tr("固定小節數時，太擠的行會自動縮小。")}</span>
            </div>
            <button className="link sp-reset" onClick={() => (pickSize(1), pickPerLine(null))}>
              {tr("還原預設")}
            </button>
            <button className="primary sp-download" onClick={() => void download()} disabled={!!busy || !pages || updating}>
              {busy ?? tr("下載 {toUpperCase}", { toUpperCase: props.format.toUpperCase() })}
            </button>
          </aside>
          <div className={`sheet-preview-pages${updating ? ' loading' : ''}`} aria-busy={updating}>
            {error && <p className="sp-error">{error}</p>}
            {pages?.map((url, i) => (
              <figure key={i}>
                <img src={url} alt={tr("第 {p0} 頁", { p0: i + 1 })} />
                <figcaption>{i + 1}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { useEffect, useMemo, useState } from 'react';
import { canShareFile, fileTitle, safeName, saveFile, shareScoreFile } from '../legato/download';
import { exportInfo, toMidi, toMusicXml, toStandardAbc } from '../legato/export';
import { toMp3 } from '../legato/audioExport';
import { scoreTitle } from '../legato/library';
import { SHARE_EXPIRIES, type ShareExpiry } from '../legato/shareExpiry';
import './ShareMenu.css';
import './ExportDialog.css';
import { SheetPreview } from './SheetPreview';

type Format = 'mp3' | 'pdf' | 'png' | 'jpg' | 'legato' | 'musicxml' | 'midi' | 'abc';

const FORMATS: { id: Format; label: string; ext: string; type: string; desc: string }[] = [
  { id: 'mp3', label: 'MP3', ext: '.mp3', type: 'audio/mpeg', desc: '練習音檔：手機點開就能聽，可傳 LINE' },
  { id: 'pdf', label: 'PDF', ext: '.pdf', type: 'application/pdf', desc: '列印用：A4 分好頁，每頁都是完整的一行行譜' },
  { id: 'png', label: 'PNG', ext: '.png', type: 'image/png', desc: '圖片，一頁一張（多頁打包成 ZIP），最清晰' },
  { id: 'jpg', label: 'JPG', ext: '.jpg', type: 'image/jpeg', desc: '圖片，一頁一張（多頁打包成 ZIP），檔案較小' },
  {
    id: 'musicxml',
    label: 'MusicXML',
    ext: '.musicxml',
    type: 'application/vnd.recordare.musicxml+xml',
    desc: '給打譜軟體：Sibelius、MuseScore、Finale、Dorico',
  },
  { id: 'midi', label: 'MIDI', ext: '.mid', type: 'audio/midi', desc: '給音樂軟體：GarageBand、Logic、Cubase' },
  {
    id: 'legato',
    label: 'Legato 檔',
    ext: '.legato.txt',
    type: 'text/plain;charset=utf-8',
    desc: '備份或轉傳，對方可以匯入他的譜庫',
  },
  { id: 'abc', label: 'ABC', ext: '.abc', type: 'text/plain;charset=utf-8', desc: '純文字樂譜，EasyABC 等 ABC 工具可開' },
];

const FORMAT_KEY = 'legato.exportFormat';

function initialFormat(): Format {
  const saved = localStorage.getItem(FORMAT_KEY);
  return FORMATS.some((f) => f.id === saved) ? (saved as Format) : 'musicxml';
}

export function ExportDialog(props: {
  open: boolean;
  onClose: () => void;
  src: string;
  /** The practice selection on the score, offered as the MIDI range. */
  selection: { from: number; to: number } | null;
  /** The tempo the score is being played at (quarter notes per minute). */
  tempo?: number;
  onCopyLink: (src: string) => void;
  /** A share link is being made: the button waits. */
  sharing?: boolean;
  /** How long a share link stays open. */
  shareExpiry: ShareExpiry;
  onShareExpiry: (x: ShareExpiry) => void;
  onMessage: (text: string) => void;
}) {
  const { open, onClose, src, selection, onMessage } = props;
  const { voices, measures: totalMeasures, tempo: scoreTempo } = useMemo(() => exportInfo(src), [src]);
  const baseTempo = props.tempo ?? scoreTempo;
  const [others, setOthers] = useState<'none' | 'soft'>('soft');
  const [tempo, setTempo] = useState('');
  // MP3 rendering takes a few seconds: what it is doing now.
  const [busy, setBusy] = useState<string | null>(null);
  const [format, setFormat] = useState<Format>(initialFormat);
  // Voices left out (by name, so it survives reordering).
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  // PDF / pictures: the preview window, with the file it will save.
  const [preview, setPreview] = useState<{ fileName: string; voices?: number[] } | null>(null);

  useEffect(() => {
    if (!open || busy) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, busy]);

  const fmt = FORMATS.find((f) => f.id === format)!;
  const audio = format === 'mp3';
  const sheet = format === 'pdf' || format === 'png' || format === 'jpg';
  const pickVoices = audio || sheet || format === 'musicxml' || format === 'midi';
  const pickRange = audio || format === 'midi';

  const chosen = voices.map((n, i) => ({ name: n, i })).filter((v) => !excluded.has(v.name));
  const allChosen = chosen.length === voices.length;
  const last = Math.max(1, totalMeasures);
  const fromN = Math.min(Math.max(1, Number(from) || 1), last);
  const toN = Math.min(Math.max(fromN, Number(to) || last), last);
  const wholePiece = fromN === 1 && toN === last;
  const onSelection = !!selection && fromN === selection.from && toN === selection.to;
  const tempoN = Math.min(Math.max(20, Math.round(Number(tempo) || baseTempo)), 300);
  const tempoChanged = tempoN !== baseTempo;
  const backing = audio && !allChosen && others === 'soft';
  const changed = excluded.size > 0 || !wholePiece || name !== '' || tempo !== '' || others !== 'soft';

  const setRange = (r: { from: number; to: number } | null) => {
    setFrom(r ? String(r.from) : '');
    setTo(r ? String(r.to) : '');
  };

  const resetOptions = () => {
    setExcluded(new Set());
    setRange(null);
    setName('');
    setTempo('');
    setOthers('soft');
  };

  const defaultName = () => {
    const parts = [
      pickVoices && !allChosen ? `${chosen.map((v) => v.name).join('+')}${backing ? ' 加強' : ''}` : '',
      pickRange && !wholePiece ? `m${fromN}-${toN}` : '',
      audio && tempoChanged ? `♩=${tempoN}` : '',
    ].filter(Boolean);
    return `${fileTitle(src)}${parts.length ? ` (${parts.join(' ')})` : ''}`;
  };

  const choose = (f: Format) => {
    setFormat(f);
    localStorage.setItem(FORMAT_KEY, f);
  };

  const toggle = (n: string) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  const exportNow = async () => {
    const voiceIdx = allChosen ? undefined : chosen.map((v) => v.i);
    const fileName = `${safeName(name) || defaultName()}${fmt.ext}`;
    if (audio) {
      setBusy('準備中…');
      try {
        const blob = await toMp3(src, { voices: voiceIdx, others, from: fromN, to: toN, tempo: tempoN }, setBusy);
        saveFile(fileName, blob, fmt.type);
        onMessage('已下載 MP3');
        onClose();
      } catch (err) {
        onMessage(`MP3 匯出失敗：${(err as Error).message}`);
      } finally {
        setBusy(null);
      }
      return;
    }
    if (sheet) {
      // Pages are previewed (and adjusted) before downloading.
      setPreview({ fileName, voices: voiceIdx });
      return;
    }
    try {
      const data =
        format === 'musicxml'
          ? toMusicXml(src, { voices: voiceIdx })
          : format === 'midi'
            ? toMidi(src, { voices: voiceIdx, from: fromN, to: toN })
            : format === 'abc'
              ? toStandardAbc(src)
              : src;
      saveFile(fileName, data, fmt.type);
      onMessage(`已下載 ${fmt.label}`);
      onClose();
    } catch (err) {
      onMessage(`匯出失敗：${(err as Error).message}`);
    }
  };

  const summary = [
    pickVoices
      ? allChosen
        ? '全部聲部'
        : `${chosen.map((v) => v.name).join('、')}${backing ? '加強，其他小聲' : ''}`
      : '',
    pickRange ? (wholePiece ? '整首' : `第 ${fromN}–${toN} 小節`) : '',
    audio ? `♩ = ${tempoN}` : '',
    format === 'musicxml' || format === 'midi' || format === 'abc' ? '實際音高' : '',
  ].filter(Boolean);

  return (
    <div className={`modal-root ${open ? 'open' : ''}`} inert={!open}>
      {preview && (
        <SheetPreview
          src={src}
          voices={preview.voices}
          format={format as 'pdf' | 'png' | 'jpg'}
          fileName={preview.fileName}
          onClose={() => setPreview(null)}
          onDone={(m) => {
            onMessage(m);
            setPreview(null);
            if (!m.startsWith('匯出失敗')) onClose();
          }}
        />
      )}
      <div className="modal-backdrop" onClick={() => !busy && onClose()} />
      <div className="modal export-dialog" role="dialog" aria-modal="true" aria-label="下載與匯出">
        <header className="modal-head">
          <div className="modal-title">
            <h2>下載與匯出</h2>
            <span className="modal-sub">{scoreTitle(src)}</span>
          </div>
          <button className="icon" onClick={onClose} disabled={!!busy} aria-label="關閉">
            ✕
          </button>
        </header>

        <div className="modal-body">
          <section>
            <h3>格式</h3>
            <div className="format-list" role="radiogroup" aria-label="檔案格式">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  role="radio"
                  aria-checked={format === f.id}
                  className={format === f.id ? 'format-card on' : 'format-card'}
                  onClick={() => choose(f.id)}
                >
                  <span className="format-name">
                    {f.label} <span className="format-ext">{f.ext}</span>
                  </span>
                  <span className="format-desc">{f.desc}</span>
                </button>
              ))}
            </div>
          </section>

          {pickVoices && (
            <section>
              <h3>聲部</h3>
              <div className="export-voices" role="group" aria-label="要包含的聲部">
                <button
                  className={allChosen ? 'toggle on' : 'toggle'}
                  aria-pressed={allChosen}
                  onClick={() => setExcluded(allChosen ? new Set(voices) : new Set())}
                >
                  全部
                </button>
                {voices.map((n, i) => (
                  <button
                    key={`${n}:${i}`}
                    className={excluded.has(n) ? 'toggle' : 'toggle on'}
                    aria-pressed={!excluded.has(n)}
                    onClick={() => toggle(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
              {audio && !allChosen && chosen.length > 0 && (
                <div className="export-voices export-others" role="radiogroup" aria-label="其他聲部">
                  <span className="export-label">其他聲部</span>
                  <button
                    role="radio"
                    aria-checked={others === 'soft'}
                    className={others === 'soft' ? 'toggle on' : 'toggle'}
                    onClick={() => setOthers('soft')}
                  >
                    小聲陪著
                  </button>
                  <button
                    role="radio"
                    aria-checked={others === 'none'}
                    className={others === 'none' ? 'toggle on' : 'toggle'}
                    onClick={() => setOthers('none')}
                  >
                    不要
                  </button>
                </div>
              )}
            </section>
          )}

          {pickRange && (
            <section>
              <h3>範圍</h3>
              <div className="export-voices" role="group" aria-label="快速選擇範圍">
                <button className={wholePiece ? 'toggle on' : 'toggle'} aria-pressed={wholePiece} onClick={() => setRange(null)}>
                  整首
                </button>
                {selection && (
                  <button
                    className={onSelection ? 'toggle on' : 'toggle'}
                    aria-pressed={onSelection}
                    onClick={() => setRange(selection)}
                  >
                    譜上選取的第 {selection.from}–{selection.to} 小節
                  </button>
                )}
              </div>
              <div className="export-range">
                <label>
                  第
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={last}
                    value={from}
                    placeholder="1"
                    onChange={(e) => setFrom(e.target.value)}
                    aria-label="從第幾小節"
                  />
                </label>
                <label>
                  到
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={last}
                    value={to}
                    placeholder={String(last)}
                    onChange={(e) => setTo(e.target.value)}
                    aria-label="到第幾小節"
                  />
                  小節
                </label>
              </div>
            </section>
          )}

          {audio && (
            <section>
              <h3>速度</h3>
              <div className="export-voices" role="group" aria-label="快速選擇速度">
                {[
                  { label: '原速', value: baseTempo },
                  { label: '慢一點', value: Math.round(baseTempo * 0.85) },
                  { label: '很慢', value: Math.round(baseTempo * 0.7) },
                ].map((p) => (
                  <button
                    key={p.label}
                    className={tempoN === p.value ? 'toggle on' : 'toggle'}
                    aria-pressed={tempoN === p.value}
                    onClick={() => setTempo(p.value === baseTempo ? '' : String(p.value))}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="export-range">
                <label>
                  ♩ =
                  <input
                    type="number"
                    inputMode="numeric"
                    min={20}
                    max={300}
                    value={tempo}
                    placeholder={String(baseTempo)}
                    onChange={(e) => setTempo(e.target.value)}
                    aria-label="每分鐘幾拍"
                  />
                </label>
              </div>
            </section>
          )}

          <section>
            <h3>檔名</h3>
            <div className="file-name">
              <input
                value={name}
                placeholder={defaultName()}
                onChange={(e) => setName(e.target.value)}
                aria-label="檔名"
                spellCheck={false}
              />
              <span className="format-ext">{fmt.ext}</span>
            </div>
          </section>

          <section className="share-row">
            <h3>或是直接分享</h3>
            <div className="share-expiry">
              連結有效
              <div className="segmented small" role="radiogroup" aria-label="連結有效期限">
                {SHARE_EXPIRIES.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    role="radio"
                    aria-checked={props.shareExpiry === x.id}
                    className={props.shareExpiry === x.id ? 'on' : ''}
                    onClick={() => props.onShareExpiry(x.id)}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="share-file">
              <button className="ghost" onClick={() => props.onCopyLink(src)} disabled={props.sharing}>
                {props.sharing ? '產生連結中…' : '🔗 複製分享連結'}
              </button>
              {canShareFile() && (
                <button className="ghost" onClick={() => void shareScoreFile(src)}>
                  ↗ 用手機分享檔案
                </button>
              )}
            </div>
            <p className="setting-note">
              分享時會存一份在 Legato 網站上，換成一條短網址，期限內拿到連結的人都打得開；對方打開後，譜就存進他的譜庫，之後不受期限影響。
            </p>
          </section>
        </div>

        <footer className="modal-foot">
          <span className="setting-note" role="status">
            {busy ?? (pickVoices && chosen.length === 0 ? '至少選一個聲部。' : summary.join(' · '))}
          </span>
          {changed && !busy && (
            <button className="ghost" onClick={resetOptions} title="聲部、範圍、速度、檔名全部回到預設">
              ↺ 重設
            </button>
          )}
          <button onClick={onClose} disabled={!!busy}>
            取消
          </button>
          <button
            className="primary"
            disabled={!!busy || (pickVoices && chosen.length === 0)}
            onClick={() => void exportNow()}
          >
            {busy ? '匯出中…' : sheet ? '預覽並下載…' : '⬇ 匯出'}
          </button>
        </footer>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { fileTitle, safeName, saveFile } from '../legato/download';
import { exportInfo, toMidi, toMusicXml, toStandardAbc } from '../legato/export';
import { toMp3 } from '../legato/audioExport';
import { scoreTitle } from '../legato/library';
import './ExportDialog.css';
import { SheetPreview } from './SheetPreview';
import { t as tr } from '../i18n';
import { closeDialog, toast, useUi } from '../app/uiStore';


type Format = 'mp3' | 'pdf' | 'png' | 'jpg' | 'legato' | 'musicxml' | 'midi' | 'abc';

const FORMATS: { id: Format; label: string; ext: string; type: string; desc: string }[] = [
  { id: 'mp3', label: 'MP3', ext: '.mp3', type: 'audio/mpeg', desc: tr("練習音檔：手機點開就能聽，可傳 LINE") },
  { id: 'pdf', label: 'PDF', ext: '.pdf', type: 'application/pdf', desc: tr("列印用：A4 分好頁，每頁都是完整的一行行譜") },
  { id: 'png', label: 'PNG', ext: '.png', type: 'image/png', desc: tr("圖片，一頁一張（多頁打包成 ZIP），最清晰") },
  { id: 'jpg', label: 'JPG', ext: '.jpg', type: 'image/jpeg', desc: tr("圖片，一頁一張（多頁打包成 ZIP），檔案較小") },
  {
    id: 'musicxml',
    label: 'MusicXML',
    ext: '.musicxml',
    type: 'application/vnd.recordare.musicxml+xml',
    desc: tr("給打譜軟體：Sibelius、MuseScore、Finale、Dorico"),
  },
  { id: 'midi', label: 'MIDI', ext: '.mid', type: 'audio/midi', desc: tr("給音樂軟體：GarageBand、Logic、Cubase") },
  {
    id: 'legato',
    label: tr("Legato 檔"),
    ext: '.legato.txt',
    type: 'text/plain;charset=utf-8',
    desc: tr("備份或轉傳，對方可以匯入他的譜庫"),
  },
  { id: 'abc', label: 'ABC', ext: '.abc', type: 'text/plain;charset=utf-8', desc: tr("純文字樂譜，EasyABC 等 ABC 工具可開") },
];

const FORMAT_KEY = 'legato.exportFormat';

function initialFormat(): Format {
  const saved = localStorage.getItem(FORMAT_KEY);
  return FORMATS.some((f) => f.id === saved) ? (saved as Format) : 'musicxml';
}

export function ExportDialog(props: {
  src: string;
  /** The practice selection on the score, offered as the MIDI range. */
  selection: { from: number; to: number } | null;
  /** The tempo the score is being played at (quarter notes per minute). */
  tempo?: number;
}) {
  const open = useUi((s) => s.export);
  const target = useUi((s) => s.exportTarget);
  return (
    <ExportDialogBody
      key={target?.id ?? 'current'}
      open={open}
      onClose={() => closeDialog('export')}
      src={target?.src ?? props.src}
      selection={target ? null : props.selection}
      tempo={target ? undefined : props.tempo}
      onMessage={toast}
    />
  );
}

function ExportDialogBody(props: {
  open: boolean;
  onClose: () => void;
  src: string;
  /** The practice selection on the score, offered as the MIDI range. */
  selection: { from: number; to: number } | null;
  /** The tempo the score is being played at (quarter notes per minute). */
  tempo?: number;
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
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog('export');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy]);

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
      pickVoices && !allChosen ? `${chosen.map((v) => v.name).join('+')}${backing ? tr(" 加強") : ''}` : '',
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
      setBusy(tr("準備中…"));
      try {
        const blob = await toMp3(src, { voices: voiceIdx, others, from: fromN, to: toN, tempo: tempoN }, setBusy);
        saveFile(fileName, blob, fmt.type);
        onMessage(tr("已下載 MP3"));
        onClose();
      } catch (err) {
        onMessage(tr("MP3 匯出失敗：{message}", { message: (err as Error).message }));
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
      onMessage(tr("已下載 {label}", { label: fmt.label }));
      onClose();
    } catch (err) {
      onMessage(tr("匯出失敗：{message}", { message: (err as Error).message }));
    }
  };

  const summary = [
    pickVoices
      ? allChosen
        ? tr("全部聲部")
        : `${chosen.map((v) => v.name).join('、')}${backing ? tr("加強，其他小聲") : ''}`
      : '',
    pickRange ? (wholePiece ? tr("整首") : tr("第 {fromN}–{toN} 小節", { fromN: fromN, toN: toN })) : '',
    audio ? `♩ = ${tempoN}` : '',
    format === 'musicxml' || format === 'midi' || format === 'abc' ? tr("實際音高") : '',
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
            onMessage(tr(m));
            setPreview(null);
            if (!m.startsWith(tr("匯出失敗"))) onClose();
          }}
        />
      )}
      <div className="modal-backdrop" onClick={() => !busy && onClose()} />
      <div className="modal export-dialog" role="dialog" aria-modal="true" aria-label={tr("下載與匯出")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("下載與匯出")}</h2>
            <span className="modal-sub">{scoreTitle(src)}</span>
          </div>
          <button className="icon" onClick={onClose} disabled={!!busy} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>

        <div className="modal-body">
          <section>
            <h3>{tr("格式")}</h3>
            <div className="format-list" role="radiogroup" aria-label={tr("檔案格式")}>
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
              <h3>{tr("聲部")}</h3>
              <div className="export-voices" role="group" aria-label={tr("要包含的聲部")}>
                <button
                  className={allChosen ? 'toggle on' : 'toggle'}
                  aria-pressed={allChosen}
                  onClick={() => setExcluded(allChosen ? new Set(voices) : new Set())}
                >
                  {tr("全部")}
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
                <div className="export-voices export-others" role="radiogroup" aria-label={tr("其他聲部")}>
                  <span className="export-label">{tr("其他聲部")}</span>
                  <button
                    role="radio"
                    aria-checked={others === 'soft'}
                    className={others === 'soft' ? 'toggle on' : 'toggle'}
                    onClick={() => setOthers('soft')}
                  >
                    {tr("小聲陪著")}
                  </button>
                  <button
                    role="radio"
                    aria-checked={others === 'none'}
                    className={others === 'none' ? 'toggle on' : 'toggle'}
                    onClick={() => setOthers('none')}
                  >
                    {tr("不要")}
                  </button>
                </div>
              )}
            </section>
          )}

          {pickRange && (
            <section>
              <h3>{tr("範圍")}</h3>
              <div className="export-voices" role="group" aria-label={tr("快速選擇範圍")}>
                <button className={wholePiece ? 'toggle on' : 'toggle'} aria-pressed={wholePiece} onClick={() => setRange(null)}>
                  {tr("整首")}
                </button>
                {selection && (
                  <button
                    className={onSelection ? 'toggle on' : 'toggle'}
                    aria-pressed={onSelection}
                    onClick={() => setRange(selection)}
                  >
                    {tr("譜上選取的第 {from}–{to} 小節", { from: selection.from, to: selection.to })}
                  </button>
                )}
              </div>
              <div className="export-range">
                <label>
                  {tr("第")}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={last}
                    value={from}
                    placeholder="1"
                    onChange={(e) => setFrom(e.target.value)}
                    aria-label={tr("從第幾小節")}
                  />
                </label>
                <label>
                  {tr("到")}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={last}
                    value={to}
                    placeholder={String(last)}
                    onChange={(e) => setTo(e.target.value)}
                    aria-label={tr("到第幾小節")}
                  />
                </label>
              </div>
            </section>
          )}

          {audio && (
            <section>
              <h3>{tr("速度")}</h3>
              <div className="export-voices" role="group" aria-label={tr("快速選擇速度")}>
                {[
                  { label: tr("原速"), value: baseTempo },
                  { label: tr("慢一點"), value: Math.round(baseTempo * 0.85) },
                  { label: tr("很慢"), value: Math.round(baseTempo * 0.7) },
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
                    aria-label={tr("每分鐘幾拍")}
                  />
                </label>
              </div>
            </section>
          )}

          <section>
            <h3>{tr("檔名")}</h3>
            <div className="file-name">
              <input
                value={name}
                placeholder={defaultName()}
                onChange={(e) => setName(e.target.value)}
                aria-label={tr("檔名")}
                spellCheck={false}
              />
              <span className="format-ext">{fmt.ext}</span>
            </div>
          </section>

        </div>

        <footer className="modal-foot">
          <span className="setting-note" role="status">
            {busy ?? (pickVoices && chosen.length === 0 ? tr("至少選一個聲部。") : summary.join(' · '))}
          </span>
          {changed && !busy && (
            <button className="ghost" onClick={resetOptions} title={tr("聲部、範圍、速度、檔名全部回到預設")}>
              {tr("↺ 重設")}
            </button>
          )}
          <button onClick={onClose} disabled={!!busy}>
            {tr("取消")}
          </button>
          <button
            className="primary"
            disabled={!!busy || (pickVoices && chosen.length === 0)}
            onClick={() => void exportNow()}
          >
            {busy ? tr("匯出中…") : sheet ? tr("預覽並下載…") : tr("⬇ 匯出")}
          </button>
        </footer>
      </div>
    </div>
  );
}

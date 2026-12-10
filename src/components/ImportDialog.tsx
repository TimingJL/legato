// "Import a file": a window to drop a file onto (or pick one). Dropping is
// handled by the page's own drag-and-drop import (App), which works anywhere;
// this window just gives it an obvious place and lists what can come in.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OMR_URL } from '../legato/omr';
import './ImportDialog.css';
import { t as tr } from '../i18n';


export const IMPORT_ACCEPT =
  '.legato.txt,.txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif';

const KINDS: { name: string; ext: string; note: string }[] = [
  { name: tr("Legato 檔"), ext: '.legato.txt', note: tr("從 Legato 下載或別人傳來的譜") },
  { name: 'MusicXML', ext: '.musicxml .mxl .xml', note: tr("MuseScore、Sibelius、Finale 匯出的檔案") },
  { name: 'ABC', ext: '.abc', note: tr("ABC 記譜法的文字檔") },
  { name: tr("PDF、照片"), ext: '.pdf .jpg .png .heic', note: tr("自動辨識成譜，請再對照原譜檢查") },
];

export function ImportDialog(props: { open: boolean; onClose: () => void; onFile: (file: File) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [hot, setHot] = useState(false);

  const { open, onClose } = props;
  useEffect(() => {
    if (!open) return;
    setHot(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!props.open) return null;
  // On <body>: the library drawer slides with a transform, which would pin a
  // fixed-position window inside it.
  return createPortal(
    <div className="modal-root open">
      <div className="modal-backdrop" onClick={props.onClose} />
      <div className="modal import-dialog" role="dialog" aria-modal="true" aria-label={tr("匯入檔案")}>
        <header className="modal-head">
          <h2>{tr("匯入檔案")}</h2>
          <button className="icon" onClick={props.onClose} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          <button
            type="button"
            className={`import-drop${hot ? ' hot' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragEnter={() => setHot(true)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHot(false);
            }}
          >
            <strong>{tr("把檔案拖到這裡")}</strong>
            <span>{tr("或點這裡選擇檔案")}</span>
          </button>
          <ul className="import-kinds">
            {KINDS.map((k) => (
              <li key={k.name}>
                <span className="import-kind-name">{k.name}</span>
                <code>{k.ext}</code>
                <span className="import-kind-note">{k.note}</span>
              </li>
            ))}
          </ul>
          {OMR_URL && <p className="setting-note">{tr("辨識時檔案暫時傳到伺服器，一小時內刪除。")}</p>}
        </div>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept={IMPORT_ACCEPT}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) props.onFile(file);
          }}
        />
      </div>
    </div>,
    document.body,
  );
}

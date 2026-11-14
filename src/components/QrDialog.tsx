// A share link as a QR code: scan it from the screen to add the score to your
// library. The PNG goes into a newsletter or a group chat.
import { useEffect, useMemo } from 'react';
import { makeQr, qrPath, qrPng } from '../legato/qr';
import { saveFile } from '../legato/download';
import './QrDialog.css';
import { t as tr } from '../i18n';

const MARGIN = 4;

export function QrDialog(p: {
  url: string;
  title: string;
  /** Until when the link works, e.g. "11/15 21:00 前有效". */
  note: string;
  /** File name for the PNG, without extension. */
  fileName: string;
  onClose: () => void;
}) {
  const code = useMemo(() => makeQr(p.url), [p.url]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  const download = async () => {
    if (!code) return;
    saveFile(`${p.fileName} QR Code.png`, await qrPng(code, p.title, p.note), 'image/png');
  };

  return (
    <div className="modal-root open">
      <div className="modal-backdrop" onClick={p.onClose} />
      <div className="modal qr-dialog" role="dialog" aria-modal="true" aria-label={tr('QR Code')}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr('QR Code')}</h2>
            <span className="modal-sub">{p.title}</span>
          </div>
          <button className="icon" onClick={p.onClose} aria-label={tr('關閉')}>
            ✕
          </button>
        </header>
        <div className="modal-body qr-body">
          {code ? (
            <>
              <svg
                className="qr-code"
                viewBox={`0 0 ${code.size + MARGIN * 2} ${code.size + MARGIN * 2}`}
                shapeRendering="crispEdges"
                role="img"
                aria-label={tr('分享連結的 QR Code')}
              >
                <rect width="100%" height="100%" fill="#fff" />
                <path d={qrPath(code, MARGIN)} fill="#111" />
              </svg>
              <p className="qr-note">{p.note}</p>
              <p className="setting-note">{tr('用手機相機掃描，譜就會加進對方的譜庫。')}</p>
            </>
          ) : (
            <p className="qr-too-long">
              {tr(
                '這條連結太長，做成 QR Code 會掃不出來。短網址服務現在用不了，請改用「複製連結」或下載的 Legato 檔。',
              )}
            </p>
          )}
        </div>
        {code && (
          <footer className="modal-foot">
            <span className="setting-note" />
            <button className="primary" onClick={() => void download()}>
              {tr('⬇ 下載圖片')}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

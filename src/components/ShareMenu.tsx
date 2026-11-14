// The share button's menu: how long the link stays open, then copy it or show it as a QR code.
import { useEffect, useRef, useState } from 'react';
import { SHARE_EXPIRIES, type ShareExpiry } from '../legato/shareExpiry';
import type { SharedLink } from '../legato/share';
import './ShareMenu.css';
import { t as tr } from '../i18n';


export function ShareMenu(p: {
  /** Right edge and top of where the menu hangs from (the button). */
  at: { left: number; top: number };
  expiry: ShareExpiry;
  onExpiry: (x: ShareExpiry) => void;
  busy: boolean;
  /** The link made for this score and lifetime, once there is one. */
  link: SharedLink | null;
  closesNote: (link: SharedLink) => string;
  onCopy: () => void;
  /** Show the link as a QR code (making the link first if needed). */
  onQr: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(p.at.left);

  // Hang from the button's right edge, but stay on screen.
  useEffect(() => {
    const w = panel.current?.offsetWidth ?? 260;
    setLeft(Math.max(8, Math.min(p.at.left - w, window.innerWidth - w - 8)));
  }, [p.at.left]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!panel.current?.contains(t) && !t.closest(tr("[aria-label=\"分享\"]"))) p.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [p]);

  return (
    <div ref={panel} className="share-menu" role="dialog" aria-label={tr("分享")} style={{ left, top: p.at.top }}>
      <div className="share-menu-title">{tr("分享這份譜")}</div>
      <div className="share-menu-row">
        <span>{tr("連結有效")}</span>
        <div className="segmented small" role="radiogroup" aria-label={tr("連結有效期限")}>
          {SHARE_EXPIRIES.map((x) => (
            <button
              key={x.id}
              role="radio"
              aria-checked={p.expiry === x.id}
              className={p.expiry === x.id ? 'on' : ''}
              onClick={() => p.onExpiry(x.id)}
            >
              {tr(x.label)}
            </button>
          ))}
        </div>
      </div>
      {p.link && (
        <div className="share-menu-link">
          <input
            readOnly
            value={p.link.url}
            aria-label={tr("分享連結")}
            // A new link: focused and selected, ready to copy by hand too.
            key={p.link.url}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
          />
          <span className="share-menu-closes">{tr("已複製 ·")} {p.closesNote(p.link)}</span>
        </div>
      )}
      <div className="share-menu-actions">
        <button className="primary" disabled={p.busy} onClick={p.onCopy}>
          {p.busy ? tr("產生連結中…") : tr("🔗 複製連結")}
        </button>
      </div>
      <button className="ghost share-menu-qr" disabled={p.busy} onClick={p.onQr}>
        {tr("顯示 QR Code")}
      </button>
      <p className="share-menu-note">{tr("對方要在期限內打開。打開後譜就存進他的譜庫，之後不受期限影響。")}</p>
    </div>
  );
}

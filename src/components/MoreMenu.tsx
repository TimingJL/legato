// Phones: share, download and the light/dark switch fold into one "⋯" menu in
// the top bar (on wider screens they are buttons of their own).
import { useEffect, useRef, useState } from 'react';
import { DownloadIcon, MoonIcon, MoreIcon, ShareIcon, SunIcon } from './Icons';
import './MoreMenu.css';
import { t as tr } from '../i18n';


export function MoreMenu(p: {
  dark: boolean;
  /** Open the share menu, hanging from here. */
  onShare: (at: { left: number; top: number }) => void;
  onDownload: () => void;
  onTheme: () => void;
  lang: 'zh' | 'en';
  onLang: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="more-menu mobile-only" ref={wrap}>
      <button className="icon" onClick={() => setOpen((o) => !o)} aria-label={tr("更多")} aria-expanded={open} title={tr("更多")}>
        <MoreIcon />
      </button>
      {open && (
        <div className="more-menu-list" role="menu">
          <button
            role="menuitem"
            onClick={pick(() => {
              const r = wrap.current!.getBoundingClientRect();
              p.onShare({ left: r.right, top: r.bottom + 6 });
            })}
          >
            <ShareIcon /> {tr("分享")}
          </button>
          <button role="menuitem" onClick={pick(p.onDownload)}>
            <DownloadIcon /> {tr("下載與匯出")}
          </button>
          <button role="menuitem" onClick={pick(p.onTheme)}>
            {p.dark ? <SunIcon /> : <MoonIcon />} {p.dark ? tr("淺色模式") : tr("深色模式")}
          </button>
          <button role="menuitem" onClick={pick(p.onLang)}>
            {p.lang === 'zh' ? 'EN English' : '中 中文'}
          </button>
        </div>
      )}
    </div>
  );
}

// Phones: undo, redo, import-fix and edit fold into one button on the score bar.
import { useEffect, useRef, useState } from 'react';
import './MoreMenu.css';
import { t as tr } from '../i18n';

export function ScoreToolsMenu(p: {
  canUndo: boolean;
  canRedo: boolean;
  importing: boolean;
  canDelete: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onPatch: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onMetronome: () => void;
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
      <button
        type="button"
        className="toggle"
        onClick={() => setOpen((o) => !o)}
        aria-label={tr("工具")}
        aria-expanded={open}
        title={tr("工具")}
      >
        {tr("工具")}
      </button>
      {open && (
        <div className="more-menu-list" role="menu">
          <button role="menuitem" onClick={pick(p.onUndo)} disabled={!p.canUndo}>
            {tr("復原")}
          </button>
          <button role="menuitem" onClick={pick(p.onRedo)} disabled={!p.canRedo}>
            {tr("重做")}
          </button>
          <button role="menuitem" onClick={pick(p.onPatch)} disabled={p.importing}>
            {tr("用匯入修正")}
          </button>
          <button role="menuitem" onClick={pick(p.onMetronome)}>
            {tr("節拍器")}
          </button>
          <button role="menuitem" onClick={pick(p.onEdit)}>
            {tr("✎ 編輯")}
          </button>
          <button role="menuitem" className="danger" onClick={pick(p.onDelete)} disabled={!p.canDelete} title={tr("刪除選取的小節（Delete）")}>
            {tr("刪除選取的小節")}
          </button>
        </div>
      )}
    </div>
  );
}

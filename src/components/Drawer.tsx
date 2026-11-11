import { useEffect, type ReactNode } from 'react';
import { t as tr } from '../i18n';


export function Drawer(props: {
  side: 'left' | 'right';
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { open, onClose } = props;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div className={`drawer-root ${open ? 'open' : ''}`} inert={!open}>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className={`drawer ${props.side}`} role="dialog" aria-label={props.title}>
        <header className="drawer-head">
          <h2>{props.title}</h2>
          <button className="icon" onClick={onClose} aria-label={tr("關閉")}>✕</button>
        </header>
        <div className="drawer-body">{props.children}</div>
      </aside>
    </div>
  );
}

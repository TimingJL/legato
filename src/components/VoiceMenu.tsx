// Small menu that opens when a voice name on the score is clicked:
// rename, change instrument, listen alone / mute, delete.
import { useEffect, useRef, useState } from 'react';
import { instrumentGroups } from '../legato/instruments';
import { TRANSPOSITIONS } from '../legato/transpositions';
import { t as tr } from '../i18n';


export interface VoiceMenuProps {
  at: { left: number; top: number };
  name: string;
  instrument: string;
  solo: boolean;
  muted: boolean;
  canDelete: boolean;
  canUp: boolean;
  canDown: boolean;
  onMove: (dir: 1 | -1) => void;
  onDuplicate: () => void;
  onRename: (name: string) => void;
  onInstrument: (id: string) => void;
  transposition: string;
  onTransposition: (id: string) => void;
  onSolo: () => void;
  onMute: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function VoiceMenu(p: VoiceMenuProps) {
  const [name, setName] = useState(p.name);
  const [confirm, setConfirm] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(p.at);

  // Keep the panel on screen.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(p.at.left, window.innerWidth - r.width - 8)),
      top: r.bottom > window.innerHeight - 8 ? Math.max(8, p.at.top - r.height - 36) : p.at.top,
    });
  }, [p.at]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node)) p.onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onClose();
    };
    // Defer so the click that opened the menu doesn't close it.
    const t = window.setTimeout(() => window.addEventListener('mousedown', onDown), 0);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [p]);

  const commitName = () => {
    if (name.trim() && name.trim() !== p.name) p.onRename(name);
  };

  return (
    <div
      ref={panel}
      className="voice-menu"
      role="dialog"
      aria-label={tr("聲部「{name}」", { name: p.name })}
      style={{ left: pos.left, top: pos.top }}
    >
      <label className="vm-field">
        <span>{tr("名稱")}</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitName();
              p.onClose();
            }
          }}
        />
      </label>
      <label className="vm-field">
        <span>{tr("樂器")}</span>
        <select value={p.instrument} onChange={(e) => p.onInstrument(e.target.value)}>
          {instrumentGroups().map(([group, list]) => (
            <optgroup key={group} label={group}>
              {list.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="vm-field">
        <span>{tr("調")}</span>
        <select value={p.transposition} onChange={(e) => p.onTransposition(e.target.value)} title={tr("樂器調：例如 B♭ 小號、C 調小號、F 調法國號")}>
          {TRANSPOSITIONS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <div className="vm-row">
        <button type="button" className="toggle" disabled={!p.canUp} onClick={() => p.onMove(-1)} title={tr("在譜上往上移一個位置")}>
          {tr("↑ 上移")}
        </button>
        <button type="button" className="toggle" disabled={!p.canDown} onClick={() => p.onMove(1)} title={tr("在譜上往下移一個位置")}>
          {tr("↓ 下移")}
        </button>
      </div>
      <div className="vm-row">
        <button type="button" className={p.solo ? 'toggle on' : 'toggle'} aria-pressed={p.solo} onClick={p.onSolo}>
          {tr("只聽這部")}
        </button>
        <button type="button" className={p.muted ? 'toggle on' : 'toggle'} aria-pressed={p.muted} onClick={p.onMute}>
          {tr("靜音")}
        </button>
      </div>
      <button type="button" className="toggle" onClick={p.onDuplicate} title={tr("複製這個聲部（音符、歌詞、樂器），放在它下面，方便改幾個音")}>
        {tr("⧉ 複製這個聲部")}
      </button>
      {p.canDelete && (
        <button
          type="button"
          className={confirm ? 'vm-delete confirm' : 'vm-delete'}
          onClick={() => (confirm ? p.onDelete() : setConfirm(true))}
        >
          {confirm ? tr("再按一次確定刪除（可以 ⌘Z 復原）") : tr("刪除這個聲部")}
        </button>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { missingVoices, type PartScore } from '../legato/parts';

/** Tag field plus a checkbox menu. Checked voices show up as tags in the field. */
export function PartMenu(props: {
  voices: string[];
  parts: PartScore[];
  /** Saved part currently applied, if the checks match one. */
  activeId: string | null;
  /** Voice indexes on screen. Null means the whole score. */
  picked: number[] | null;
  onAll: () => void;
  onNone: () => void;
  onSaved: (id: string) => void;
  onToggle: (index: number) => void;
  onSave: (name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const allOn = props.picked === null;
  const checked = (i: number) => allOn || props.picked!.includes(i);
  const chosen = props.voices.map((voice, i) => ({ voice, i })).filter(({ i }) => checked(i));

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = field.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 12;
      setBox({
        left: r.left,
        top: r.bottom + 4,
        width: r.width,
        maxHeight: Math.max(160, Math.min(320, below)),
      });
    };
    place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (field.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const timer = window.setTimeout(() => window.addEventListener('mousedown', onDown), 0);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const save = () => {
    const label = name.trim() || chosen.map((c) => c.voice).join(' + ');
    if (!label || allOn) return;
    props.onSave(label);
    setName('');
  };

  return (
    <div className="part-settings">
      <div
        ref={field}
        className={open ? 'part-field open' : 'part-field'}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="要看的聲部"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        {chosen.length === 0 && <span className="part-placeholder">選擇聲部</span>}
        {chosen.map(({ voice, i }) => (
          <span key={`${i}:${voice}`} className="part-tag">
            {voice}
            <button
              type="button"
              aria-label={`拿掉${voice}`}
              onClick={(e) => {
                e.stopPropagation();
                props.onToggle(i);
              }}
            >
              ×
            </button>
          </span>
        ))}
        <span className="part-caret" aria-hidden>
          ▾
        </span>
      </div>

      {open && (
        <div
          ref={panel}
          className="part-drop"
          role="dialog"
          aria-label="勾選聲部"
          style={box ?? { left: 16, top: 80, width: 280, maxHeight: 320 }}
        >
          {props.parts.length > 0 && (
            <>
              <p className="part-drop-label">已儲存</p>
              <button
                type="button"
                className={allOn ? 'part-jump on' : 'part-jump'}
                onClick={() => props.onAll()}
              >
                總譜
              </button>
              {props.parts.map((part) => {
                const gone = missingVoices(part.voices, props.voices.map((n) => ({ name: n })));
                return (
                  <div key={part.id} className={part.id === props.activeId ? 'part-jump on' : 'part-jump'}>
                    <button
                      type="button"
                      title={gone.length ? `找不到：${gone.join('、')}` : part.voices.join('、')}
                      onClick={() => props.onSaved(part.id)}
                    >
                      {part.name}
                    </button>
                    <button
                      type="button"
                      className="part-x"
                      aria-label={`刪除${part.name}`}
                      onClick={() => {
                        if (confirm !== part.id) {
                          setConfirm(part.id);
                          return;
                        }
                        props.onDelete(part.id);
                        setConfirm(null);
                      }}
                    >
                      {confirm === part.id ? '刪除' : '×'}
                    </button>
                  </div>
                );
              })}
            </>
          )}

          <div className="part-bulk">
            <button type="button" onClick={props.onAll} disabled={allOn}>
              全選
            </button>
            <button type="button" onClick={props.onNone} disabled={chosen.length === 0}>
              全部清除
            </button>
          </div>
          <div className="part-checks" role="group">
            {props.voices.map((voice, i) => (
              <label key={`${i}:${voice}`}>
                <input type="checkbox" checked={checked(i)} onChange={() => props.onToggle(i)} />
                {voice}
              </label>
            ))}
          </div>

          <div className="part-save">
            <input
              value={name}
              placeholder={allOn ? '先取消不要的聲部' : '名稱，例如 Bass'}
              aria-label="分部名稱"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save();
              }}
            />
            <button type="button" onClick={save} disabled={allOn || chosen.length === 0}>
              儲存
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

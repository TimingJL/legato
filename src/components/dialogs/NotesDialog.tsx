// The reminders an import left at the top of the score, and parse errors:
// jump to each place, fix beat counts, re-check, or clear them.
import { useEffect } from 'react';
import { notePlace } from '../../legato/notePlace';
import { isBeatNote } from '../../app/headerNotes';
import { closeDialog, useUi } from '../../app/uiStore';
import { t as tr } from '../../i18n';

interface Props {
  title: string;
  /** The `//` reminder lines. */
  notes: string[];
  errors: string[];
  voiceNames: string[];
  onGoTo: (note: string) => void;
  onFix: (note: string) => void;
  onFixAll: () => void;
  onRecheck: () => void;
  onDropNotes: () => void;
}

export function NotesDialog({ title, notes, errors, voiceNames, onGoTo, onFix, onFixAll, onRecheck, onDropNotes }: Props) {
  const open = useUi((s) => s.notes);
  const onClose = () => closeDialog('notes');
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog('notes');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const warnCount = notes.length + errors.length;
  return (
    <div className={`modal-root ${open ? 'open' : ''}`} inert={!open}>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal notes-dialog" role="dialog" aria-modal="true" aria-label={tr("提醒")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("提醒")}</h2>
            <span className="modal-sub">{title}</span>
          </div>
          <button className="icon" onClick={onClose} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          {warnCount ? (
            <ul className="notes-list">
              {notes.map((n) =>
                notePlace(n, voiceNames) ? (
                  <li key={`n:${n}`} className="note-item">
                    <button className="note-link" onClick={() => onGoTo(n)} title={tr("捲到譜上這個地方")}>
                      {n}
                    </button>
                    {isBeatNote(n) && (
                      <button
                        className="note-fix"
                        onClick={() => onFix(n)}
                        title={tr("把這一小節的節奏調整成剛好一小節，後面的小節就會對齊")}
                      >
                        {tr("調整成剛好一小節")}
                      </button>
                    )}
                  </li>
                ) : (
                  <li key={`n:${n}`}>{n}</li>
                ),
              )}
              {errors.map((e) => (
                <li key={`e:${e}`} className="error">
                  {e}
                </li>
              ))}
            </ul>
          ) : (
            <p className="setting-note">{tr("這份譜沒有提醒。")}</p>
          )}
          {notes.length > 0 && (
            <p className="setting-note">{tr("匯入時留下的提醒，寫在原始文字最上面（「//」開頭的幾行）。看過就可以刪掉。")}</p>
          )}
        </div>
        {notes.length > 0 && (
          <footer className="modal-foot">
            <span />
            <button onClick={onRecheck} title={tr("用最新的規則重新檢查這份譜：能自動修正的會修好，其他的重新列出來")}>
              {tr("↻ 重新檢查並修正")}
            </button>
            {notes.filter(isBeatNote).length > 1 && (
              <button
                className="primary"
                onClick={onFixAll}
                title={tr("拍數不對的小節全部調整成剛好一小節；其他提醒要對照原譜，會留著")}
              >
                {tr("拍數全部修正（{n} 個）", { n: notes.filter(isBeatNote).length })}
              </button>
            )}
            <button
              onClick={() => {
                onDropNotes();
                onClose();
              }}
            >
              {tr("刪除這些提醒")}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

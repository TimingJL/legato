// The reminders an import left at the top of the score, and parse errors:
// jump to each place, fix beat counts, re-check, or clear them.
import { useEffect } from 'react';
import { notePlace } from '../../legato/notePlace';
import { scoreTitle } from '../../legato/library';
import { dropHeaderNotes, headerNotes, isBeatNote } from '../../app/headerNotes';
import { fixAllNotes, fixNote, recheckScore } from '../../app/scoreFixes';
import { setSrc } from '../../stores/library';
import { useScore } from '../../stores/score';
import { usePanel } from '../../stores/ui';
import { t as tr } from '../../i18n';

interface Props {
  /** Select a reminder's measures on the score and flash them (after `delay` ms). */
  onGoTo: (note: string, delay?: number) => void;
}

export function NotesDialog({ onGoTo }: Props) {
  const [open, onClose] = usePanel('notes');
  const src = useScore((s) => s.src);
  const parsed = useScore((s) => s.parsed);
  const notes = headerNotes(src);
  const errors = parsed.errors;
  const voiceNames = parsed.score.voices.map((v) => v.name);
  const title = scoreTitle(src);
  const warnCount = notes.length + errors.length;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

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
                        onClick={() => fixNote(n) && onGoTo(n, 400)}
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
            <button onClick={recheckScore} title={tr("用最新的規則重新檢查這份譜：能自動修正的會修好，其他的重新列出來")}>
              {tr("↻ 重新檢查並修正")}
            </button>
            {notes.filter(isBeatNote).length > 1 && (
              <button
                className="primary"
                onClick={fixAllNotes}
                title={tr("拍數不對的小節全部調整成剛好一小節；其他提醒要對照原譜，會留著")}
              >
                {tr("拍數全部修正（{n} 個）", { n: notes.filter(isBeatNote).length })}
              </button>
            )}
            <button
              onClick={() => {
                setSrc(dropHeaderNotes(src));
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

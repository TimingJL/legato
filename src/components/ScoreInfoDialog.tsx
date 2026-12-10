import { useEffect, useState } from 'react';
import { headerFileName } from '../legato/download';
import { setHeaderField } from '../legato/format';
import { scoreTitle } from '../legato/library';
import { t as tr } from '../i18n';
import { closeDialog, useUi } from '../app/uiStore';


const FIELDS = [
  { key: 'title', label: tr("曲名"), placeholder: tr("未命名的譜") },
  { key: 'composer', label: tr("作曲"), placeholder: tr("例如：L. v. Beethoven") },
  { key: 'lyricist', label: tr("作詞"), placeholder: '' },
  { key: 'arranger', label: tr("編曲"), placeholder: '' },
  { key: 'filename', label: tr("檔名"), placeholder: '' },
] as const;

type Key = (typeof FIELDS)[number]['key'];

function headerValue(src: string, key: Key): string {
  if (key === 'title') return src.match(/^#\s+(.+)$/m)?.[1].trim() ?? '';
  if (key === 'filename') return headerFileName(src);
  const head = src.split(/^\s*## /m)[0];
  return head.match(new RegExp(`^\\s*${key}\\s*:(.*)$`, 'im'))?.[1].trim() ?? '';
}

interface Props {
  src: string;
  onSave: (src: string) => void;
}

/** Edit the title, credits and file name, all kept in the score's header lines. */
export function ScoreInfoDialog({ src, onSave }: Props) {
  const open = useUi((s) => s.info);
  const onClose = () => closeDialog('info');
  const [values, setValues] = useState<Record<Key, string>>(() => read(src));

  useEffect(() => {
    if (open) setValues(read(src));
    // Only when it opens: typing must not be reset by the score re-rendering.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog('info');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const save = () => {
    let next = src;
    for (const f of FIELDS) {
      if (values[f.key].trim() !== headerValue(src, f.key)) next = setHeaderField(next, f.key, values[f.key]);
    }
    onSave(next);
    onClose();
  };

  return (
    <div className={`modal-root ${open ? 'open' : ''}`} inert={!open}>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal info-dialog" role="dialog" aria-modal="true" aria-label={tr("曲目資訊")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("曲目資訊")}</h2>
          </div>
          <button className="icon" onClick={onClose} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>
        <form
          className="modal-body info-fields"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {FIELDS.map((f) => (
            <label key={f.key}>
              <span>{f.label}</span>
              <input
                value={values[f.key]}
                placeholder={f.key === 'filename' ? values.title.trim() || scoreTitle(src) : f.placeholder}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            </label>
          ))}
          <p className="setting-note">{tr("檔名是下載、分享時用的名字，空白就用曲名。")}</p>
          <button type="submit" hidden />
        </form>
        <footer className="modal-foot">
          <button className="ghost" onClick={onClose}>
            {tr("取消")}
          </button>
          <button onClick={save}>{tr("儲存")}</button>
        </footer>
      </div>
    </div>
  );
}

function read(src: string): Record<Key, string> {
  return Object.fromEntries(FIELDS.map((f) => [f.key, headerValue(src, f.key)])) as Record<Key, string>;
}

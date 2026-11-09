import { useRef, useState } from 'react';
import { Drawer } from './Drawer';
import { actions, scoreTitle, type Library } from '../legato/library';
import { OMR_URL } from '../legato/omr';
export function LibraryDrawer(props: {
  open: boolean;
  onClose: () => void;
  lib: Library;
  setLib: (fn: (lib: Library) => Library) => void;
  /** Import a text score, PDF, or image into the current project. */
  onImport: (file: File) => void;
  /** Open the "convert with your own AI chat" panel. */
  onExternalAi: () => void;
  /** Open the download / export dialog for a score. */
  onExport: (doc: { id: string; src: string }) => void;
  importing: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { lib, setLib } = props;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const open = (projectId: string, scoreId: string) => {
    setLib((l) => actions.open(l, projectId, scoreId));
    props.onClose();
  };

  // Two-step delete: first click arms, second click deletes.
  const confirmButton = (id: string, onConfirm: () => void, label = '刪除') =>
    confirming === id ? (
      <button
        className="danger small"
        onClick={() => {
          onConfirm();
          setConfirming(null);
        }}
        onBlur={() => setConfirming(null)}
        autoFocus
      >
        確定刪除？
      </button>
    ) : (
      <button className="ghost small" onClick={() => setConfirming(id)} title={label}>
        🗑
      </button>
    );

  return (
    <Drawer side="left" open={props.open} onClose={props.onClose} title="譜庫">
      <button
        className="import"
        onClick={() => fileRef.current?.click()}
        disabled={props.importing}
      >
        {props.importing ? '辨識中…' : '⬆ 匯入檔案'}
      </button>
      <button
        className="import secondary"
        onClick={() => {
          props.onClose();
          props.onExternalAi();
        }}
        title="用你自己的 ChatGPT、Gemini 或 Claude 把照片／PDF 轉成譜"
      >
        📷 用 ChatGPT／Gemini 轉換照片
      </button>
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            props.onImport(file);
            props.onClose();
          }
        }}
      />
      <p className="drawer-note">
        可以匯入 Legato 文字檔、ABC（.abc）、MusicXML（.musicxml、.mxl），或樂譜的 PDF、照片（自動辨識）。也可以直接把檔案拖進網頁。
      </p>
      <p className="drawer-note privacy-note">
        🔒 譜只存在這個瀏覽器，不會上傳雲端；清除瀏覽資料會不見，請記得備份。
        {OMR_URL && (
          <>
            {' '}
            用 Audiveris 辨識 PDF 或圖片時，檔案會傳到辨識伺服器，一小時內刪除；辨識使用{' '}
            <a href="https://github.com/Audiveris/audiveris" target="_blank" rel="noreferrer">
              Audiveris
            </a>
            （AGPL 開放原始碼）。
          </>
        )}
      </p>
      {lib.projects.map((p) => (
        <section className="project" key={p.id}>
          <div className="project-head">
            {renaming === p.id ? (
              <input
                className="rename"
                defaultValue={p.name}
                autoFocus
                onBlur={(e) => {
                  setLib((l) => actions.renameProject(l, p.id, e.target.value));
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
                aria-label="專案名稱"
              />
            ) : (
              <button className="project-name" onClick={() => setRenaming(p.id)} title="點一下改名">
                📁 {p.name}
              </button>
            )}
            {confirmButton(p.id, () => setLib((l) => actions.deleteProject(l, p.id)), '刪除專案')}
          </div>
          <ul className="score-list">
            {p.scores.map((s) => {
              const active = lib.current.scoreId === s.id;
              return (
                <li key={s.id} className={active ? 'active' : ''}>
                  <button className="score-item" onClick={() => open(p.id, s.id)}>
                    {scoreTitle(s.src)}
                  </button>
                  <button
                    className="ghost small"
                    onClick={() => setLib((l) => actions.duplicateScore(l, p.id, s.id))}
                    title="複製一份"
                  >
                    ⧉
                  </button>
                  <button
                    className="ghost small"
                    onClick={() => props.onExport({ id: s.id, src: s.src })}
                    title="下載或匯出這份譜"
                  >
                    ⬇
                  </button>
                  {confirmButton(s.id, () => setLib((l) => actions.deleteScore(l, p.id, s.id)))}
                </li>
              );
            })}
          </ul>
          <button
            className="link add"
            onClick={() => {
              setLib((l) => actions.addScore(l, p.id));
              props.onClose();
            }}
          >
            ＋ 新的譜
          </button>
        </section>
      ))}
      <button
        className="add-project"
        onClick={() => setLib((l) => actions.addProject(l))}
      >
        ＋ 新專案
      </button>
    </Drawer>
  );
}

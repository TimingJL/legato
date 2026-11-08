import { useRef, useState } from 'react';
import { Drawer } from './Drawer';
import { actions, scoreTitle, type Library } from '../legato/library';
import { downloadScore } from '../legato/download';

export function LibraryDrawer(props: {
  open: boolean;
  onClose: () => void;
  lib: Library;
  setLib: (fn: (lib: Library) => Library) => void;
  /** Called after a new score is created (new score, new project, or copy). */
  onCreate: () => void;
  /** Import a text score, PDF, or image into the current project. */
  onImport: (file: File) => void;
  /** Open the "convert with your own AI chat" panel. */
  onExternalAi: () => void;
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
        accept=".txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif"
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
        可以匯入 Legato 文字檔、ABC（.abc）、MusicXML（.musicxml、.mxl），或樂譜的 PDF、照片（自動辨識）。專案和譜都存在這台裝置的瀏覽器裡。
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
                    onClick={() => {
                      setLib((l) => actions.duplicateScore(l, p.id, s.id));
                      props.onCreate();
                    }}
                    title="複製一份"
                  >
                    ⧉
                  </button>
                  <button className="ghost small" onClick={() => downloadScore(s.src)} title="下載這份譜（.legato.txt）">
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
              props.onCreate();
              props.onClose();
            }}
          >
            ＋ 新的譜
          </button>
        </section>
      ))}
      <button
        className="add-project"
        onClick={() => {
          setLib((l) => actions.addProject(l));
          props.onCreate();
        }}
      >
        ＋ 新專案
      </button>
    </Drawer>
  );
}

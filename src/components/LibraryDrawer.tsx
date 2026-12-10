import { openExport, usePanel } from '../stores/ui';
import { useEffect, useState } from 'react';
import { Drawer } from './Drawer';
import { actions, scoreTitle } from '../legato/library';
import { updateLibrary, useLibrary } from '../stores/library';
import { importScoreFile, useImporter } from '../stores/importer';
import { OMR_URL } from '../legato/omr';
import { ImportDialog } from './ImportDialog';
import './LibraryDrawer.css';
import { t as tr } from '../i18n';


const CONTACT_NAME = 'Taiming';
const CONTACT_EMAIL = 'eefozeo@gmail.com';
/** The library: projects and scores in this browser, import, and export. */
export function LibraryDrawer() {
  const [isOpen, close] = usePanel('library');
  const importing = useImporter((s) => s.importing !== null);
  /** Export a score: the open one exports with its practice range and tempo. */
  const exportScore = (doc: { id: string; src: string }) => {
    close();
    openExport(doc.id === useLibrary.getState().lib.current.scoreId ? null : doc);
  };
  const [importOpen, setImportOpen] = useState(false);
  const lib = useLibrary((s) => s.lib);
  const setLib = updateLibrary;
  // A file dropped anywhere is imported by the page itself, which closes the
  // library; the import window goes with it.
  useEffect(() => {
    if (!isOpen) setImportOpen(false);
  }, [isOpen]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  const open = (projectId: string, scoreId: string) => {
    setLib((l) => actions.open(l, projectId, scoreId));
    close();
  };

  // Two-step delete: first click arms, second click deletes.
  const confirmButton = (id: string, onConfirm: () => void, label = tr("刪除")) =>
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
        {tr("確定刪除？")}
      </button>
    ) : (
      <button className="ghost small" onClick={() => setConfirming(id)} title={label}>
        🗑
      </button>
    );

  return (
    <Drawer side="left" open={isOpen} onClose={close} title={tr("譜庫")}>
      <div className="import-row">
        <button
          className="import"
          onClick={() => setImportOpen(true)}
          disabled={importing}
        >
          <span>{importing ? tr("辨識中…") : tr("⬆ 匯入檔案")}</span>
          {!importing && <span className="import-ext">.legato.txt .abc .mxl .pdf .jpg</span>}
        </button>
        <button
          className={`icon${help ? ' on' : ''}`}
          aria-expanded={help}
          aria-label={tr("匯入與資料說明")}
          title={tr("匯入與資料說明")}
          onClick={() => setHelp((v) => !v)}
        >
          ⓘ
        </button>
      </div>
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onFile={(file) => {
          setImportOpen(false);
          importScoreFile(file);
          close();
        }}
      />
      <p className="drawer-note privacy-note">
        {tr("🔒 你的專案和譜只存在這個瀏覽器，不會被收集或外流。")}
        {OMR_URL && tr("辨識時檔案暫時傳到伺服器，一小時內刪除。")}
        {tr("清除瀏覽資料會消失，請記得備份。")}
      </p>
      {help && (
        <div className="drawer-help">
          <p>{tr("可以匯入 Legato 文字檔、ABC、MusicXML，或樂譜的 PDF、照片（自動辨識）。也可以直接把檔案拖進網頁。")}</p>
          <p>
            {tr("想在自己的電腦上辨識 PDF 或照片：下載並安裝")}{' '}
            <a href="https://audiveris.com/" target="_blank" rel="noreferrer">
              Audiveris
            </a>
            {tr("，轉成 MusicXML 再匯入。檔案不會離開你的電腦。")}
          </p>
        </div>
      )}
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
                aria-label={tr("專案名稱")}
              />
            ) : (
              <button className="project-name" onClick={() => setRenaming(p.id)} title={tr("點一下改名")}>
                📁 {p.name}
              </button>
            )}
            {confirmButton(p.id, () => setLib((l) => actions.deleteProject(l, p.id)), tr("刪除專案"))}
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
                    title={tr("複製一份")}
                  >
                    ⧉
                  </button>
                  <button
                    className="ghost small"
                    onClick={() => exportScore({ id: s.id, src: s.src })}
                    title={tr("下載或匯出這份譜")}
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
              close();
            }}
          >
            {tr("＋ 新的譜")}
          </button>
        </section>
      ))}
      <button
        className="add-project"
        onClick={() => setLib((l) => actions.addProject(l))}
      >
        {tr("＋ 新專案")}
      </button>
      <footer className="library-about">
        <p className="drawer-note">
          {tr("Legato：看五線譜、分聲部練習。由")} {CONTACT_NAME} {tr("製作；有問題、建議或想合作，歡迎來信：")}
        </p>
        <a className="contact" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(tr("Legato 意見回饋"))}`}>
          ✉ {CONTACT_EMAIL}
        </a>
      </footer>
    </Drawer>
  );
}

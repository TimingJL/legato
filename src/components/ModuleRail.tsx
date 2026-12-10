import { useEffect, useMemo, useRef } from 'react';
import abcjs from 'abcjs';
import { parseLegato } from '../legato/format';
import type { ScoreModule } from '../legato/modules';
import {
  addPatchFiles,
  beginModule,
  beginPatch,
  cancelModuleName,
  closePatch,
  commitModuleName,
  dropModule,
  movePatchFile,
  removePatchFile,
  setInsertBefore,
  setInsertWhere,
  setModuleDraft,
  setPatchFrom,
  setPatchHot,
  setPatchMode,
  setPatchTo,
  useImporter,
} from '../stores/importer';
import { t as tr } from '../i18n';


function isRecognizable(file: File): boolean {
  return file.type.startsWith('image/') || file.type === 'application/pdf' || /\.(heic|heif|pdf)$/i.test(file.name);
}

function ModuleThumb({ src }: { src: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const abc = useMemo(() => parseLegato(src).abc, [src]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.replaceChildren();
    if (!abc.trim()) return;
    abcjs.renderAbc(root, abc, {
      staffwidth: 220,
      responsive: 'resize',
      paddingtop: 2,
      paddingbottom: 2,
      selectionColor: 'transparent',
    });
  }, [abc]);
  return <div className="module-thumb" ref={ref} />;
}

/** The "用匯入修正" panel: replace or insert measures from new files or from a module imported before. */
export function ModuleRail({ totalMeasures }: { totalMeasures: number }) {
  const state = useImporter();
  const fileInput = useRef<HTMLInputElement>(null);
  if (!state.railOpen) return null;
  // The panel's controls, from the importer store.
  const props = {
    totalMeasures,
    modules: state.modules,
    mode: state.mode,
    onMode: setPatchMode,
    from: state.from,
    onFrom: setPatchFrom,
    to: state.to,
    onTo: setPatchTo,
    where: state.where,
    onWhere: setInsertWhere,
    before: state.before,
    onBefore: setInsertBefore,
    files: state.files,
    hot: state.hot,
    importing: state.importing !== null,
    onBrowse: () => fileInput.current?.click(),
    onAddFiles: addPatchFiles,
    onHot: setPatchHot,
    onMoveFile: movePatchFile,
    onRemoveFile: removePatchFile,
    onStart: () => beginPatch(totalMeasures),
    draft: state.moduleDraft,
    onDraft: setModuleDraft,
    onCommitName: commitModuleName,
    onCancelName: cancelModuleName,
    onUse: (mod: ScoreModule) => beginModule(mod, totalMeasures),
    onDrop: dropModule,
    onClose: closePatch,
  };
  return (
    <aside className="module-rail" aria-label={tr("用匯入修正")}>
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        accept=".txt,.legato,.abc,.musicxml,.mxl,.xml,text/plain,application/pdf,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif"
        onChange={(e) => {
          const files = e.target.files;
          e.target.value = '';
          if (files) addPatchFiles(files);
        }}
      />
      <header className="module-rail-head">
        <div>
          <h2>{tr("用匯入修正")}</h2>
          <p className="setting-note">{tr("這份譜共 {n} 小節", { n: props.totalMeasures })}</p>
        </div>
        <button className="icon" onClick={props.onClose} aria-label={tr("關閉")}>
          ✕
        </button>
      </header>
      <div className="module-rail-body">
        <p className="setting-note">{tr("點下面的縮圖可以直接用。新的檔案拖進來，再按開始修正。")}</p>
        <div className="patch-modes" role="radiogroup" aria-label={tr("取代或插入")}>
          <div className="patch-mode">
            <label>
              <input type="radio" name="rail-mode" checked={props.mode === 'replace'} onChange={() => props.onMode('replace')} />
              {tr("取代")}
            </label>
            {props.mode === 'replace' && (
              <div className="patch-place">
                <span>{tr("第")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={props.totalMeasures}
                  value={props.from}
                  aria-label={tr("從第幾小節")}
                  onChange={(e) => props.onFrom(e.target.value)}
                />
                <span>{tr("到")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={props.totalMeasures}
                  value={props.to}
                  aria-label={tr("到第幾小節")}
                  onChange={(e) => props.onTo(e.target.value)}
                />
              </div>
            )}
          </div>
          <div className="patch-mode">
            <label>
              <input type="radio" name="rail-mode" checked={props.mode === 'insert'} onChange={() => props.onMode('insert')} />
              {tr("插入")}
            </label>
            {props.mode === 'insert' && (
              <div className="patch-place">
                <div className="segmented small" role="group" aria-label={tr("插入位置")}>
                  <button type="button" className={props.where === 'start' ? 'on' : ''} aria-pressed={props.where === 'start'} onClick={() => props.onWhere('start')}>
                    {tr("最前面")}
                  </button>
                  <button type="button" className={props.where === 'before' ? 'on' : ''} aria-pressed={props.where === 'before'} onClick={() => props.onWhere('before')}>
                    {tr("指定之前")}
                  </button>
                  <button type="button" className={props.where === 'end' ? 'on' : ''} aria-pressed={props.where === 'end'} onClick={() => props.onWhere('end')}>
                    {tr("最後面")}
                  </button>
                </div>
                {props.where === 'before' && (
                  <label className="patch-before">
                    {tr("小節前")}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={props.totalMeasures + 1}
                      value={props.before}
                      aria-label={tr("插在第幾小節之前")}
                      onChange={(e) => props.onBefore(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}
          </div>
        </div>
        <div
          role="button"
          tabIndex={0}
          className={props.hot ? 'patch-drop hot' : 'patch-drop'}
          onClick={props.onBrowse}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              props.onBrowse();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            props.onHot(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) props.onHot(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            props.onHot(false);
            if (e.dataTransfer.files.length) props.onAddFiles(e.dataTransfer.files);
          }}
        >
          <strong>{tr("把檔案拖到這裡")}</strong>
          <span>{tr("可以一次多個。由上到下接成一段")}</span>
        </div>
        {props.files.length > 0 && (
          <>
            <ol className="patch-files">
              {props.files.map((file, i) => (
                <li key={`${file.name}:${file.size}:${file.lastModified}:${i}`}>
                  <span className="name">
                    {i + 1}. {file.name}
                  </span>
                  <button type="button" className="icon" aria-label={tr("往上")} disabled={i === 0} onClick={() => props.onMoveFile(i, -1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={tr("往下")}
                    disabled={i === props.files.length - 1}
                    onClick={() => props.onMoveFile(i, 1)}
                  >
                    ↓
                  </button>
                  <button type="button" className="icon" aria-label={tr("移除")} onClick={() => props.onRemoveFile(i)}>
                    ✕
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className="primary module-start" onClick={props.onStart} disabled={props.importing}>
              {props.files.some(isRecognizable) ? tr("開始辨識") : tr("開始修正")}
            </button>
          </>
        )}
        <h3 className="module-rail-section">{tr("用過的模組")}</h3>
        {props.modules.length === 0 ? (
          <p className="setting-note">{tr("匯入成功後會留在這裡，點縮圖就能再用。")}</p>
        ) : (
          <div className="module-cards">
            {props.modules.map((mod) => (
              <article key={mod.id} className="module-card">
                <button type="button" className="module-thumb-btn" onClick={() => props.onUse(mod)} title={tr("使用「{name}」", { name: mod.name })}>
                  <ModuleThumb src={mod.src} />
                </button>
                <div className="module-card-foot">
                  {props.draft?.id === mod.id ? (
                    <input
                      className="module-name"
                      value={props.draft.name}
                      autoFocus
                      aria-label={tr("模組名稱")}
                      onChange={(e) => props.onDraft({ id: mod.id, name: e.target.value })}
                      onBlur={props.onCommitName}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          props.onCancelName();
                        }
                      }}
                    />
                  ) : (
                    <span className="module-card-name" title={mod.name}>
                      {mod.name}
                    </span>
                  )}
                  <button
                    type="button"
                    className="icon"
                    aria-label={tr("改名")}
                    title={tr("改名")}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (props.draft && props.draft.id !== mod.id) props.onCommitName();
                      props.onDraft({
                        id: mod.id,
                        name: props.draft?.id === mod.id ? props.draft.name : mod.name,
                      });
                    }}
                  >
                    ✎
                  </button>
                  <button type="button" className="icon" aria-label={tr("刪除這個模組")} title={tr("刪除")} onClick={() => props.onDrop(mod.id)}>
                    ✕
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <footer className="module-rail-foot">
        <span className="setting-note">{props.files.length > 0 ? tr("{length} 個檔案", { length: props.files.length }) : tr("頁數不用一樣多")}</span>
        <button type="button" className="primary" onClick={props.onStart} disabled={props.files.length === 0 || props.importing}>
          {props.files.some(isRecognizable) ? tr("開始辨識") : tr("開始修正")}
        </button>
      </footer>
    </aside>
  );
}

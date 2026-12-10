// While importing: the drop zone over the page, and the busy banner with a cancel button.
import { cancelImport, useImporter } from '../stores/importer';
import { t as tr } from '../i18n';

export function ImportStatus() {
  const dragging = useImporter((s) => s.dragging);
  const importing = useImporter((s) => s.importing);
  const progress = useImporter((s) => s.progress);
  return (
    <>
      {dragging && (
        <div className="drop-zone" aria-hidden>
          <div className="drop-card">
            <strong>{tr("放開就匯入")}</strong>
            <span>{tr("MusicXML、ABC、Legato 文字檔、PDF 或照片")}</span>
          </div>
        </div>
      )}
      {importing && (
        <div className="busy" role="status">
          <span className="spinner" aria-hidden />
          {progress ? `《${importing}》${progress}` : tr("正在辨識《{importing}》，通常需要 1 到 3 分鐘…", { importing })}
          <button className="ghost small" onClick={cancelImport}>
            {tr("取消")}
          </button>
        </div>
      )}
    </>
  );
}

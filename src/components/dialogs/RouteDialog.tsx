import { useEffect } from 'react';
// A photo to recognize: automatic recognition, or an AI.
import { isScoreImage } from '../../legato/importer';
import { chooseRoute, closeRoute, useImporter } from '../../stores/importer';
import { t as tr } from '../../i18n';

export function RouteDialog() {
  const routeFile = useImporter((s) => s.routeFile);
  const routePatch = useImporter((s) => s.routePatch);
  const waiting = !!(routeFile || routePatch);

  // Escape closes the question without importing.
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRoute();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [waiting]);
  return (
    <div className={`modal-root ${routeFile || routePatch ? 'open' : ''}`} inert={!routeFile && !routePatch}>
      <div
        className="modal-backdrop"
        onClick={closeRoute}
      />
      <div className="modal route-dialog" role="dialog" aria-modal="true" aria-label={tr("選擇辨識方式")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{(routePatch?.filter(isScoreImage).length ?? 0) > 1 ? tr("這些照片要怎麼辨識？") : tr("這張圖要怎麼辨識？")}</h2>
            <span className="modal-sub">
              {routePatch
                ? tr("{length} 張照片", { length: routePatch.filter(isScoreImage).length })
                : routeFile?.name}
            </span>
          </div>
          <button
            className="icon"
            onClick={closeRoute}
            aria-label={tr("關閉")}
          >
            ✕
          </button>
        </header>
        <div className="modal-body route-choices">
          <button className="route-choice" onClick={() => chooseRoute('omr')}>
            <strong>{tr("自動辨識")}</strong>
            <span>{tr("掃描檔、樂譜軟體輸出的圖、清楚的截圖，或正面平拍、光線均勻的照片")}</span>
          </button>
          <button className="route-choice" onClick={() => chooseRoute('ai')}>
            <strong>{tr("AI 轉換")}</strong>
            <span>{tr("隨手拍的照片：有點歪、有陰影、紙張彎曲也比較能處理")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

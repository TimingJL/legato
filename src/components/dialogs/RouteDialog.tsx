// A photo to recognise: automatic recognition, or the person's own AI chat.
import { isScoreImage, type Route } from '../../legato/importer';
import { t as tr } from '../../i18n';

interface Props {
  /** One file waiting for a choice… */
  routeFile: File | null;
  /** …or several pages for a patch. */
  routePatch: File[] | null;
  onChoose: (route: Route) => void;
  onClose: () => void;
}

export function RouteDialog({ routeFile, routePatch, onChoose, onClose }: Props) {
  return (
    <div className={`modal-root ${routeFile || routePatch ? 'open' : ''}`} inert={!routeFile && !routePatch}>
      <div
        className="modal-backdrop"
        onClick={onClose}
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
            onClick={onClose}
            aria-label={tr("關閉")}
          >
            ✕
          </button>
        </header>
        <div className="modal-body route-choices">
          <button className="route-choice" onClick={() => onChoose('omr')}>
            <strong>{tr("自動辨識")}</strong>
            <span>{tr("掃描檔、樂譜軟體輸出的圖、清楚的截圖，或正面平拍、光線均勻的照片")}</span>
          </button>
          <button className="route-choice" onClick={() => onChoose('ai')}>
            <strong>{tr("AI 轉換")}</strong>
            <span>{tr("隨手拍的照片：有點歪、有陰影、紙張彎曲也比較能處理")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

// A shared score whose title is already in the library, with different contents: keep both, open mine, or replace.
import { actions } from '../../legato/library';
import { updateLibrary } from '../../stores/library';
import { closeShareChoice, useShare } from '../../stores/share';
import { toast } from '../../stores/ui';
import { t as tr } from '../../i18n';

export function ShareChoiceDialog() {
  const choice = useShare((s) => s.choice);
  if (!choice) return null;
  return (
    <div className="modal-root open">
      <div className="modal-backdrop" onClick={closeShareChoice} />
      <div className="modal share-choice" role="dialog" aria-modal="true" aria-label={tr("收到分享的譜")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("你的譜庫已經有「{title}」", { title: choice.match.title })}</h2>
          </div>
          <button className="icon" onClick={closeShareChoice} aria-label={tr("關閉")}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          <p>{tr("分享的版本和你譜庫裡的不一樣（可能你改過，或對方更新了）。要怎麼處理？")}</p>
          <div className="share-choice-actions">
            <button
              className="primary"
              onClick={() => {
                const { src: shared, match } = choice;
                const title = tr("{title}（分享的版本）", { title: match.title });
                const copy = shared.replace(/^#\s+.+$/m, `# ${title}`);
                updateLibrary((l) => actions.addScore(l, match.projectId, copy));
                closeShareChoice();
                toast(tr("已另存為「{title}」，你原本的譜沒有動", { title }));
              }}
            >
              {tr("另存一份新的")}
            </button>
            <button
              onClick={() => {
                const { match } = choice;
                updateLibrary((l) => actions.open(l, match.projectId, match.scoreId));
                closeShareChoice();
              }}
            >
              {tr("打開我原本的，不用分享的")}
            </button>
            <button
              className="danger"
              onClick={() => {
                const { src: shared, match } = choice;
                updateLibrary((l) => actions.replaceScore(l, match.projectId, match.scoreId, shared));
                closeShareChoice();
                toast(tr("已換成分享的版本"));
              }}
            >
              {tr("換成分享的版本（我原本的修改會不見）")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

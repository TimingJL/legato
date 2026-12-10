// A shared score whose title is already in the library, with different contents.
import type { Dispatch, SetStateAction } from 'react';
import { actions, type Library } from '../../legato/library';
import { t as tr } from '../../i18n';
import { toast } from '../../app/uiStore';

export interface ShareChoice {
  src: string;
  match: { projectId: string; scoreId: string; title: string };
}

interface Props {
  choice: ShareChoice;
  setLib: Dispatch<SetStateAction<Library>>;
  onClose: () => void;
}

export function ShareChoiceDialog({ choice, setLib, onClose }: Props) {
  return (
    <div className="modal-root open">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal share-choice" role="dialog" aria-modal="true" aria-label={tr("收到分享的譜")}>
        <header className="modal-head">
          <div className="modal-title">
            <h2>{tr("你的譜庫已經有「{title}」", { title: choice.match.title })}</h2>
          </div>
          <button className="icon" onClick={onClose} aria-label={tr("關閉")}>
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
                setLib((l) => actions.addScore(l, match.projectId, copy));
                onClose();
                toast(tr("已另存為「{title}」，你原本的譜沒有動", { title }));
              }}
            >
              {tr("另存一份新的")}
            </button>
            <button
              onClick={() => {
                const { match } = choice;
                setLib((l) => actions.open(l, match.projectId, match.scoreId));
                onClose();
              }}
            >
              {tr("打開我原本的，不用分享的")}
            </button>
            <button
              className="danger"
              onClick={() => {
                const { src: shared, match } = choice;
                setLib((l) => actions.replaceScore(l, match.projectId, match.scoreId, shared));
                onClose();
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

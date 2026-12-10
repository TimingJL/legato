// Settings → 原始文字: the score's text, with copy, download and re-check.
import type { ReactNode } from 'react';
import { downloadScore } from '../../legato/download';
import { t as tr } from '../../i18n';

interface Props {
  src: string;
  setSrc: (src: string) => void;
  /** Problems found in the score, shown above the text. */
  warnings: ReactNode;
  onRecheck: () => void;
  onToast: (message: string) => void;
}

export function SourceSettings({ src, setSrc, warnings, onRecheck, onToast }: Props) {
  return (
    <>
          <div className="source-head">
            <p className="setting-note">{tr("這是這份譜的底稿。改這裡和改五線譜是同一份資料。")}</p>
            <div className="source-actions">
              <button
                type="button"
                className="toggle"
                onClick={() => {
                  void navigator.clipboard.writeText(src).then(
                    () => onToast(tr("已複製原始文字")),
                    () => onToast(tr("瀏覽器不讓我複製，請自己選取文字。")),
                  );
                }}
              >
                {tr("複製")}
              </button>
              <button
                type="button"
                className="toggle"
                onClick={() => {
                  downloadScore(src);
                  onToast(tr("已下載 Legato 檔"));
                }}
              >
                {tr("下載")}
              </button>
              <button
                type="button"
                className="toggle"
                onClick={onRecheck}
                title={tr("用最新的規則重新檢查這份譜：能自動修正的會修好，其他的重新列出來")}
              >
                {tr("↻ 重新檢查並修正")}
              </button>
            </div>
          </div>
          {warnings}
          <textarea
            className="source-box"
            value={src}
            onChange={(e) => setSrc(e.target.value)}
            spellCheck={false}
            wrap="off"
            aria-label={tr("原始文字")}
          />
    </>
  );
}

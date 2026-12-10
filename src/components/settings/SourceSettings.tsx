// Settings → 原始文字: the score's text, with copy, download and re-check.
import { downloadScore } from '../../legato/download';
import { headerNotes } from '../../app/headerNotes';
import { recheckScore } from '../../app/scoreFixes';
import { setSrc } from '../../stores/library';
import { useScore } from '../../stores/score';
import { toast } from '../../stores/ui';
import { t as tr } from '../../i18n';

export function SourceSettings() {
  const src = useScore((s) => s.src);
  const errors = useScore((s) => s.parsed.errors);
  const notes = headerNotes(src);
  const warnings =
    notes.length + errors.length > 0 ? (
      <ul className="errors">
        {notes.map((n) => (
          <li key={`n:${n}`}>{n}</li>
        ))}
        {errors.map((e) => (
          <li key={`e:${e}`}>{e}</li>
        ))}
      </ul>
    ) : null;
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
                    () => toast(tr("已複製原始文字")),
                    () => toast(tr("瀏覽器不讓我複製，請自己選取文字。")),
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
                  toast(tr("已下載 Legato 檔"));
                }}
              >
                {tr("下載")}
              </button>
              <button
                type="button"
                className="toggle"
                onClick={recheckScore}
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

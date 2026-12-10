// Convert a photo or PDF with the person's own AI chat (ChatGPT, Gemini,
// Claude): copy our transcription prompt, open the chat, then paste the reply
// back here. Costs us nothing and needs no API key. The chat sites don't let
// another page attach files, so the person drags the file in themselves.
import { useState } from 'react';
import { Drawer } from './Drawer';
import { NUDGE, SCOPES, extractScore, externalPrompt, type Scope } from '../legato/prompt';
import { checkScore } from '../legato/validate';
import { parseLegato } from '../legato/format';
import { withIssueNotes } from '../legato/importer';
import { t as tr } from '../i18n';
import { closeDialog, useUi } from '../app/uiStore';


const CHATS = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: 'Claude', url: 'https://claude.ai/new' },
];

export function ExternalAi(props: {
  /** Add the converted score to the library. */
  onCreate: (text: string, message: string) => void;
}) {
  const open = useUi((s) => s.external);
  const onClose = () => closeDialog('external');
  const [copied, setCopied] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [pages, setPages] = useState('');
  const [nudged, setNudged] = useState(false);
  const prompt = externalPrompt(scope, pages);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      return true;
    } catch {
      return false;
    }
  };

  const openChat = async (chat: (typeof CHATS)[number]) => {
    const ok = await copy();
    setCopied(ok ? chat.name : null);
    if (!ok) setError(tr("瀏覽器不讓我複製，請按「只複製提示詞」再試一次。"));
    window.open(chat.url, '_blank', 'noopener');
  };

  const create = () => {
    const text = extractScore(reply);
    const { score } = parseLegato(text);
    if (!score.voices.length) {
      setError(tr("這段回覆裡找不到譜（沒有「## 聲部」）。請確認貼上的是 AI 的完整回覆。"));
      return;
    }
    const issues = checkScore(text);
    props.onCreate(
      withIssueNotes(text, issues, tr("AI 轉換：下列地方需要對照原譜確認")),
      issues.length ? tr("已建立，有 {length} 個地方需要確認", { length: issues.length }) : tr("已建立"),
    );
    setReply('');
    setError('');
    setCopied(null);
    onClose();
  };

  return (
    <Drawer side="right" open={open} onClose={onClose} title={tr("用 AI 把照片轉成譜")}>
      <ol className="ext-steps">
        <li>
          <h3>{tr("要轉哪些部分")}</h3>
          <p className="setting-note">{tr("大型的譜（管弦樂、很多頁）建議先只轉人聲，或一次轉一頁，AI 比較轉得準。")}</p>
          <div className="ext-chats">
            {SCOPES.map((s) => (
              <button key={s.id} className={scope === s.id ? 'toggle on' : 'toggle'} aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>
                {tr(s.label)}
              </button>
            ))}
          </div>
          <label className="ext-pages">
            {tr("只轉第")}
            <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder={tr("全部")} inputMode="numeric" />
            {tr("頁（例如 1 或 1-2，空白是全部）")}
          </label>
        </li>
        <li>
          <h3>{tr("選一個 AI")}</h3>
          <p className="setting-note">{tr("按下去會複製轉換用的提示詞，並在新分頁打開它（用你自己的帳號，不另外收費）。")}</p>
          <div className="ext-chats">
            {CHATS.map((c) => (
              <button key={c.name} className={copied === c.name ? 'toggle on' : 'toggle'} onClick={() => void openChat(c)}>
                {c.name} ↗
              </button>
            ))}
          </div>
          <button
            className="link-like"
            onClick={async () => {
              const ok = await copy();
              setCopied(ok ? tr("提示詞") : null);
            }}
          >
            {tr("只複製提示詞")}
          </button>
          {copied && <p className="ext-ok">{tr("✓ 已複製提示詞")}</p>}
          <details className="ext-preview">
            <summary>{tr("預覽提示詞（{n} 字）", { n: prompt.length.toLocaleString() })}</summary>
            <pre>{prompt}</pre>
          </details>
        </li>
        <li>
          <h3>{tr("在 AI 那邊")}</h3>
          <p>
            {tr("把樂譜的")}<b>{tr("照片或 PDF 拖進對話框")}</b>{tr("，再按")} <kbd>⌘V</kbd>／<kbd>Ctrl+V</kbd> {tr("貼上提示詞，送出。")}
          </p>
          <p className="setting-note">
            {tr("如果 AI 只回了說明、沒有給譜，回它這句：")}
            <button
              className="link-like"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(tr(NUDGE));
                  setNudged(true);
                } catch {
                  setNudged(false);
                }
              }}
            >
              {nudged ? tr("✓ 已複製") : tr("複製追問")}
            </button>
          </p>
          <p className="ext-nudge">「{tr(NUDGE)}」</p>
          <p className="setting-note">{tr("照片會傳給你選的 AI 服務；有版權的樂譜請自行斟酌。")}</p>
        </li>
        <li>
          <h3>{tr("貼上 AI 的回覆")}</h3>
          <p className="setting-note">{tr("按 AI 回覆下面的「複製」按鈕，整段貼上就好；前後的說明文字會自動去掉，ABC 會自動轉成譜。")}</p>
          <textarea
            className="ext-reply"
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
              setError('');
            }}
            placeholder={tr("```abc\nX:1\nT:曲名\nM:3/4\nK:C\n…\n```")}
            spellCheck={false}
          />
          {error && <p className="ext-error">{error}</p>}
          <button className="primary ext-create" disabled={!reply.trim()} onClick={create}>
            {tr("建立譜")}
          </button>
        </li>
      </ol>
    </Drawer>
  );
}

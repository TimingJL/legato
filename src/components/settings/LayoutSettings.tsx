// Settings → 版面: language, theme, bar numbers, measures per line, page width.
import type { BarNumbers } from '../../legato/format';
import type { ThemeChoice } from '../../legato/theme';
import { BAR_OPTIONS, LAYOUT_COUNTS, THEME_OPTIONS, type Layout, type PageWidth } from '../../app/preferences';
import { lang, setLang, t as tr } from '../../i18n';

interface Props {
  theme: ThemeChoice;
  setTheme: (t: ThemeChoice) => void;
  barNumbers: BarNumbers;
  setBarNumbers: (b: BarNumbers) => void;
  layout: Layout;
  setLayout: (l: Layout) => void;
  pageWidth: PageWidth;
  setPageWidth: (w: PageWidth) => void;
}

export function LayoutSettings({ theme, setTheme, barNumbers, setBarNumbers, layout, setLayout, pageWidth, setPageWidth }: Props) {
  return (
    <>
          <section className="setting-group">
            <h3>{tr("語言")}</h3>
            <div className="segmented" role="group" aria-label={tr("語言")}>
              <button className={lang === 'zh' ? 'on' : ''} aria-pressed={lang === 'zh'} onClick={() => setLang('zh')}>
                中文
              </button>
              <button className={lang === 'en' ? 'on' : ''} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
                English
              </button>
            </div>
            <h3>{tr("外觀")}</h3>
            <div className="segmented" role="group" aria-label={tr("外觀")}>
              {THEME_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  className={theme === o.id ? 'on' : ''}
                  aria-pressed={theme === o.id}
                  onClick={() => setTheme(o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="setting-note">{tr("「自動」會跟著系統的深色／淺色設定。")}</p>
          </section>

          <section className="setting-group">
            <h3>{tr("小節數")}</h3>
            <div className="segmented" role="group" aria-label={tr("小節數")}>
              {BAR_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  className={barNumbers === o.id ? 'on' : ''}
                  aria-pressed={barNumbers === o.id}
                  onClick={() => setBarNumbers(o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </section>

          <section className="setting-group">
            <h3>{tr("每行幾小節")}</h3>
            <div className="segmented" role="group" aria-label={tr("每行幾小節")}>
              {(
                [
                  { id: 'auto', label: tr("自動"), on: layout === 'auto', pick: (): Layout => 'auto' },
                  {
                    id: 'fixed',
                    label: tr("固定"),
                    on: typeof layout === 'number',
                    pick: (): Layout => (typeof layout === 'number' ? layout : 4),
                  },
                  { id: 'source', label: tr("照原始文字"), on: layout === 'source', pick: (): Layout => 'source' },
                ] as const
              ).map((o) => (
                <button key={o.id} className={o.on ? 'on' : ''} aria-pressed={o.on} onClick={() => setLayout(o.pick())}>
                  {o.label}
                </button>
              ))}
            </div>
            {typeof layout === 'number' && (
              <div className="segmented small layout-counts" role="group" aria-label={tr("每行小節數")}>
                {LAYOUT_COUNTS.map((n) => (
                  <button key={n} className={layout === n ? 'on' : ''} aria-pressed={layout === n} onClick={() => setLayout(n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            {layout === 'auto' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
                {tr("版面寬度")}
                <div className="segmented small" role="group" aria-label={tr("版面寬度")}>
                  {(
                    [
                      { id: 'center', label: tr("置中") },
                      { id: 'full', label: tr("全寬") },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.id}
                      className={pageWidth === o.id ? 'on' : ''}
                      aria-pressed={pageWidth === o.id}
                      onClick={() => setPageWidth(o.id)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="setting-note">
              {layout === 'auto'
                ? pageWidth === 'center'
                  ? tr("依螢幕寬度自動排，譜集中在中間比較好讀；想一行多放幾小節可以選「全寬」。")
                  : tr("依螢幕寬度自動排，用滿整個視窗，一行放得下最多小節。")
                : layout === 'source'
                  ? tr("原始文字裡一行音符，就是譜上的一行。")
                  : tr("每行固定 {layout} 小節；太擠時可以縮小或改用「自動」。", { layout: layout })}
            </p>
          </section>
    </>
  );
}

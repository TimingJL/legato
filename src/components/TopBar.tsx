// The bar along the top: library, transport, metronome, practice settings,
// reminders, theme, language, share, download and settings. It reads the
// stores itself; App only tells it what depends on the drawn score.
import { useShallow } from 'zustand/react/shallow';
import { findPlaying, playOrPause, setClicks, stop } from '../playback/engine';
import { usePlayback } from '../stores/playback';
import { openExport, openPanel, openSettings, toggleTheme, useDark, useUi } from '../stores/ui';
import { setShareMenu, useShare } from '../stores/share';
import { lang, setLang, t as tr } from '../i18n';
import { MoreMenu } from './MoreMenu';
import {
  DownloadIcon,
  FocusIcon,
  GearIcon,
  MenuIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  ShareIcon,
  SlidersIcon,
  SpinnerIcon,
  StopIcon,
  SunIcon,
} from './Icons';

interface Props {
  /** The score is drawn and can be played. */
  ready: boolean;
  /** The practice range, in measure numbers. */
  activeRange: { from: number; to: number } | null;
  /** Reminders and parse errors in the score. */
  warnCount: number;
}

export function TopBar({ ready, activeRange, warnCount }: Props) {
  const { playing, loading, pausedAt, follow, place, metroSolo, clickOn, loopRange } = usePlayback(
    useShallow((p) => ({
      playing: p.playing,
      loading: p.loading,
      pausedAt: p.pausedAt,
      follow: p.follow,
      place: p.place,
      metroSolo: p.metroSolo,
      clickOn: p.clickOn,
      loopRange: p.loopRange,
    })),
  );
  const metroOpen = useUi((u) => u.open.metronome);
  const dark = useDark();
  const shareOpen = useShare((s) => s.menu !== null);
  const sharing = useShare((s) => s.busy);
  const playLabel = loading ? tr("載入音色中") : playing ? tr("暫停") : pausedAt !== null ? tr("繼續播放") : tr("開始播放");
  return (
    <header className="topbar">
      <button className="icon" onClick={() => openPanel('library')} aria-label={tr("開啟譜庫")} title={tr("譜庫")}>
        <MenuIcon />
      </button>
      <div className="brand">
        <span className="name">Legato</span>
      </div>
      <div className="controls">
        <div className="transport-slot">
          <button
            className="primary icon play"
            onClick={playOrPause}
            disabled={loading || !ready}
            aria-label={playLabel}
            title={`${playLabel}${loading ? '' : tr("（空白鍵）")}`}
          >
            {loading ? <SpinnerIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            className="icon"
            onClick={stop}
            disabled={!(playing || pausedAt !== null)}
            aria-label={tr("停止")}
            title={tr("停止（回到開頭）")}
          >
            <StopIcon />
          </button>
          <button
            className={follow && playing ? 'icon follow on' : 'icon follow'}
            aria-pressed={follow && playing}
            disabled={!(playing || pausedAt !== null)}
            onClick={findPlaying}
            aria-label={tr("找到播放位置")}
            title={
              follow && playing
                ? tr("跟著播放位置捲動中（再按一下停止跟隨）")
                : playing
                  ? tr("找到播放位置，並自動跟著捲動")
                  : tr("找到暫停的位置")
            }
          >
            <FocusIcon />
          </button>
        </div>
        <span className="place" role="status">
          {(playing || metroSolo) && place
            ? tr("第 {measure} 小節 · 第 {beat} 拍", { measure: place.measure, beat: place.beat })
            : ''}
        </span>
        <div className="chip-group" role="group" aria-label={tr("節拍器")}>
          <button
            className={metroOpen || metroSolo ? 'on' : ''}
            aria-pressed={metroOpen || metroSolo}
            onClick={() => openPanel('metronome')}
            title={tr("打開單獨的節拍器")}
          >
            {tr("節拍器")}
          </button>
          <button
            className={clickOn ? 'on' : ''}
            aria-pressed={clickOn}
            onClick={() => setClicks(!clickOn)}
            title={clickOn ? tr("播放時一起打拍（再按一下關閉）") : tr("播放時一起打拍")}
          >
            {tr("播放打拍")}
          </button>
        </div>
        <button
          className="chip"
          onClick={() => openSettings('practice')}
          title={tr("調整速度、調性、各聲部音量")}
        >
          <SlidersIcon />
          <span>{tr("練習設定")}</span>
          {activeRange && (
            <>
              <span className="sep">·</span>
              <span>
                {activeRange.from === activeRange.to
                  ? tr("第 {from} 小節", { from: activeRange.from })
                  : tr("第 {from}–{to} 小節", { from: activeRange.from, to: activeRange.to })}
                {loopRange ? ' 🔁' : ''}
              </span>
            </>
          )}
        </button>
        {warnCount > 0 && (
          <button
            className="icon notes-btn"
            onClick={() => openPanel('notes')}
            aria-label={tr("{warnCount} 個提醒", { warnCount: warnCount })}
            title={tr("這份譜有 {warnCount} 個提醒", { warnCount: warnCount })}
          >
            ⚠<span className="badge">{warnCount}</span>
          </button>
        )}
        <button
          className="icon desk-only"
          onClick={toggleTheme}
          aria-label={dark ? tr("切換成淺色模式") : tr("切換成深色模式")}
          title={dark ? tr("切換成淺色模式") : tr("切換成深色模式")}
        >
          {dark ? <SunIcon /> : <MoonIcon />}
        </button>
        <button
          className="icon lang-toggle desk-only"
          onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          aria-label={lang === 'zh' ? 'English' : '中文'}
          title={lang === 'zh' ? 'English' : '中文'}
        >
          {lang === 'zh' ? 'EN' : '中'}
        </button>
        <button
          className="icon desk-only"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setShareMenu(shareOpen ? null : { left: r.right, top: r.bottom + 6 });
          }}
          aria-expanded={shareOpen}
          disabled={sharing}
          aria-busy={sharing}
          aria-label={tr("分享")}
          title={tr("分享這份譜")}
        >
          <ShareIcon />
        </button>
        <button
          className="icon desk-only"
          onClick={() => openExport()}
          aria-label={tr("下載與匯出")}
          title={tr("下載與匯出")}
        >
          <DownloadIcon />
        </button>
        {/* Phones: share, download and the theme fold into one menu. */}
        <MoreMenu
          dark={dark}
          onShare={setShareMenu}
          onDownload={() => openExport()}
          onTheme={toggleTheme}
          onLang={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          lang={lang}
        />
        <button className="icon nav-settings" onClick={() => openPanel('settings')} aria-label={tr("設定")} title={tr("設定")}>
          <GearIcon />
        </button>
      </div>
    </header>
  );
}

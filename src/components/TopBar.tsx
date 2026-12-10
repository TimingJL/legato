// The bar along the top: library, transport, metronome, practice settings,
// reminders, theme, language, share, download and settings.
import { usePlayhead } from '../app/playhead';
import { openDialog, openExport, openSettings, useUi } from '../app/uiStore';
import type { ThemeChoice } from '../legato/theme';
import { effectiveTheme } from '../legato/theme';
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

type At = { left: number; top: number };

interface Props {
  /** The score is drawn and can be played. */
  ready: boolean;
  playing: boolean;
  loading: boolean;
  pausedAt: number | null;
  onPlayPause: () => void;
  onStop: () => void;
  follow: boolean;
  onFollow: () => void;
  metroSolo: boolean;
  clickOn: boolean;
  onClicks: (on: boolean) => void;
  activeRange: { from: number; to: number } | null;
  loopRange: boolean;
  warnCount: number;
  theme: ThemeChoice;
  setTheme: (t: ThemeChoice) => void;
  shareOpen: boolean;
  sharing: boolean;
  onShareMenu: (at: At | null) => void;
}

export function TopBar({
  ready,
  playing,
  loading,
  pausedAt,
  onPlayPause,
  onStop,
  follow,
  onFollow,
  metroSolo,
  clickOn,
  onClicks,
  activeRange,
  loopRange,
  warnCount,
  theme,
  setTheme,
  shareOpen,
  sharing,
  onShareMenu,
}: Props) {
  const place = usePlayhead();
  const metronomeOpen = useUi((s) => s.metronome);
  const playLabel = loading ? tr("載入音色中") : playing ? tr("暫停") : pausedAt !== null ? tr("繼續播放") : tr("開始播放");
  return (
    <header className="topbar">
      <button className="icon" onClick={() => openDialog('library')} aria-label={tr("開啟譜庫")} title={tr("譜庫")}>
        <MenuIcon />
      </button>
      <div className="brand">
        <span className="name">Legato</span>
      </div>
      <div className="controls">
        <div className="transport-slot">
          <button
            className="primary icon play"
            onClick={onPlayPause}
            disabled={loading || !ready}
            aria-label={playLabel}
            title={`${playLabel}${loading ? '' : tr("（空白鍵）")}`}
          >
            {loading ? <SpinnerIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            className="icon"
            onClick={onStop}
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
            onClick={onFollow}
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
            className={metronomeOpen || metroSolo ? 'on' : ''}
            aria-pressed={metronomeOpen || metroSolo}
            onClick={() => openDialog('metronome')}
            title={tr("打開單獨的節拍器")}
          >
            {tr("節拍器")}
          </button>
          <button
            className={clickOn ? 'on' : ''}
            aria-pressed={clickOn}
            onClick={() => onClicks(!clickOn)}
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
            onClick={() => openDialog('notes')}
            aria-label={tr("{warnCount} 個提醒", { warnCount: warnCount })}
            title={tr("這份譜有 {warnCount} 個提醒", { warnCount: warnCount })}
          >
            ⚠<span className="badge">{warnCount}</span>
          </button>
        )}
        <button
          className="icon desk-only"
          onClick={() => setTheme(effectiveTheme(theme) === 'dark' ? 'light' : 'dark')}
          aria-label={effectiveTheme(theme) === 'dark' ? tr("切換成淺色模式") : tr("切換成深色模式")}
          title={effectiveTheme(theme) === 'dark' ? tr("切換成淺色模式") : tr("切換成深色模式")}
        >
          {effectiveTheme(theme) === 'dark' ? <SunIcon /> : <MoonIcon />}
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
            onShareMenu(shareOpen ? null : { left: r.right, top: r.bottom + 6 });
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
          onClick={() => openExport(null)}
          aria-label={tr("下載與匯出")}
          title={tr("下載與匯出")}
        >
          <DownloadIcon />
        </button>
        {/* Phones: share, download and the theme fold into one menu. */}
        <MoreMenu
          dark={effectiveTheme(theme) === 'dark'}
          onShare={onShareMenu}
          onDownload={() => openExport(null)}
          onTheme={() => setTheme(effectiveTheme(theme) === 'dark' ? 'light' : 'dark')}
          onLang={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          lang={lang}
        />
        <button className="icon nav-settings" onClick={() => openDialog('settings')} aria-label={tr("設定")} title={tr("設定")}>
          <GearIcon />
        </button>
      </div>
    </header>
  );
}

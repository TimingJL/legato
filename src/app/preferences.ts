// Settings remembered in this browser (zoom, layout, bar numbers, page width,
// settings tab), their options, and the practice defaults.
import type { BarNumbers } from '../legato/format';
import type { ThemeChoice } from '../legato/theme';
import { t as tr } from '../i18n';

export const MIN_BPM = 20;

export function storedNum(key: string, fallback: number, min: number, max: number): number {
  const n = Number(localStorage.getItem(key));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
}
export function storedChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = localStorage.getItem(key);
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
}
export const MAX_BPM = 300;

export interface Practice {
  volume: number;
  muted: boolean;
  solo: boolean;
}
export const DEFAULT_PRACTICE: Practice = { volume: 0.8, muted: false, solo: false };

export const THEME_OPTIONS: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: tr("自動") },
  { id: 'light', label: tr("淺色") },
  { id: 'dark', label: tr("深色") },
];

export const BARS_KEY = 'legato:barnumbers';
export const BAR_OPTIONS: { id: BarNumbers; label: string }[] = [
  { id: 'every', label: tr("每小節") },
  { id: 'line', label: tr("每行開頭") },
  { id: 'none', label: tr("不顯示") },
];

// How measures are laid out in lines: fit the screen, as the text is written, or N per line.
export type Layout = 'auto' | 'source' | number;
export const LAYOUT_KEY = 'legato:layout';
export const LAYOUT_COUNTS = [2, 3, 4, 5, 6, 8];
export function initialLayout(): Layout {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === 'source') return v;
    if (LAYOUT_COUNTS.includes(Number(v))) return Number(v);
  } catch {
    /* storage unavailable */
  }
  return 'auto';
}
/** abcjs `lineBreaks`: break after every `n`th measure (0-based measure indexes). */
export const breaksEvery = (n: number) => Array.from({ length: 2000 }, (_, i) => (i + 1) * n - 1);

export function initialBars(): BarNumbers {
  try {
    const v = localStorage.getItem(BARS_KEY);
    if (v === 'every' || v === 'line' || v === 'none') return v;
  } catch {
    /* storage unavailable */
  }
  return 'every';
}

// abcjs's default line width (px); wider when a line's content needs more.
export const DEFAULT_STAFFWIDTH = 740;

// Zoom levels. 100% shows the score at half the pane's width; the rest scale from there.
export const ZOOM_KEY = 'legato:zoom-v2';
export const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const PANE_FRACTION_AT_100 = 0.5;
/**
 * How wide a "fit the screen" page gets, in CSS pixels: centred, a comfortable
 * reading width; full, the whole window (up to where lines get hard to follow).
 */
export type PageWidth = 'center' | 'full';

/** The settings drawer is split into tabs: playing, the voices, how the page looks, the source text. */
export type SettingsTab = 'practice' | 'voices' | 'layout' | 'more';
export const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'practice', label: tr("播放") },
  { id: 'voices', label: tr("聲部") },
  { id: 'layout', label: tr("版面") },
  { id: 'more', label: tr("原始文字") },
];
export const SETTINGS_TAB_KEY = 'legato:settings-tab';
export function initialSettingsTab(): SettingsTab {
  try {
    const v = localStorage.getItem(SETTINGS_TAB_KEY);
    return SETTINGS_TABS.some((t) => t.id === v) ? (v as SettingsTab) : 'practice';
  } catch {
    return 'practice';
  }
}
export const PAGE_WIDTH_KEY = 'legato:page-width';
export const PAGE_MAX_WIDTH: Record<PageWidth, number> = { center: 1100, full: 1800 };
export function initialPageWidth(): PageWidth {
  try {
    return localStorage.getItem(PAGE_WIDTH_KEY) === 'full' ? 'full' : 'center';
  } catch {
    return 'center';
  }
}

export function initialZoom(): number {
  try {
    const v = Number(localStorage.getItem(ZOOM_KEY));
    if (ZOOM_STEPS.includes(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return 1;
}

export function stepZoom(z: number, dir: 1 | -1): number {
  const i = ZOOM_STEPS.findIndex((s) => s >= z - 1e-9);
  const at = i < 0 ? ZOOM_STEPS.length - 1 : i;
  return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + dir))];
}

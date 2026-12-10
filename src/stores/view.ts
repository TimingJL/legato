// How the score is drawn: zoom, measures per line, page width, bar numbers,
// and concert pitch for transposing parts. All but concert pitch are
// remembered in localStorage.
import { create } from 'zustand';
import type { BarNumbers } from '../legato/format';
import {
  BARS_KEY,
  initialBars,
  initialLayout,
  initialPageWidth,
  initialZoom,
  LAYOUT_KEY,
  PAGE_WIDTH_KEY,
  stepZoom,
  ZOOM_KEY,
  type Layout,
  type PageWidth,
} from '../app/preferences';

interface ViewState {
  zoom: number;
  layout: Layout;
  pageWidth: PageWidth;
  barNumbers: BarNumbers;
  /** Show transposing parts at concert pitch (a conductor's score). */
  concert: boolean;
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function initial<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export const useView = create<ViewState>()(() => ({
  zoom: initial(initialZoom, 1),
  layout: initial(initialLayout, 'auto'),
  pageWidth: initial(initialPageWidth, 'center'),
  barNumbers: initial(initialBars, 'every'),
  concert: false,
}));

const set = useView.setState;

export function setZoom(zoom: number): void {
  set({ zoom });
  remember(ZOOM_KEY, String(zoom));
}

/** One zoom step in or out (stops at the ends). */
export const zoomBy = (dir: 1 | -1) => setZoom(stepZoom(useView.getState().zoom, dir));

export function setLayout(layout: Layout): void {
  set({ layout });
  remember(LAYOUT_KEY, String(layout));
}

export function setPageWidth(pageWidth: PageWidth): void {
  set({ pageWidth });
  remember(PAGE_WIDTH_KEY, pageWidth);
}

export function setBarNumbers(barNumbers: BarNumbers): void {
  set({ barNumbers });
  remember(BARS_KEY, barNumbers);
}

export const setConcert = (concert: boolean) => set({ concert });

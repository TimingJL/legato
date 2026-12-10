// What the interface shows around the score: which panels and dialogs are
// open, the settings tab, and the toast message. Components read and change
// this directly instead of having App pass `open` / `onClose` down to them.
import { useCallback } from 'react';
import { create } from 'zustand';
import { initialSettingsTab, SETTINGS_TAB_KEY, type SettingsTab } from '../app/preferences';

export type Panel = 'library' | 'settings' | 'export' | 'metronome' | 'notes' | 'info' | 'externalAi';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  message: string;
  /** A button on the toast, e.g. "查看" to open the reminders. */
  action?: ToastAction;
  /** Changes every time, so the same message shown twice restarts its timer. */
  id: number;
}

interface UiState {
  open: Record<Panel, boolean>;
  settingsTab: SettingsTab;
  toast: Toast | null;
  openPanel: (panel: Panel) => void;
  closePanel: (panel: Panel) => void;
  /** Open the settings drawer on one tab. */
  openSettings: (tab?: SettingsTab) => void;
  pickSettingsTab: (tab: SettingsTab) => void;
  showToast: (message: string, action?: ToastAction) => void;
  clearToast: () => void;
}

const CLOSED: Record<Panel, boolean> = {
  library: false,
  settings: false,
  export: false,
  metronome: false,
  notes: false,
  info: false,
  externalAi: false,
};

let toastId = 0;

function rememberTab(tab: SettingsTab) {
  try {
    localStorage.setItem(SETTINGS_TAB_KEY, tab);
  } catch {
    /* storage unavailable */
  }
}

export const useUi = create<UiState>()((set) => ({
  open: CLOSED,
  settingsTab: initialSettingsTab(),
  toast: null,
  openPanel: (panel) => set((s) => ({ open: { ...s.open, [panel]: true } })),
  closePanel: (panel) => set((s) => ({ open: { ...s.open, [panel]: false } })),
  openSettings: (tab) =>
    set((s) => {
      if (tab) rememberTab(tab);
      return { open: { ...s.open, settings: true }, settingsTab: tab ?? s.settingsTab };
    }),
  pickSettingsTab: (tab) => {
    rememberTab(tab);
    set({ settingsTab: tab });
  },
  showToast: (message, action) => set({ toast: message ? { message, action, id: ++toastId } : null }),
  clearToast: () => set({ toast: null }),
}));

/** Show a message from outside React (event handlers in plain modules, async jobs). */
export const toast = (message: string, action?: ToastAction) => useUi.getState().showToast(message, action);

/** How long a toast stays: longer for long messages, and when it has a button. */
export function toastDuration(t: Toast): number {
  return Math.max(t.action ? 7000 : 2500, t.message.length * 120);
}

// The actions never change, so plain functions work anywhere, in or outside components.
export const { openPanel, closePanel, openSettings, pickSettingsTab, clearToast } = useUi.getState();

/** For a panel component: whether it is open, and a stable function that closes it. */
export function usePanel(panel: Panel): [boolean, () => void] {
  const open = useUi((s) => s.open[panel]);
  const close = useCallback(() => closePanel(panel), [panel]);
  return [open, close];
}

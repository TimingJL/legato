// Which dialog is open, and the short message at the bottom of the page.
// Components and hooks read this themselves. They do not receive setters from App.

import { create } from 'zustand';
import { SETTINGS_TAB_KEY, initialSettingsTab, type SettingsTab } from './preferences';

export type DialogName = 'library' | 'settings' | 'export' | 'notes' | 'info' | 'metronome' | 'external';

export type ToastAction = { for: string; label: string; run: () => void };

export type ExportTarget = { id: string; src: string };

interface UiState {
  message: string;
  action: ToastAction | null;
  toast: (message: string, action?: { label: string; run: () => void }) => void;
  dismissToast: () => void;
  library: boolean;
  settings: boolean;
  export: boolean;
  notes: boolean;
  info: boolean;
  metronome: boolean;
  external: boolean;
  exportTarget: ExportTarget | null;
  settingsTab: SettingsTab;
  open: (name: DialogName) => void;
  close: (name: DialogName) => void;
  openExport: (target: ExportTarget | null) => void;
  openSettings: (tab?: SettingsTab) => void;
  pickSettingsTab: (tab: SettingsTab) => void;
}

function rememberTab(tab: SettingsTab) {
  try {
    localStorage.setItem(SETTINGS_TAB_KEY, tab);
  } catch {
    /* storage unavailable */
  }
}

export const useUi = create<UiState>((set) => ({
  message: '',
  action: null,
  toast: (message, action) =>
    set({
      message,
      action: action ? { for: message, label: action.label, run: action.run } : null,
    }),
  dismissToast: () => set({ message: '', action: null }),
  library: false,
  settings: false,
  export: false,
  notes: false,
  info: false,
  metronome: false,
  external: false,
  exportTarget: null,
  settingsTab: initialSettingsTab(),
  open: (name) =>
    set((state) => ({
      [name]: true,
      exportTarget: name === 'export' ? null : state.exportTarget,
    })),
  close: (name) => set({ [name]: false }),
  openExport: (target) => set({ export: true, exportTarget: target }),
  openSettings: (tab) => {
    if (tab) {
      rememberTab(tab);
      set({ settings: true, settingsTab: tab });
      return;
    }
    set({ settings: true });
  },
  pickSettingsTab: (tab) => {
    rememberTab(tab);
    set({ settingsTab: tab });
  },
}));

export function toast(message: string, action?: { label: string; run: () => void }) {
  useUi.getState().toast(message, action);
}

export function dismissToast() {
  useUi.getState().dismissToast();
}

export function openDialog(name: DialogName) {
  useUi.getState().open(name);
}

export function closeDialog(name: DialogName) {
  useUi.getState().close(name);
}

export function openExport(target: ExportTarget | null) {
  useUi.getState().openExport(target);
}

export function openSettings(tab?: SettingsTab) {
  useUi.getState().openSettings(tab);
}

export function dialogsOpen(): boolean {
  const ui = useUi.getState();
  return ui.library || ui.settings || ui.export || ui.notes || ui.info;
}

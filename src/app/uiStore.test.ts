import { beforeEach, describe, expect, it } from 'vitest';
import { closeDialog, openDialog, openExport, openSettings, toast, useUi } from './uiStore';

beforeEach(() => {
  useUi.setState(useUi.getInitialState(), true);
});

describe('ui store', () => {
  it('shows a toast, and a later toast drops the previous button', () => {
    toast('已複製', { label: '查看', run: () => {} });
    expect(useUi.getState().message).toBe('已複製');
    expect(useUi.getState().action?.label).toBe('查看');
    toast('下一則');
    expect(useUi.getState().message).toBe('下一則');
    expect(useUi.getState().action).toBeNull();
  });

  it('opens one dialog without opening the others', () => {
    openDialog('library');
    const ui = useUi.getState();
    expect(ui.library).toBe(true);
    expect(ui.settings).toBe(false);
    closeDialog('library');
    expect(useUi.getState().library).toBe(false);
  });

  it('remembers which score an export is for', () => {
    openExport({ id: 'other', src: 'X:1' });
    expect(useUi.getState().export).toBe(true);
    expect(useUi.getState().exportTarget).toEqual({ id: 'other', src: 'X:1' });
    openDialog('export');
    expect(useUi.getState().exportTarget).toBeNull();
  });

  it('opens settings on a chosen tab', () => {
    openSettings('voices');
    expect(useUi.getState().settings).toBe(true);
    expect(useUi.getState().settingsTab).toBe('voices');
  });
});

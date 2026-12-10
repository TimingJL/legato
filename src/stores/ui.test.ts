import { beforeEach, describe, expect, it } from 'vitest';
import { toast, toastDuration, useUi } from './ui';

beforeEach(() => {
  useUi.setState({ toast: null, open: { ...useUi.getState().open, settings: false, notes: false } });
});

describe('panels', () => {
  it('opens and closes one panel without touching the others', () => {
    useUi.getState().openPanel('notes');
    expect(useUi.getState().open.notes).toBe(true);
    expect(useUi.getState().open.settings).toBe(false);
    useUi.getState().closePanel('notes');
    expect(useUi.getState().open.notes).toBe(false);
  });

  it('opens the settings drawer on a given tab', () => {
    useUi.getState().openSettings('voices');
    expect(useUi.getState().open.settings).toBe(true);
    expect(useUi.getState().settingsTab).toBe('voices');
  });
});

describe('toast', () => {
  it('shows a message with its own button', () => {
    let ran = false;
    toast('已匯入', { label: '查看', run: () => (ran = true) });
    const t = useUi.getState().toast!;
    expect(t.message).toBe('已匯入');
    t.action!.run();
    expect(ran).toBe(true);
  });

  it('a new message replaces the old one and its button', () => {
    toast('one', { label: '查看', run: () => {} });
    toast('two');
    expect(useUi.getState().toast).toMatchObject({ message: 'two', action: undefined });
  });

  it('the same message twice counts as a new toast', () => {
    toast('same');
    const first = useUi.getState().toast!.id;
    toast('same');
    expect(useUi.getState().toast!.id).not.toBe(first);
  });

  it('stays longer when it has a button or a long message', () => {
    expect(toastDuration({ message: 'ok', id: 1 })).toBe(2500);
    expect(toastDuration({ message: 'ok', id: 1, action: { label: 'x', run: () => {} } })).toBe(7000);
    expect(toastDuration({ message: 'x'.repeat(50), id: 1 })).toBe(6000);
  });
});

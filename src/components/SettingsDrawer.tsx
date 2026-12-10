// The settings drawer: one tab strip, and the panel for the tab that is open.
import type { ComponentProps } from 'react';
import { SETTINGS_TABS, type SettingsTab } from '../app/preferences';
import { t as tr } from '../i18n';
import { closeDialog, useUi } from '../app/uiStore';
import { Drawer } from './Drawer';
import { LayoutSettings } from './settings/LayoutSettings';
import { PracticeSettings } from './settings/PracticeSettings';
import { SourceSettings } from './settings/SourceSettings';
import { VoicesSettings } from './settings/VoicesSettings';

export function SettingsDrawer(props: {
  practice: ComponentProps<typeof PracticeSettings>;
  voices: ComponentProps<typeof VoicesSettings>;
  layout: ComponentProps<typeof LayoutSettings>;
  source: ComponentProps<typeof SourceSettings>;
}) {
  const open = useUi((s) => s.settings);
  const tab = useUi((s) => s.settingsTab);
  const onClose = () => closeDialog('settings');
  const onTab = (next: SettingsTab) => useUi.getState().pickSettingsTab(next);
  return (
    <Drawer side="right" open={open} onClose={onClose} title={tr('設定')}>
      <div className="settings-tabs" role="tablist" aria-label={tr('設定分類')}>
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : ''}
            onClick={() => onTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'practice' && <PracticeSettings {...props.practice} />}
      {tab === 'voices' && <VoicesSettings {...props.voices} />}
      {tab === 'layout' && <LayoutSettings {...props.layout} />}
      {tab === 'more' && <SourceSettings {...props.source} />}
    </Drawer>
  );
}

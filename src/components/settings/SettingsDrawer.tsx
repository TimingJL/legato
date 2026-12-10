// The settings drawer: a tab each for playing, the voices, the page, and the score's text.
import { Drawer } from '../Drawer';
import { PracticeSettings } from './PracticeSettings';
import { VoicesSettings } from './VoicesSettings';
import { LayoutSettings } from './LayoutSettings';
import { SourceSettings } from './SourceSettings';
import { SETTINGS_TABS } from '../../app/preferences';
import { pickSettingsTab, usePanel, useUi } from '../../stores/ui';
import '../SettingsTabs.css';
import { t as tr } from '../../i18n';

export function SettingsDrawer() {
  const [open, onClose] = usePanel('settings');
  const settingsTab = useUi((u) => u.settingsTab);
  return (
    <Drawer side="right" open={open} onClose={onClose} title={tr("設定")}>
      <div className="settings-tabs" role="tablist" aria-label={tr("設定分類")}>
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={settingsTab === t.id}
            className={settingsTab === t.id ? 'on' : ''}
            onClick={() => pickSettingsTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {settingsTab === 'practice' && (
        <PracticeSettings />
      )}

      {settingsTab === 'voices' && <VoicesSettings />}

      {settingsTab === 'layout' && (
        <LayoutSettings />
      )}

      {settingsTab === 'more' && (
        <SourceSettings />
      )}
    </Drawer>
  );
}

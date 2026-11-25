// "Import settings from another IDE…" in Settings (General and Keymap): the import window
// (ImportSettingsDialog.tsx) opens over the closed Settings.
import { Import } from 'lucide-react';
import { useT } from '../../i18n';
import { useSettingsDialog } from '../../store/settingsDialog';
import { useSettingsImport } from '../../store/settingsImport';
import { Setting } from '../ui';

export function ImportSettingsSetting() {
  const t = useT();
  return (
    <Setting title={t('imports.settings.open')} desc={t('imports.settings.openDesc')}>
      <button
        type="button"
        className="btn"
        onClick={() => {
          useSettingsDialog.getState().hide();
          useSettingsImport.getState().show();
        }}
      >
        <Import size={14} aria-hidden />
        {t('imports.settings.title')}
      </button>
    </Setting>
  );
}

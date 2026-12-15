// "Open in Baku" in the file manager's context menu (baku_core::shell_integration): added or
// removed for the current user, labelled in the language of the UI when it is added.
import { useEffect, useState } from 'react';
import { t as translate, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { ShellIntegration } from '../../lib/types';
import { notify } from '../../store/toasts';
import { Setting, Switch } from '../ui';

export function ShellIntegrationSetting() {
  const t = useT();
  const [state, setState] = useState<ShellIntegration | null>(null);
  const [busy, setBusy] = useState(false);

  // React tip: `alive` drops an answer arriving after the window closed (no state update on an
  // unmounted component).
  useEffect(() => {
    let alive = true;
    void backend.shellIntegration().then(
      (s) => alive && setState(s),
      () => alive && setState({ supported: false, installed: false }),
    );
    return () => {
      alive = false;
    };
  }, []);

  const change = async (on: boolean) => {
    setBusy(true);
    try {
      setState(await backend.setShellIntegration(on, translate('settings.shellIntegration')));
    } catch (error) {
      notify.error(translate('settings.shellIntegrationFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const supported = state?.supported ?? true;
  return (
    <Setting
      title={t('settings.shellIntegration')}
      desc={
        supported ? t('settings.shellIntegrationDesc') : t('settings.shellIntegrationUnsupported')
      }
    >
      <Switch
        label={t('settings.shellIntegration')}
        on={!!state?.installed}
        disabled={!state || !supported || busy}
        onChange={(on) => void change(on)}
      />
    </Setting>
  );
}

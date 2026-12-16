// Settings › Editor › Git (issue #75): the integration itself (off: no repository opened), the
// gutter of the changes against HEAD, the blame of the cursor's line (off by default: a blame per
// open file) and the Git code lenses of the members (last change, authors).
import { useT } from '../../i18n';
import { useSettings } from '../../store/settings';
import { Setting, Switch } from '../ui';

export function GitSettings() {
  const t = useT();
  const enabled = useSettings((s) => s.gitEnabled);
  const gutter = useSettings((s) => s.gitGutter);
  const blameLine = useSettings((s) => s.gitBlameLine);
  const codeLens = useSettings((s) => s.gitCodeLens);
  return (
    <>
      <h3>{t('git.settings.title')}</h3>
      <Setting title={t('git.settings.enabled')} desc={t('git.settings.enabledDesc')}>
        <Switch
          label={t('git.settings.enabled')}
          on={enabled}
          onChange={(on) => useSettings.getState().set({ gitEnabled: on })}
        />
      </Setting>
      <Setting title={t('git.settings.gutter')} desc={t('git.settings.gutterDesc')}>
        <Switch
          label={t('git.settings.gutter')}
          disabled={!enabled}
          on={gutter}
          onChange={(on) => useSettings.getState().set({ gitGutter: on })}
        />
      </Setting>
      <Setting title={t('git.settings.blameLine')} desc={t('git.settings.blameLineDesc')}>
        <Switch
          label={t('git.settings.blameLine')}
          disabled={!enabled}
          on={blameLine}
          onChange={(on) => useSettings.getState().set({ gitBlameLine: on })}
        />
      </Setting>
      <Setting title={t('git.settings.codeLens')} desc={t('git.settings.codeLensDesc')}>
        <Switch
          label={t('git.settings.codeLens')}
          disabled={!enabled}
          on={codeLens}
          onChange={(on) => useSettings.getState().set({ gitCodeLens: on })}
        />
      </Setting>
    </>
  );
}

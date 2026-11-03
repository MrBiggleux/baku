// Settings › Editor › Git (issue #75): the gutter of the changes against HEAD and the blame of
// the cursor's line (off by default: a blame per open file).
import { useT } from '../../i18n';
import { useSettings } from '../../store/settings';
import { Setting, Switch } from '../ui';

export function GitSettings() {
  const t = useT();
  const gutter = useSettings((s) => s.gitGutter);
  const blameLine = useSettings((s) => s.gitBlameLine);
  return (
    <>
      <h3>{t('git.settings.title')}</h3>
      <Setting title={t('git.settings.gutter')} desc={t('git.settings.gutterDesc')}>
        <Switch
          label={t('git.settings.gutter')}
          on={gutter}
          onChange={(on) => useSettings.getState().set({ gitGutter: on })}
        />
      </Setting>
      <Setting title={t('git.settings.blameLine')} desc={t('git.settings.blameLineDesc')}>
        <Switch
          label={t('git.settings.blameLine')}
          on={blameLine}
          onChange={(on) => useSettings.getState().set({ gitBlameLine: on })}
        />
      </Setting>
    </>
  );
}

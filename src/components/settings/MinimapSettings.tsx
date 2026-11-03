// Settings › Editor (issue #71): the minimap (shown, side, size) and the open editors reopened
// with each workspace.
import { useT } from '../../i18n';
import { MINIMAP_SIZES, useSettings, type MinimapSettings as Minimap } from '../../store/settings';
import { Select } from '../Select';
import { Segmented, Setting, Switch } from '../ui';

export function MinimapSettings() {
  const t = useT();
  const minimap = useSettings((s) => s.minimap);
  const restoreEditors = useSettings((s) => s.restoreEditors);
  const set = (patch: Partial<Minimap>) =>
    useSettings.getState().set({ minimap: { ...useSettings.getState().minimap, ...patch } });
  return (
    <>
      <h3>{t('groups.minimap.title')}</h3>
      <Setting title={t('groups.minimap.show')} desc={t('groups.minimap.showDesc')}>
        <Switch
          label={t('groups.minimap.show')}
          on={minimap.enabled}
          onChange={(enabled) => set({ enabled })}
        />
      </Setting>
      <Setting title={t('groups.minimap.side')}>
        <Segmented<Minimap['side']>
          aria-label={t('groups.minimap.side')}
          value={minimap.side}
          options={[
            { value: 'left', label: t('groups.minimap.left') },
            { value: 'right', label: t('groups.minimap.right') },
          ]}
          onChange={(side) => set({ side })}
        />
      </Setting>
      <Setting title={t('groups.minimap.size')} desc={t('groups.minimap.sizeDesc')}>
        <Select<Minimap['size']>
          className="settings-select"
          aria-label={t('groups.minimap.size')}
          value={minimap.size}
          disabled={!minimap.enabled}
          options={MINIMAP_SIZES.map((size) => ({
            value: size,
            label: t(`groups.minimap.sizes.${size}`),
          }))}
          onChange={(size) => set({ size })}
        />
      </Setting>
      <Setting title={t('groups.restore.title')} desc={t('groups.restore.desc')}>
        <Switch
          label={t('groups.restore.title')}
          on={restoreEditors}
          onChange={(on) => useSettings.getState().set({ restoreEditors: on })}
        />
      </Setting>
    </>
  );
}

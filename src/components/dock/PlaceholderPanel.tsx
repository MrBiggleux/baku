import { useT } from '../../i18n';
import { PANELS, type PanelProps } from './panels';

/** Panel not built yet: its icon, its title and the milestone that brings it. */
export function PlaceholderPanel({ id }: PanelProps) {
  const t = useT();
  const { icon: Icon, titleKey, milestone = '' } = PANELS[id];
  return (
    <div className="dock-placeholder">
      <Icon size={28} aria-hidden />
      <h2>{t(titleKey)}</h2>
      <p>{t('dock.comingIn', { milestone })}</p>
    </div>
  );
}

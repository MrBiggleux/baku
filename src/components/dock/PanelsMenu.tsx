// From Loginu d1cbe0a `src/components/dock/PanelsMenu.tsx` and Makeneko 08ae795 `dockMenu`;
// differences: English comments, local `DockMenu` (check box items, keyboard), no AI or focus
// mode filters; unpinned panels (issue #68) checked while on their edge, slid out when chosen.
import { PanelsTopLeft, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { autoHidden, panelDocked, panelShown, zoneOf } from '../../lib/docking';
import { PANEL_IDS, type PanelId } from '../../lib/panels';
import { useLayout } from '../../store/layout';
import { DockMenu, type DockMenuEntry } from './DockMenu';
import { PANELS } from './panels';

/**
 * "Panels" button (title bar, later the View menu): one panel per line, checked when it is open,
 * to show or close it wherever it is docked. The menu stays open to toggle several in a row.
 */
export function PanelsMenu() {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);

  const toggle = (id: PanelId) => {
    const { show, hide, flyout } = useLayout.getState();
    // Open but behind another tab or in a collapsed zone: brought to the front. Unpinned: slid
    // out, or closed when it already is.
    if (panelShown(docking, id) || (autoHidden(docking, id) && flyout?.panel === id)) hide(id);
    else show(id);
  };

  const items: DockMenuEntry[] = [
    ...PANEL_IDS.map((id) => {
      const { titleKey, icon: Icon } = PANELS[id];
      const zone = zoneOf(docking, id);
      return {
        label: t(titleKey),
        icon: <Icon size={14} />,
        checked: panelDocked(docking, id),
        hint: t(`dock.zones.${zone}`),
        keepOpen: true,
        onSelect: () => toggle(id),
      };
    }),
    'separator',
    {
      label: t('dock.reset'),
      icon: <RotateCcw size={14} />,
      onSelect: () => useLayout.getState().resetLayout(),
    },
  ];

  return (
    <>
      <button
        type="button"
        className={`icon-btn${at ? ' active' : ''}`}
        title={t('dock.menu')}
        aria-label={t('dock.menu')}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: rect.left, y: rect.bottom + 4 });
        }}
      >
        <PanelsTopLeft size={16} />
      </button>
      {at && (
        <DockMenu title={t('dock.menuTitle')} items={items} at={at} onClose={() => setAt(null)} />
      )}
    </>
  );
}

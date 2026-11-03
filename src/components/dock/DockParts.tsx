// Parts of the dock shared by the docked groups (Dock.tsx) and the unpinned panels
// (AutoHide.tsx). From Loginu d1cbe0a `src/components/dock/Dock.tsx` and Makeneko 08ae795
// `src/components/workspace/Dock.tsx` (moved out of Dock.tsx for issue #68; differences as in
// Dock.tsx).
import { memo, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '../../i18n';
import { horizontal, type Zone } from '../../lib/docking';
import type { PanelId } from '../../lib/panels';
import { DEFAULT_SIZES, useLayout } from '../../store/layout';
import { paneId, tabId } from './ids';
import { PANELS } from './panels';
import { PlaceholderPanel } from './PlaceholderPanel';

/**
 * Content of a panel. Every open panel of a group stays mounted (hidden behind the displayed
 * tab), so it keeps its state. React tip: `memo` with simple props (strings, a boolean): the
 * panel is not re-rendered while its zone is resized.
 */
export const PanelPane = memo(function PanelPane({
  id,
  zone,
  active,
}: {
  id: PanelId;
  zone: Zone;
  active: boolean;
}) {
  const Panel = PANELS[id].component ?? PlaceholderPanel;
  return (
    <div
      className="dock-pane"
      role="tabpanel"
      id={paneId(id)}
      aria-labelledby={tabId(id)}
      hidden={!active}
      tabIndex={0}
    >
      <Panel id={id} zone={zone} />
    </div>
  );
});

/** Space kept by the centre when a zone grows: width, height. */
const KEEP_WIDTH = 280;
const KEEP_HEIGHT = 120;

/**
 * Maximum size of a zone: its own plus what the centre can give up (it keeps enough to show a
 * few lines of code). Measured when the handle is used: no fixed ceiling, a large screen allows
 * a very large panel.
 */
function maxSize(zone: Zone, dock: HTMLElement) {
  const root = dock.closest('.dock-root');
  const measure = (el: Element | null | undefined, height: boolean) =>
    el ? (height ? el.getBoundingClientRect().height : el.getBoundingClientRect().width) : 0;
  const own = measure(dock, horizontal(zone));
  const center = root?.querySelector('.dock-center');
  switch (zone) {
    case 'left':
    case 'right':
      return own + measure(center, false) - KEEP_WIDTH;
    case 'bottom':
      return own + measure(center, true) - KEEP_HEIGHT;
    case 'footer':
      // The row above keeps the centre and a bottom zone of minimal height.
      return own + measure(root?.querySelector('.dock-row'), true) - KEEP_HEIGHT * 2;
  }
}

/**
 * Handle resizing the zone, on its inner edge (drag, keyboard arrows; double click or Home: the
 * default size).
 */
export function Resizer({ zone }: { zone: Zone }) {
  const t = useT();
  const size = useLayout((s) => s.sizes[zone]);
  const row = horizontal(zone);
  // Growing direction: towards the centre.
  const sign = zone === 'left' ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const start = row ? e.clientY : e.clientX;
    const startSize = useLayout.getState().sizes[zone];
    const max = maxSize(zone, handle.parentElement!);
    handle.classList.add('dragging');
    document.body.classList.add(row ? 'resizing-row' : 'resizing-col');

    const move = (ev: globalThis.PointerEvent) => {
      const delta = (row ? ev.clientY : ev.clientX) - start;
      useLayout.getState().resize(zone, startSize + sign * delta, max);
    };
    const up = () => {
      handle.classList.remove('dragging');
      document.body.classList.remove('resizing-row', 'resizing-col');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 50 : 10;
    const max = maxSize(zone, e.currentTarget.parentElement!);
    const { resize } = useLayout.getState();
    // Arrow towards the centre: larger.
    const grow = row ? 'ArrowUp' : zone === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = row ? 'ArrowDown' : zone === 'left' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === grow) resize(zone, size + step, max);
    else if (e.key === shrink) resize(zone, size - step, max);
    else if (e.key === 'Home' || e.key === 'Enter') resize(zone, DEFAULT_SIZES[zone], max);
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={`dock-resizer dock-resizer-${zone}`}
      role="separator"
      aria-orientation={row ? 'horizontal' : 'vertical'}
      aria-valuenow={size}
      aria-label={t('dock.resizeZone')}
      tabIndex={0}
      title={t('dock.resizeZone')}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => useLayout.getState().resize(zone, DEFAULT_SIZES[zone])}
    />
  );
}

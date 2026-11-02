// From Loginu d1cbe0a `src/components/dock/Dock.tsx` and Makeneko 08ae795
// `src/components/workspace/Dock.tsx`; differences: English comments; one `Dock` component with
// the centre as a slot (`center`), the zones around it; Loginu's structure (panel registry, zone
// handle measuring what the centre can give up, tab menu) with Makeneko's later fixes (group
// shares through `groupShare`, every open panel of a group kept mounted so a terminal or an
// output keeps its state and scroll, drop surfaces filtering the dragged kind, ghost through
// `DragGhost`); keyboard: arrows between tabs, Shift+F10 / context menu key for the tab menu,
// zone and group handles moved with the arrows; local `DockMenu` until the UI kit's menu exists;
// no zone animation through `motion` (CSS fade, off with "reduce motion").
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronUp,
  Columns2,
  PanelBottom,
  RotateCcw,
  Rows2,
  SquareStack,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  Fragment,
  memo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useT, type MessageKey } from '../../i18n';
import {
  groupActive,
  groupPanels,
  groupShare,
  horizontal,
  locate,
  visibleGroups,
  zoneVisible,
  ZONES,
  type DockGroup,
  type DockTarget,
  type Zone,
} from '../../lib/docking';
import type { PanelId } from '../../lib/panels';
import { beginDrag, useDrag, useDropSurface, useDropTarget, type DragData } from '../../store/drag';
import { DEFAULT_SIZES, GROUP_RATIO_LIMITS, useLayout } from '../../store/layout';
import { DockMenu, type DockMenuEntry } from './DockMenu';
import { PANELS } from './panels';
import { PlaceholderPanel } from './PlaceholderPanel';

/** Icon of each zone (tab menu, drop guides). */
const ZONE_ICONS: Record<Zone, LucideIcon> = {
  left: ArrowLeftToLine,
  right: ArrowRightToLine,
  bottom: PanelBottom,
  footer: ArrowDownToLine,
};

/** Only panel tabs dock (other kinds of drag will come: files, editor tabs). */
const isPanelDrag = (data: DragData) => data.kind === 'panel';

/** DOM ids of a tab and of its panel (`aria-controls` / `aria-labelledby`). */
const tabId = (panel: PanelId) => `dock-tab-${panel}`;
const paneId = (panel: PanelId) => `dock-pane-${panel}`;

/**
 * Dock of the window, like Visual Studio: zones left and right (full height), at the bottom
 * (below the centre) and at the very bottom (full width), around the `center` slot (the editor).
 * Tool panels are tabs in groups, dragged from one place to another with drop guides, or moved
 * from the menu of their tab.
 */
export function Dock({ center, centerLabel }: { center: ReactNode; centerLabel?: string }) {
  return (
    <div className="dock-root">
      <div className="dock-row">
        <DockZone zone="left" />
        <div className="dock-main">
          <main className="dock-center" aria-label={centerLabel}>
            {center}
          </main>
          <DockZone zone="bottom" />
        </div>
        <DockZone zone="right" />
      </div>
      <DockZone zone="footer" />
      <DockGuides />
    </div>
  );
}

/**
 * Docking zone: its groups of tabs (stacked on the sides, side by side at the bottom) separated
 * by handles, and the handle that resizes the zone.
 */
function DockZone({ zone }: { zone: Zone }) {
  const docking = useLayout((s) => s.docking);
  const size = useLayout((s) => s.sizes[zone]);
  if (!zoneVisible(docking, zone)) return null;

  const row = horizontal(zone);
  const groups = visibleGroups(docking, zone);
  const style: CSSProperties = row ? { height: size } : { width: size };

  return (
    <div className={`dock dock-${zone}`} style={style}>
      <Resizer zone={zone} />
      {groups.map((group, i) => {
        const active = groupActive(docking, group);
        return (
          <Fragment key={group.id}>
            {i > 0 && <GroupSplitter zone={zone} a={groups[i - 1]} b={group} />}
            <div className="dock-group" style={{ flex: `${groupShare(groups, group)} 1 0` }}>
              <div className="dock-head">
                <GroupTabs zone={zone} group={group} />
                <HideButton zone={zone} group={group} />
              </div>
              <div className="dock-body">
                {groupPanels(docking, group).map((panel) => (
                  <PanelPane key={panel} id={panel} zone={zone} active={panel === active} />
                ))}
              </div>
              <GroupGuides zone={zone} group={group} />
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * Content of a panel. Every open panel of a group stays mounted (hidden behind the displayed
 * tab), so it keeps its state. React tip: `memo` with simple props (strings, a boolean): the
 * panel is not re-rendered while its zone is resized.
 */
const PanelPane = memo(function PanelPane({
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

/**
 * Close button of a group: collapses the zone when it is alone in it (the panels menu reopens it
 * as it was), otherwise closes the group (its panels will reopen at this place).
 */
function HideButton({ zone, group }: { zone: Zone; group: DockGroup<PanelId> }) {
  const t = useT();
  const alone = useLayout((s) => visibleGroups(s.docking, zone).length <= 1);
  const title = t(alone ? 'dock.collapse' : 'dock.closeGroup');
  return (
    <button
      type="button"
      className="icon-btn small"
      title={title}
      aria-label={title}
      onClick={() => useLayout.getState().closeGroup(zone, group.id)}
    >
      <X size={14} />
    </button>
  );
}

/**
 * Tabs of a group: a click shows the panel, a drag docks it elsewhere (drop guides), a right
 * click (or Shift+F10) opens its menu; arrows move between the tabs. The tab strip also receives
 * a dropped panel, at the marked position (to reorder the tabs).
 */
function GroupTabs({ zone, group }: { zone: Zone; group: DockGroup<PanelId> }) {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const panels = groupPanels(docking, group);
  const active = groupActive(docking, group);
  const surfaceId = `dock-tabs:${group.id}`;
  const target = useDropTarget<number>(surfaceId);
  const [menu, setMenu] = useState<{ panel: PanelId; at: { x: number; y: number } } | null>(null);

  useDropSurface<number>(surfaceId, {
    accepts: isPanelDrag,
    over: (x) => {
      const strip = document.querySelector(`[data-drop-surface="${surfaceId}"]`);
      const tabs = [...(strip?.querySelectorAll<HTMLElement>('[data-panel-tab]') ?? [])];
      // Before the first tab whose middle is right of the pointer, otherwise at the end.
      const at = tabs.findIndex((el) => {
        const rect = el.getBoundingClientRect();
        return x < rect.left + rect.width / 2;
      });
      return at < 0 ? group.panels.length : group.panels.indexOf(panels[at]);
    },
    drop: (data, index) =>
      data.kind === 'panel' && useLayout.getState().move(data.panel, { group: group.id, index }),
  });

  const openMenu = (panel: PanelId, element: HTMLElement, x = 0, y = 0) => {
    const rect = element.getBoundingClientRect();
    // Keyboard (context menu key): no pointer position, the menu opens under the tab.
    setMenu({ panel, at: x || y ? { x, y } : { x: rect.left, y: rect.bottom + 2 } });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, panel: PanelId) => {
    if (e.key === 'F10' && e.shiftKey) {
      e.preventDefault();
      openMenu(panel, e.currentTarget);
      return;
    }
    const index = panels.indexOf(panel);
    const next =
      e.key === 'ArrowRight'
        ? panels[(index + 1) % panels.length]
        : e.key === 'ArrowLeft'
          ? panels[(index - 1 + panels.length) % panels.length]
          : e.key === 'Home'
            ? panels[0]
            : e.key === 'End'
              ? panels[panels.length - 1]
              : null;
    if (!next) return;
    e.preventDefault();
    useLayout.getState().show(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <div
      className={`dock-tabs${target !== null ? ' drop' : ''}`}
      role="tablist"
      data-drop-surface={surfaceId}
    >
      {panels.map((panel) => {
        const { titleKey, icon: Icon } = PANELS[panel];
        const marker = target !== null && group.panels.indexOf(panel) === target;
        const selected = active === panel;
        return (
          <button
            key={panel}
            type="button"
            role="tab"
            id={tabId(panel)}
            aria-controls={paneId(panel)}
            aria-selected={selected}
            // Roving focus: Tab reaches the displayed tab, the arrows the others.
            tabIndex={selected ? 0 : -1}
            data-panel-tab={panel}
            className={`dock-tab${selected ? ' active' : ''}${marker ? ' drop-before' : ''}`}
            aria-label={t(titleKey)}
            title={`${t(titleKey)}\n${t('dock.tabHint')}`}
            onClick={() => useLayout.getState().show(panel)}
            onKeyDown={(e) => onKeyDown(e, panel)}
            onContextMenu={(e) => {
              e.preventDefault();
              openMenu(panel, e.currentTarget, e.clientX, e.clientY);
            }}
            onPointerDown={(e) =>
              beginDrag(
                e,
                { kind: 'panel', panel },
                { label: t(titleKey), icon: <Icon size={14} /> },
              )
            }
          >
            <Icon size={13} aria-hidden />
            <span className="dock-tab-label">{t(titleKey)}</span>
          </button>
        );
      })}
      {target !== null && target >= group.panels.length && <span className="dock-tab-marker" />}
      {menu && (
        <DockMenu
          title={t(PANELS[menu.panel].titleKey)}
          items={tabMenu(t, menu.panel, zone)}
          at={menu.at}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** Menu of a tab: dock it elsewhere, show it separately, close it, collapse its zone. */
function tabMenu(t: ReturnType<typeof useT>, panel: PanelId, zone: Zone): DockMenuEntry[] {
  const { docking, move, hide, collapse, resetLayout } = useLayout.getState();
  const { group } = locate(docking, panel);
  const row = horizontal(zone);
  const SplitIcon = row ? Columns2 : Rows2;
  return [
    ...ZONES.map((z) => {
      const Icon = z === zone ? Check : ZONE_ICONS[z];
      return {
        label: t(`dock.dockTo.${z}`),
        icon: <Icon size={14} />,
        disabled: z === zone,
        onSelect: () => move(panel, { zone: z }),
      };
    }),
    {
      label: t(row ? 'dock.splitBeside' : 'dock.splitStacked'),
      icon: <SplitIcon size={14} />,
      disabled: groupPanels(docking, group).length < 2,
      onSelect: () => move(panel, { group: group.id, split: 'after' }),
    },
    'separator',
    { label: t('dock.close'), icon: <X size={14} />, onSelect: () => hide(panel) },
    {
      label: t('dock.collapse'),
      icon: <ChevronsDownUp size={14} />,
      onSelect: () => collapse(zone),
    },
    'separator',
    { label: t('dock.reset'), icon: <RotateCcw size={14} />, onSelect: resetLayout },
  ];
}

type Place = 'before' | 'tabs' | 'after';

/**
 * Guides of a group while a tab is dragged: in the middle, add it to its tabs; on either side,
 * open a new group next to it (left / right at the bottom, above / below on the sides). The
 * targeted place is drawn in transparency.
 */
function GroupGuides({ zone, group }: { zone: Zone; group: DockGroup<PanelId> }) {
  const dragging = useDrag((s) => s.data?.kind === 'panel');
  const prefix = `dock-group:${group.id}:`;
  const target = useDrag((s) =>
    s.surface?.startsWith(prefix) ? (s.surface.slice(prefix.length) as Place) : null,
  );
  if (!dragging) return null;
  const row = horizontal(zone);
  return (
    <div className={`group-guides ${row ? 'row' : 'column'}`}>
      {target && <div className={`group-preview ${target}`} />}
      <div className="group-compass">
        {(['before', 'tabs', 'after'] as const).map((place) => (
          <GroupGuide key={place} prefix={prefix} place={place} group={group.id} row={row} />
        ))}
      </div>
    </div>
  );
}

function GroupGuide({
  prefix,
  place,
  group,
  row,
}: {
  prefix: string;
  place: Place;
  group: string;
  row: boolean;
}) {
  const t = useT();
  const id = `${prefix}${place}`;
  const active = useDrag((s) => s.surface === id);
  const target: DockTarget = place === 'tabs' ? { group } : { group, split: place };
  useDropSurface<Place>(id, {
    accepts: isPanelDrag,
    over: () => place,
    drop: (data) => data.kind === 'panel' && useLayout.getState().move(data.panel, target),
  });
  const before = place === 'before';
  const Icon =
    place === 'tabs'
      ? SquareStack
      : row
        ? before
          ? ChevronLeft
          : ChevronRight
        : before
          ? ChevronUp
          : ChevronDown;
  const label: MessageKey =
    place === 'tabs'
      ? 'dock.drop.tabs'
      : row
        ? before
          ? 'dock.drop.left'
          : 'dock.drop.right'
        : before
          ? 'dock.drop.above'
          : 'dock.drop.below';
  return (
    <div
      className={`dock-guide small${active ? ' active' : ''}`}
      data-drop-surface={id}
      title={t(label)}
      aria-label={t(label)}
    >
      <Icon size={15} aria-hidden />
    </div>
  );
}

/**
 * Drop guides while a tab is dragged, like Visual Studio: an arrow on the left, right and bottom
 * edges of the dock (very bottom: full width), and a compass in the middle (bottom: below the
 * centre); the targeted zone is drawn in transparency before the drop.
 */
function DockGuides() {
  const t = useT();
  const dragging = useDrag((s) => s.data?.kind === 'panel');
  const target = useDrag((s) =>
    s.surface?.startsWith('dock-guide:') ? (s.target as Zone | null) : null,
  );
  const sizes = useLayout((s) => s.sizes);
  const docking = useLayout((s) => s.docking);
  if (!dragging) return null;

  const shown = (zone: Zone) => (zoneVisible(docking, zone) ? sizes[zone] : 0);
  // Preview of the targeted zone, at its real place.
  const preview = (zone: Zone): CSSProperties => {
    const footer = shown('footer');
    switch (zone) {
      case 'footer':
        return { height: Math.min(sizes.footer, DEFAULT_SIZES.footer) };
      case 'bottom':
        return {
          height: Math.min(sizes.bottom, DEFAULT_SIZES.bottom),
          left: shown('left') + 4,
          right: shown('right') + 4,
          bottom: footer + 4,
        };
      default:
        return { width: sizes[zone], bottom: footer + 4 };
    }
  };

  return (
    <div className="dock-guides">
      {target && <div key={target} className={`dock-preview ${target}`} style={preview(target)} />}
      {(['left', 'right', 'footer'] as const).map((zone) => (
        <Guide key={zone} zone={zone} edge active={target === zone} />
      ))}
      <div className="dock-compass" role="group" aria-label={t('dock.dockHere')}>
        {(['left', 'bottom', 'right'] as const).map((zone) => (
          <Guide key={zone} zone={zone} active={target === zone} />
        ))}
      </div>
    </div>
  );
}

function Guide({ zone, edge = false, active }: { zone: Zone; edge?: boolean; active: boolean }) {
  const t = useT();
  const id = `dock-guide:${zone}:${edge ? 'edge' : 'center'}`;
  useDropSurface<Zone>(id, {
    accepts: isPanelDrag,
    over: () => zone,
    drop: (data) => data.kind === 'panel' && useLayout.getState().move(data.panel, { zone }),
  });
  const Icon = ZONE_ICONS[zone];
  const label = t(`dock.dockTo.${zone}`);
  return (
    <div
      className={`dock-guide ${zone}${edge ? ' edge' : ''}${active ? ' active' : ''}`}
      data-drop-surface={id}
      title={label}
      aria-label={label}
    >
      <Icon size={18} aria-hidden />
    </div>
  );
}

/**
 * Handle between two groups of a zone: shares their space (drag, keyboard arrows, double click
 * or Home for an equal share).
 */
function GroupSplitter({
  zone,
  a,
  b,
}: {
  zone: Zone;
  a: DockGroup<PanelId>;
  b: DockGroup<PanelId>;
}) {
  const t = useT();
  const row = horizontal(zone);
  // React tip: a ref keeps the state of the drag without re-rendering on every pixel.
  const drag = useRef<{ start: number; size: number } | null>(null);
  const share = a.weight / (a.weight + b.weight);
  const resize = (fraction: number) => {
    const [min, max] = GROUP_RATIO_LIMITS;
    const total = a.weight + b.weight;
    const first = Math.min(max, Math.max(min, fraction)) * total;
    useLayout.getState().resizeGroups({ [a.id]: first, [b.id]: total - first });
  };
  return (
    <div
      className={`dock-split ${row ? 'beside' : 'stacked'}`}
      role="separator"
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={t('dock.resizeGroups')}
      tabIndex={0}
      title={t('dock.resizeGroups')}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add('dragging');
        // Space of both groups: on either side of the handle.
        const before = e.currentTarget.previousElementSibling?.getBoundingClientRect();
        const after = e.currentTarget.nextElementSibling?.getBoundingClientRect();
        const size = row
          ? (before?.width ?? 0) + (after?.width ?? 0)
          : (before?.height ?? 0) + (after?.height ?? 0);
        drag.current = { start: (row ? e.clientX : e.clientY) - share * size, size };
        document.body.classList.add(row ? 'resizing-col' : 'resizing-row');
      }}
      onPointerMove={(e) => {
        if (!drag.current?.size) return;
        resize(((row ? e.clientX : e.clientY) - drag.current.start) / drag.current.size);
      }}
      onPointerUp={(e) => {
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        e.currentTarget.classList.remove('dragging');
        document.body.classList.remove('resizing-col', 'resizing-row');
      }}
      onDoubleClick={() => resize(0.5)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.03;
        const more = row ? 'ArrowRight' : 'ArrowDown';
        const less = row ? 'ArrowLeft' : 'ArrowUp';
        if (e.key === more) resize(share + step);
        else if (e.key === less) resize(share - step);
        else if (e.key === 'Home' || e.key === 'Enter') resize(0.5);
        else return;
        e.preventDefault();
      }}
    />
  );
}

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
function Resizer({ zone }: { zone: Zone }) {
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

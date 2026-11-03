// Unpinned (auto-hide) panels, as in Visual Studio (issue #68). Neither Makeneko nor Loginu has
// them: written for Baku on their docking model (lib/docking.ts).
import { Pin, RotateCcw, X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { useT } from '../../i18n';
import {
  autoHideGroups,
  groupPanels,
  horizontal,
  locate,
  type DockGroup,
  type Zone,
} from '../../lib/docking';
import type { PanelId } from '../../lib/panels';
import { useLayout } from '../../store/layout';
import { DockMenu, type DockMenuEntry } from './DockMenu';
import { PanelPane, Resizer } from './DockParts';
import { paneId, tabId } from './ids';
import { PANELS } from './panels';

/** Pointer resting on a tab before its panel slides out, and leaving it before it hides (ms). */
const HOVER_OPEN = 250;
const HOVER_CLOSE = 450;

// One flyout at a time in the window: its hover timers are shared.
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

/** Pointer over a tab: its panel slides out after a short delay (not over a clicked one). */
function hoverTab(panel: PanelId) {
  clearTimeout(closeTimer);
  clearTimeout(openTimer);
  openTimer = setTimeout(() => {
    const { flyout, openFlyout } = useLayout.getState();
    if (flyout?.mode === 'sticky' && flyout.panel !== panel) return;
    openFlyout(panel, 'hover');
  }, HOVER_OPEN);
}

/** Pointer gone: a panel opened by the pointer hides after a grace delay. */
function leave() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    const { flyout, closeFlyout } = useLayout.getState();
    if (flyout?.mode === 'hover') closeFlyout();
  }, HOVER_CLOSE);
}

const stay = () => clearTimeout(closeTimer);

/** Click or Enter on a tab: slides its panel out with the focus, or hides it again. */
function clickTab(panel: PanelId) {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  const { flyout, openFlyout, closeFlyout } = useLayout.getState();
  if (flyout?.panel === panel && flyout.mode === 'sticky') closeFlyout();
  else openFlyout(panel, 'sticky', true);
}

/**
 * Pin button of a group. Pinned (in its zone): unpins it to the edge of the window. Unpinned (in
 * its flyout): docks it back at its place. The pin lies down when the group is unpinned.
 */
export function PinButton({ group, pinned }: { group: string; pinned: boolean }) {
  const t = useT();
  const label = t(pinned ? 'dock.autoHide' : 'dock.pin');
  return (
    <button
      type="button"
      className={`icon-btn small dock-pin${pinned ? '' : ' unpinned'}`}
      data-tip={label}
      aria-label={label}
      onClick={() => useLayout.getState().setAutoHide(group, pinned)}
    >
      <Pin size={13} aria-hidden />
    </button>
  );
}

/**
 * Edge of a zone whose groups are unpinned: their tabs in a strip on the window edge, and the
 * flyout that slides over the centre.
 */
export function AutoHideEdge({ zone }: { zone: Zone }) {
  const docking = useLayout((s) => s.docking);
  const groups = autoHideGroups(docking, zone);
  if (!groups.length) return null;
  return (
    <>
      <AutoHideStrip zone={zone} groups={groups} />
      <AutoHideFlyout zone={zone} groups={groups} />
    </>
  );
}

/**
 * Tab strip of the unpinned groups of a zone. Pointer: resting on a tab slides its panel out,
 * leaving hides it; a click keeps it. Keyboard: every tab is in the Tab order, arrows move
 * between them, Enter or Space opens (focus in the panel), Escape hides, Shift+F10 the menu.
 */
function AutoHideStrip({ zone, groups }: { zone: Zone; groups: DockGroup<PanelId>[] }) {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const open = useLayout((s) => s.flyout?.panel ?? null);
  const row = horizontal(zone);
  const [menu, setMenu] = useState<{ panel: PanelId; at: { x: number; y: number } } | null>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, panel: PanelId) => {
    if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      setMenu({ panel, at: { x: rect.left, y: rect.bottom + 2 } });
      return;
    }
    if (e.key === 'Escape' && open === panel) {
      e.preventDefault();
      useLayout.getState().closeFlyout();
      return;
    }
    const tabs = [
      ...(e.currentTarget.closest('.dock-strip')?.querySelectorAll<HTMLElement>('button') ?? []),
    ];
    const index = tabs.indexOf(e.currentTarget);
    const next = row ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowDown: 1, ArrowUp: -1 };
    const step = next[e.key as keyof typeof next];
    const target =
      step !== undefined
        ? tabs[(index + step + tabs.length) % tabs.length]
        : e.key === 'Home'
          ? tabs[0]
          : e.key === 'End'
            ? tabs[tabs.length - 1]
            : null;
    if (!target) return;
    e.preventDefault();
    target.focus();
  };

  return (
    <div
      className={`dock-strip dock-strip-${zone}`}
      role="toolbar"
      aria-orientation={row ? 'horizontal' : 'vertical'}
      aria-label={t('dock.strip', { zone: t(`dock.zones.${zone}`) })}
    >
      {groups.map((group) => (
        <div key={group.id} className="dock-strip-group">
          {groupPanels(docking, group).map((panel) => {
            const { titleKey, icon: Icon } = PANELS[panel];
            const shown = open === panel;
            return (
              <button
                key={panel}
                type="button"
                id={tabId(panel)}
                className={`dock-strip-tab${shown ? ' active' : ''}`}
                aria-expanded={shown}
                aria-controls={paneId(panel)}
                data-tip={`${t(titleKey)}\n${t('dock.stripHint')}`}
                onPointerEnter={(e) => e.pointerType === 'mouse' && hoverTab(panel)}
                onPointerLeave={leave}
                onClick={() => clickTab(panel)}
                onKeyDown={(e) => onKeyDown(e, panel)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ panel, at: { x: e.clientX, y: e.clientY } });
                }}
              >
                <Icon size={13} aria-hidden />
                <span className="dock-strip-label">{t(titleKey)}</span>
              </button>
            );
          })}
        </div>
      ))}
      {menu && (
        <DockMenu
          title={t(PANELS[menu.panel].titleKey)}
          items={stripMenu(t, menu.panel)}
          at={menu.at}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/** Menu of an unpinned tab: show it, pin its group back, close it. */
function stripMenu(t: ReturnType<typeof useT>, panel: PanelId): DockMenuEntry[] {
  const { docking, openFlyout, setAutoHide, hide, resetLayout } = useLayout.getState();
  const { group } = locate(docking, panel);
  return [
    {
      label: t('dock.slideOut'),
      icon: <PanelIcon panel={panel} />,
      onSelect: () => openFlyout(panel, 'sticky', true),
    },
    { label: t('dock.pin'), icon: <Pin size={14} />, onSelect: () => setAutoHide(group.id, false) },
    'separator',
    { label: t('dock.close'), icon: <X size={14} />, onSelect: () => hide(panel) },
    'separator',
    { label: t('dock.reset'), icon: <RotateCcw size={14} />, onSelect: resetLayout },
  ];
}

function PanelIcon({ panel }: { panel: PanelId }) {
  const Icon = PANELS[panel].icon;
  return <Icon size={14} />;
}

/** Overlays out of the window's shell (menus, lists, dialogs, toasts) belong to the panel. */
const outsideShell = (el: Element) => !el.closest('.shell');

/**
 * Flyout of the unpinned panels of a zone, over the centre. Every panel stays mounted (hidden),
 * so a terminal or an output keeps its state. It hides when the pointer leaves a panel opened by
 * the pointer, when a click or the focus goes elsewhere in the window, and with Escape (the focus
 * goes back where it was). "Reduce motion": shown and hidden at once (styles/dock.css).
 */
function AutoHideFlyout({ zone, groups }: { zone: Zone; groups: DockGroup<PanelId>[] }) {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const flyout = useLayout((s) => s.flyout);
  const size = useLayout((s) => s.sizes[zone]);
  const panels = groups.flatMap((g) => groupPanels(docking, g));
  const current = flyout && panels.includes(flyout.panel) ? flyout : null;
  const ref = useRef<HTMLDivElement>(null);
  // Element focused before the panel took the focus, given back when it hides.
  const previous = useRef<HTMLElement | null>(null);
  // React tip: state adjusted during rendering (no effect): the last panel stays displayed
  // while the flyout slides away.
  const [last, setLast] = useState<PanelId | null>(null);
  if (current && current.panel !== last) setLast(current.panel);
  const shown = current?.panel ?? (last && panels.includes(last) ? last : null);
  const row = horizontal(zone);
  const panel = current?.panel;
  const focusRequest = current?.focus ?? 0;

  // Focus asked (click, Enter, a command): into the panel.
  useEffect(() => {
    if (!panel || !focusRequest) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !ref.current?.contains(active))
      previous.current = active;
    document.getElementById(paneId(panel))?.focus({ preventScroll: true });
  }, [panel, focusRequest]);

  // Hidden while the focus was inside: given back before the panel becomes inert.
  useLayoutEffect(() => {
    if (panel || !ref.current?.contains(document.activeElement)) return;
    const back = previous.current;
    previous.current = null;
    if (back?.isConnected && !ref.current.contains(back)) back.focus({ preventScroll: true });
    else if (last) document.getElementById(tabId(last))?.focus({ preventScroll: true });
  }, [panel, last]);

  // A click or the focus elsewhere in the window hides it (its own tab and overlays excepted).
  const open = !!panel;
  useEffect(() => {
    if (!open) return;
    const elsewhere = (target: EventTarget | null) => {
      const el =
        target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!el || ref.current?.contains(el) || outsideShell(el)) return false;
      return !el.closest(`.dock-strip-${zone}`);
    };
    const hide = (e: Event) => {
      if (elsewhere(e.target)) useLayout.getState().closeFlyout();
    };
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', hide, true);
    return () => {
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', hide, true);
    };
  }, [open, zone]);

  // Used (a click, the focus inside): it no longer hides when the pointer leaves.
  const keep = () => {
    const f = useLayout.getState().flyout;
    if (f?.mode === 'hover') useLayout.getState().openFlyout(f.panel, 'sticky');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // Escape belongs to a terminal or an editor inside the panel.
    if ((e.target as Element).closest('.xterm, .monaco-editor')) return;
    e.preventDefault();
    const back = previous.current;
    const tab = shown ? document.getElementById(tabId(shown)) : null;
    previous.current = null;
    useLayout.getState().closeFlyout();
    (back?.isConnected ? back : tab)?.focus({ preventScroll: true });
  };

  const title = shown ? t(PANELS[shown].titleKey) : '';
  const group = shown ? locate(docking, shown).group.id : null;
  const Icon = shown ? PANELS[shown].icon : null;

  return (
    <div
      ref={ref}
      className={`dock-flyout dock-flyout-${zone}${current ? ' open' : ''}`}
      style={row ? { height: size } : { width: size }}
      role="region"
      aria-label={title}
      // Closed: out of the Tab order and of the accessibility tree.
      inert={!current}
      onPointerEnter={stay}
      onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
      onPointerDown={keep}
      onFocus={(e: FocusEvent) => e.target !== ref.current && keep()}
      onKeyDown={onKeyDown}
    >
      <Resizer zone={zone} />
      <div className="dock-head">
        <span className="dock-flyout-title">
          {Icon && <Icon size={13} aria-hidden />}
          {title}
        </span>
        {group && <PinButton group={group} pinned={false} />}
        <button
          type="button"
          className="icon-btn small"
          data-tip={t('dock.hideFlyout')}
          aria-label={t('dock.hideFlyout')}
          onClick={() => useLayout.getState().closeFlyout()}
        >
          <X size={14} />
        </button>
      </div>
      <div className="dock-body">
        {panels.map((p) => (
          <PanelPane key={p} id={p} zone={zone} active={p === shown} />
        ))}
      </div>
    </div>
  );
}

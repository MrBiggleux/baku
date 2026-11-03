// From Makeneko 08ae795 `src/store/layout.ts` and Loginu d1cbe0a `src/store/layout.ts`;
// differences: English comments; docking and zone sizes only (no table columns, detail split or
// focus mode); built by `createLayoutStore` from the app's panel ids and default layout (ready
// for the shared Bestiaire kit); zone sizes from Loginu (minimum per zone, no fixed maximum:
// the dock measures what the centre can give up); `closeGroup` from Loginu; persisted under
// `baku.layout` without the legacy migrations of both apps; auto-hide (pin / unpin) groups and
// their flyout (issue #68, version 2), which neither app has.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  autoHidden,
  closeGroup,
  hideGroup,
  hidePanel,
  movePanel,
  normalizeDocking,
  resizeGroups,
  setAutoHide,
  setCollapsed,
  showPanel,
  togglePanel,
  type DockTarget,
  type Docking,
  type Zone,
} from '../lib/docking';
import { DEFAULT_DOCKING, PANEL_IDS, type PanelId } from '../lib/panels';

/** Minimum size of a zone, in px; the maximum depends on the window (see `resize`). */
export const MIN_SIZES: Record<Zone, number> = { left: 170, right: 200, bottom: 90, footer: 90 };

/** Width (left, right) or height (bottom zones) of each zone at first start, in px. */
export const DEFAULT_SIZES: Record<Zone, number> = {
  left: 300,
  right: 300,
  bottom: 240,
  footer: 220,
};

/** Limits of the share of a group when sharing the space of two neighbouring groups. */
export const GROUP_RATIO_LIMITS: [number, number] = [0.1, 0.9];

/**
 * Unpinned panel slid over the centre. `hover`: opened by the pointer, it hides when the pointer
 * leaves; `sticky`: opened by a click, the keyboard or a command, it stays until the focus or a
 * click goes elsewhere. `focus` changes when the panel must take the focus.
 */
export interface Flyout<P extends string = string> {
  panel: P;
  mode: 'hover' | 'sticky';
  focus: number;
}

export interface LayoutState<P extends string = string> {
  /** Width (left, right) or height (bottom zones) of each zone, in px. */
  sizes: Record<Zone, number>;
  /** Panels in the zones, displayed tabs, closed panels, collapsed zones. */
  docking: Docking<P>;
  /** Unpinned panel shown over the centre (state of the window, not saved). */
  flyout: Flyout<P> | null;

  /** Shows a panel (reopened, zone expanded, tab in front; unpinned: slid out). */
  show: (panel: P) => void;
  hide: (panel: P) => void;
  /**
   * Shortcut of a panel: shows it, or closes its group when it is on screen. Unpinned: slides it
   * out with the focus, or hides it again.
   */
  toggle: (panel: P) => void;
  /** Close button of a group: collapses the zone when it is alone in it, otherwise closes it. */
  closeGroup: (zone: Zone, group: string) => void;
  /** Closes the panels of a group of tabs. */
  hideGroup: (group: string) => void;
  /** Docks a panel: in a zone, in a group, or in a new group next to one. */
  move: (panel: P, target: DockTarget) => void;
  /** Shares of groups (handle between two groups), by group id. */
  resizeGroups: (weights: Record<string, number>) => void;
  collapse: (zone: Zone) => void;
  /**
   * Size of a zone: at least its minimum, at most `max` (what the centre can give up, measured
   * by the handle; no fixed ceiling for large screens).
   */
  resize: (zone: Zone, size: number, max?: number) => void;
  /** Pin button of a group: unpinned (auto-hide on the window edge) or pinned back. */
  setAutoHide: (group: string, autoHide: boolean) => void;
  /** Slides an unpinned panel out (`focus`: the panel takes the focus). */
  openFlyout: (panel: P, mode: Flyout['mode'], focus?: boolean) => void;
  closeFlyout: () => void;
  /** Default layout: panels at their place, default sizes. */
  resetLayout: () => void;
}

/** Version of the saved layout (`persist`). */
export const LAYOUT_VERSION = 2;

/**
 * Saved layout of an older version brought to the current one. Version 1 (before auto-hide):
 * every group pinned, a stray `autoHide` field dropped.
 */
export function migrateLayout(persisted: unknown, version: number): unknown {
  const saved = (persisted ?? {}) as { docking?: { zones?: Record<string, unknown> } };
  if (version < 2 && saved.docking?.zones && typeof saved.docking.zones === 'object') {
    const zones: Record<string, unknown> = {};
    for (const [zone, groups] of Object.entries(saved.docking.zones))
      zones[zone] = Array.isArray(groups)
        ? groups.map((g: unknown) => {
            if (!g || typeof g !== 'object') return g;
            const pinned = { ...(g as Record<string, unknown>) };
            delete pinned.autoHide;
            return pinned;
          })
        : groups;
    return { ...saved, docking: { ...saved.docking, zones } };
  }
  return persisted;
}

/** Saved fields of the layout. */
type Saved<P extends string> = Pick<LayoutState<P>, 'sizes' | 'docking'>;

/** Saved layout completed: panels added since, missing or invalid sizes. */
export function mergeLayout<P extends string, T extends Saved<P>>(
  persisted: unknown,
  current: T,
  defaults: Docking<P>,
  ids: readonly P[],
): T {
  const saved = (persisted ?? {}) as Partial<Record<keyof Saved<P>, unknown>>;
  const sizes = { ...DEFAULT_SIZES };
  const savedSizes = (saved.sizes ?? {}) as Partial<Record<Zone, unknown>>;
  for (const zone of Object.keys(sizes) as Zone[]) {
    const size = savedSizes[zone];
    if (typeof size === 'number' && Number.isFinite(size))
      sizes[zone] = Math.max(MIN_SIZES[zone], Math.round(size));
  }
  return { ...current, sizes, docking: normalizeDocking(saved.docking, defaults, ids) };
}

/**
 * Layout store of an app (persisted in `localStorage` under `name`). React/zustand tip:
 * `partialize` chooses what is saved (data, not the functions); `merge` completes what is read
 * back, so a layout saved by an older version never breaks the dock.
 */
export function createLayoutStore<P extends string>(options: {
  name: string;
  ids: readonly P[];
  defaults: Docking<P>;
}) {
  const { name, ids, defaults } = options;
  return create<LayoutState<P>>()(
    persist(
      (set, get) => {
        // A flyout whose panel is no longer unpinned (pinned, moved, closed) goes away.
        const dock = (f: (d: Docking<P>) => Docking<P>) =>
          set((s) => {
            const docking = f(s.docking);
            const flyout = s.flyout && autoHidden(docking, s.flyout.panel) ? s.flyout : null;
            return { docking, flyout };
          });
        let focusRequests = 0;
        const slide = (panel: P, mode: Flyout['mode'], focus: boolean) =>
          set((s) => ({
            flyout: {
              panel,
              // A panel opened by a click stays when the pointer comes over it again.
              mode: s.flyout?.panel === panel && s.flyout.mode === 'sticky' ? 'sticky' : mode,
              // Another panel without a focus request: no focus taken.
              focus: focus ? ++focusRequests : s.flyout?.panel === panel ? s.flyout.focus : 0,
            },
          }));
        return {
          sizes: DEFAULT_SIZES,
          docking: defaults,
          flyout: null,
          show(panel) {
            dock((d) => showPanel(d, panel));
            if (autoHidden(get().docking, panel)) slide(panel, 'sticky', false);
          },
          hide: (panel) => dock((d) => hidePanel(d, panel)),
          toggle(panel) {
            if (!autoHidden(get().docking, panel)) {
              dock((d) => togglePanel(d, panel));
              if (autoHidden(get().docking, panel)) slide(panel, 'sticky', true);
            } else if (get().flyout?.panel === panel) set({ flyout: null });
            else {
              dock((d) => showPanel(d, panel));
              slide(panel, 'sticky', true);
            }
          },
          closeGroup: (zone, group) => dock((d) => closeGroup(d, zone, group)),
          hideGroup: (group) => dock((d) => hideGroup(d, group)),
          move: (panel, target) => dock((d) => movePanel(d, panel, target)),
          resizeGroups: (weights) => dock((d) => resizeGroups(d, weights)),
          collapse: (zone) => dock((d) => setCollapsed(d, zone, true)),
          resize(zone, size, max = Infinity) {
            const min = MIN_SIZES[zone];
            const clamped = Math.round(Math.max(min, Math.min(Math.max(min, max), size)));
            // Same size: the store is not rewritten (no re-render while dragging at the limit).
            set((s) =>
              s.sizes[zone] === clamped ? s : { sizes: { ...s.sizes, [zone]: clamped } },
            );
          },
          setAutoHide: (group, autoHide) => {
            dock((d) => setAutoHide(d, group, autoHide));
            // Unpinned while it was in front: no flyout over the editor at once.
            set((s) => (s.flyout && autoHide ? { flyout: null } : s));
          },
          openFlyout: (panel, mode, focus = false) => {
            if (autoHidden(get().docking, panel)) slide(panel, mode, focus);
          },
          closeFlyout: () => set((s) => (s.flyout ? { flyout: null } : s)),
          resetLayout: () => set({ sizes: DEFAULT_SIZES, docking: defaults, flyout: null }),
        };
      },
      {
        name,
        // Bump it and add a step to `migrateLayout` when a saved field changes meaning.
        version: LAYOUT_VERSION,
        migrate: (persisted, version) => migrateLayout(persisted, version) as Saved<P>,
        merge: (persisted, current) => mergeLayout(persisted, current, defaults, ids),
        partialize: (s) => ({ sizes: s.sizes, docking: s.docking }),
      },
    ),
  );
}

/** Layout of the Baku window. */
export const useLayout = createLayoutStore<PanelId>({
  name: 'baku.layout',
  ids: PANEL_IDS,
  defaults: DEFAULT_DOCKING,
});

// From Makeneko 08ae795 `src/lib/docking.ts` and Loginu d1cbe0a `src/lib/docking.ts`; differences:
// English comments; generic over the panel ids (`Docking<P>`: the app's ids and default layout
// live in `lib/panels.ts`) so the module can move to the shared Bestiaire kit as is;
// `balanced` and `groupShare` from Makeneko; `closeGroup`, `togglePanel` closing the group,
// `panelShown` checking `hidden` and `normalizeDocking` without duplicates in `hidden` from
// Loginu; panels unknown to a saved layout whose default group is not their zone's first open
// in that group (`normalizeDocking`, Baku's debug groups); no legacy formats (Makeneko's one list per zone, Loginu's `fromLegacyAreas`), since
// Baku never saved them.

/**
 * Docking of the tool panels, like the tool windows of Visual Studio. Four zones: left and
 * right (full height, above `footer`), `bottom` (below the centre, sharing its width) and
 * `footer` (the very bottom of the window, full width). A zone holds one or more **groups** of
 * tabs: side by side in the bottom zones, stacked on the sides. A panel moves from one group to
 * another (drag its tab, or its menu), opens a new group next to another one, closes, reopens at
 * its place; a zone collapses without losing its panels. Immutable operations, tested
 * (`docking.test.ts`). Pure: no React, no store, no app specifics.
 */

export const ZONES = ['left', 'right', 'bottom', 'footer'] as const;
export type Zone = (typeof ZONES)[number];

/** Zone whose groups are side by side (otherwise stacked); its size is a height. */
export const horizontal = (zone: Zone) => zone === 'bottom' || zone === 'footer';

/** Group of tabs. */
export interface DockGroup<P extends string = string> {
  id: string;
  /** Panels, in the order of the tabs (closed ones included: they reopen here). */
  panels: P[];
  /** Displayed tab. */
  active: P | null;
  /** Share of the zone (relative to the other groups, average 1). */
  weight: number;
}

export interface Docking<P extends string = string> {
  zones: Record<Zone, DockGroup<P>[]>;
  /** Closed panels (reopened by the panels menu or a shortcut, at their place). */
  hidden: P[];
  /** Collapsed zones: their panels stay in place, the zone is not shown. */
  collapsed: Zone[];
}

/** A new group (default layouts, new groups next to another one). */
export const dockGroup = <P extends string>(id: string, panels: P[], weight = 1): DockGroup<P> => ({
  id,
  panels,
  active: panels[0] ?? null,
  weight,
});

let counter = 0;
const newId = () => `g${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Zone and group of a panel. */
export function locate<P extends string>(
  docking: Docking<P>,
  panel: P,
): { zone: Zone; group: DockGroup<P> } {
  for (const zone of ZONES)
    for (const g of docking.zones[zone]) if (g.panels.includes(panel)) return { zone, group: g };
  return { zone: 'bottom', group: docking.zones.bottom[0] ?? dockGroup<P>('bottom', []) };
}

export const zoneOf = <P extends string>(docking: Docking<P>, panel: P) =>
  locate(docking, panel).zone;

/** Open panels of a group, in order. */
export const groupPanels = <P extends string>(docking: Docking<P>, g: DockGroup<P>) =>
  g.panels.filter((p) => !docking.hidden.includes(p));

/** Displayed tab of a group: the chosen one if it is open, otherwise the first open one. */
export function groupActive<P extends string>(docking: Docking<P>, g: DockGroup<P>): P | null {
  const open = groupPanels(docking, g);
  return g.active && open.includes(g.active) ? g.active : (open[0] ?? null);
}

/** Groups of a zone that have an open panel. */
export const visibleGroups = <P extends string>(docking: Docking<P>, zone: Zone) =>
  docking.zones[zone].filter((g) => groupPanels(docking, g).length > 0);

/** Open panels of a zone, all groups together. */
export const openPanels = <P extends string>(docking: Docking<P>, zone: Zone) =>
  docking.zones[zone].flatMap((g) => groupPanels(docking, g));

/** Displayed tab of the group of a panel. */
export const frontPanel = <P extends string>(docking: Docking<P>, panel: P) =>
  groupActive(docking, locate(docking, panel).group);

/** Visible zone: at least one open panel, and not collapsed. */
export const zoneVisible = <P extends string>(docking: Docking<P>, zone: Zone) =>
  !docking.collapsed.includes(zone) && openPanels(docking, zone).length > 0;

/** Panel on screen: open, displayed tab of its group, zone visible. */
export function panelShown<P extends string>(docking: Docking<P>, panel: P) {
  const { zone } = locate(docking, panel);
  return (
    !docking.hidden.includes(panel) &&
    zoneVisible(docking, zone) &&
    frontPanel(docking, panel) === panel
  );
}

/** Copy of the zones where `f` replaces a group (by its id). */
function mapGroup<P extends string>(
  docking: Docking<P>,
  id: string,
  f: (g: DockGroup<P>) => DockGroup<P>,
): Docking<P> {
  const zones = { ...docking.zones };
  for (const zone of ZONES) zones[zone] = zones[zone].map((g) => (g.id === id ? f(g) : g));
  return { ...docking, zones };
}

/** Shows a panel: reopened, its zone expanded, its tab in front. */
export function showPanel<P extends string>(docking: Docking<P>, panel: P): Docking<P> {
  const { zone, group: g } = locate(docking, panel);
  return mapGroup(
    {
      ...docking,
      hidden: docking.hidden.filter((p) => p !== panel),
      collapsed: docking.collapsed.filter((z) => z !== zone),
    },
    g.id,
    (x) => ({ ...x, active: panel }),
  );
}

/** Closes a panel (its tab leaves its group until it is shown again). */
export function hidePanel<P extends string>(docking: Docking<P>, panel: P): Docking<P> {
  return docking.hidden.includes(panel)
    ? docking
    : { ...docking, hidden: [...docking.hidden, panel] };
}

/** Closes the panels of a group (they will reopen in this group). */
export function hideGroup<P extends string>(docking: Docking<P>, id: string): Docking<P> {
  const g = ZONES.flatMap((z) => docking.zones[z]).find((x) => x.id === id);
  return g ? g.panels.reduce<Docking<P>>((d, p) => hidePanel(d, p), docking) : docking;
}

/** Collapses or expands a zone. */
export function setCollapsed<P extends string>(
  docking: Docking<P>,
  zone: Zone,
  collapsed: boolean,
): Docking<P> {
  const others = docking.collapsed.filter((z) => z !== zone);
  return { ...docking, collapsed: collapsed ? [...others, zone] : others };
}

/**
 * Close button of a group (and `togglePanel`): collapses the zone when the group is alone in it
 * (its panels stay in place), otherwise closes the group.
 */
export function closeGroup<P extends string>(
  docking: Docking<P>,
  zone: Zone,
  id: string,
): Docking<P> {
  return visibleGroups(docking, zone).length <= 1
    ? setCollapsed(docking, zone, true)
    : hideGroup(docking, id);
}

/**
 * Shortcut of a panel: shows it when it is not on screen, otherwise closes its group like its
 * close button.
 */
export function togglePanel<P extends string>(docking: Docking<P>, panel: P): Docking<P> {
  if (!panelShown(docking, panel)) return showPanel(docking, panel);
  const { zone, group: g } = locate(docking, panel);
  return closeGroup(docking, zone, g.id);
}

/**
 * Where to drop a panel: in a zone (its first group with an open panel, or a new group when it is
 * empty), in a group at position `index` of its tabs, or in a new group before or after a group
 * (left / right at the bottom, above / below on the sides).
 */
export type DockTarget =
  { zone: Zone } | { group: string; index?: number } | { group: string; split: 'before' | 'after' };

/** Moves a panel; it becomes the displayed tab of its group, the zone expands. */
export function movePanel<P extends string>(
  docking: Docking<P>,
  panel: P,
  target: DockTarget,
): Docking<P> {
  const from = locate(docking, panel).group;
  // New group next to its own group, of which it is the only panel: nothing to do.
  if ('split' in target && target.group === from.id && from.panels.length === 1)
    return showPanel(docking, panel);
  const before = 'index' in target && target.group === from.id ? from.panels.indexOf(panel) : -1;

  // Removed from its group; an emptied group disappears (unless it is the target).
  const zones = {} as Record<Zone, DockGroup<P>[]>;
  for (const zone of ZONES)
    zones[zone] = docking.zones[zone]
      .map((g) =>
        g.id === from.id
          ? {
              ...g,
              panels: g.panels.filter((p) => p !== panel),
              active: g.active === panel ? null : g.active,
            }
          : g,
      )
      .filter((g) => g.panels.length > 0 || g.id === ('group' in target ? target.group : ''));

  if ('zone' in target) {
    const list = zones[target.zone];
    const first = list.find((g) => g.panels.some((p) => !docking.hidden.includes(p))) ?? list[0];
    zones[target.zone] = first
      ? list.map((g) => (g === first ? { ...g, panels: [...g.panels, panel] } : g))
      : [dockGroup(newId(), [panel])];
  } else {
    for (const zone of ZONES) {
      const index = zones[zone].findIndex((g) => g.id === target.group);
      if (index < 0) continue;
      const g = zones[zone][index];
      const list = [...zones[zone]];
      if ('split' in target) {
        const half = g.weight / 2;
        list[index] = { ...g, weight: half };
        list.splice(
          target.split === 'before' ? index : index + 1,
          0,
          dockGroup(newId(), [panel], half),
        );
      } else {
        const panels = [...g.panels];
        // In the same group, the target index still counts the moved panel.
        let at = target.index ?? panels.length;
        if (before >= 0 && before < at) at -= 1;
        panels.splice(Math.max(0, Math.min(at, panels.length)), 0, panel);
        list[index] = { ...g, panels };
      }
      zones[zone] = list.filter((x) => x.panels.length > 0);
      break;
    }
  }
  for (const zone of ZONES) zones[zone] = balanced(zones[zone]);
  return showPanel({ ...docking, zones }, panel);
}

/**
 * Shares of the groups brought back to an average of 1: a removed group gives its place back to
 * the others (in proportion to their share) and shares do not melt away as groups open next to
 * each other.
 */
export function balanced<P extends string>(groups: DockGroup<P>[]): DockGroup<P>[] {
  const total = groups.reduce((sum, g) => sum + g.weight, 0);
  if (!groups.length || total <= 0) return groups;
  const scale = groups.length / total;
  return Math.abs(scale - 1) < 1e-9
    ? groups
    : groups.map((g) => ({ ...g, weight: g.weight * scale }));
}

/**
 * Share of a group in its zone, for `flex-grow`. CSS tip: `flex-grow` values summing to less than
 * 1 only distribute part of the free space (the rest would stay empty); the normalised shares of
 * the displayed groups fill the whole zone.
 */
export function groupShare<P extends string>(groups: DockGroup<P>[], g: DockGroup<P>): number {
  const total = groups.reduce((sum, x) => sum + x.weight, 0);
  return total > 0 ? g.weight / total : 1 / Math.max(1, groups.length);
}

/** Shares of groups (handle between two groups), by group id. */
export function resizeGroups<P extends string>(
  docking: Docking<P>,
  sizes: Record<string, number>,
): Docking<P> {
  const zones = { ...docking.zones };
  for (const zone of ZONES)
    zones[zone] = zones[zone].map((g) =>
      g.id in sizes ? { ...g, weight: Math.max(0.05, sizes[g.id]) } : g,
    );
  return { ...docking, zones };
}

/**
 * Saved layout read back (`defaults`: layout of the app, `ids`: its panels): unknown panels and
 * zones dropped, each panel once, panels added since at their default place (closed when they
 * are closed by default), shares balanced.
 */
export function normalizeDocking<P extends string>(
  saved: unknown,
  defaults: Docking<P>,
  ids: readonly P[],
): Docking<P> {
  const raw = (saved ?? {}) as {
    zones?: Record<string, unknown>;
    hidden?: unknown;
    collapsed?: unknown;
  };
  if (!raw.zones || typeof raw.zones !== 'object') return defaults;
  const isPanel = (p: unknown): p is P => typeof p === 'string' && ids.includes(p as P);
  const zones: Record<Zone, DockGroup<P>[]> = { left: [], right: [], bottom: [], footer: [] };
  const seen = new Set<P>();
  const take = (list: unknown) =>
    (Array.isArray(list) ? list : []).filter((p): p is P => {
      if (!isPanel(p) || seen.has(p)) return false;
      seen.add(p);
      return true;
    });
  for (const zone of ZONES) {
    const value = raw.zones[zone];
    if (!Array.isArray(value)) continue;
    for (const item of value as Partial<DockGroup>[]) {
      const panels = take(item?.panels);
      if (!panels.length) continue;
      zones[zone].push({
        id: typeof item.id === 'string' && item.id ? item.id : newId(),
        panels,
        active: isPanel(item.active) && panels.includes(item.active) ? item.active : panels[0],
        weight: typeof item.weight === 'number' && item.weight > 0 ? item.weight : 1,
      });
    }
  }
  const valid = <T extends string>(list: unknown, allowed: readonly T[]) =>
    Array.isArray(list) ? [...new Set(list.filter((x): x is T => allowed.includes(x as T)))] : [];
  const hidden = valid(raw.hidden, ids);
  // Panels unknown to the saved layout: at their default place, closed when they are by default.
  for (const panel of ids) {
    if (seen.has(panel)) continue;
    const home = locate(defaults, panel);
    // The zone's first group by default joins the first saved one; another default group of
    // the zone (a group added by a newer version, the debug groups) is created apart.
    const first = defaults.zones[home.zone][0]?.id === home.group.id;
    const existing =
      zones[home.zone].find((g) => g.id === home.group.id) ??
      (first ? zones[home.zone][0] : undefined);
    if (existing) existing.panels.push(panel);
    else zones[home.zone].push(dockGroup(home.group.id, [panel]));
    if (defaults.hidden.includes(panel) && !hidden.includes(panel)) hidden.push(panel);
  }
  for (const zone of ZONES) zones[zone] = balanced(zones[zone]);
  return { zones, hidden, collapsed: valid(raw.collapsed, ZONES) };
}

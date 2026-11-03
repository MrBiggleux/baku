// From Makeneko 08ae795 and Loginu d1cbe0a `src/lib/docking.test.ts`; differences: English, a
// fixture of panels independent of the app (the model is generic), cases of both merged.
import { describe, expect, it } from 'vitest';
import {
  autoHidden,
  autoHideGroups,
  balanced,
  closeGroup,
  dockGroup,
  frontPanel,
  groupActive,
  groupShare,
  hideGroup,
  hidePanel,
  locate,
  movePanel,
  normalizeDocking,
  openPanels,
  panelDocked,
  panelShown,
  resizeGroups,
  setAutoHide,
  setCollapsed,
  showPanel,
  togglePanel,
  visibleGroups,
  zoneOf,
  zoneVisible,
  type Docking,
  type Zone,
} from './docking';

const IDS = ['files', 'outline', 'output', 'problems', 'terminal', 'watches', 'chat'] as const;
type Id = (typeof IDS)[number];

const DEFAULTS: Docking<Id> = {
  zones: {
    left: [dockGroup('left', ['files'])],
    right: [dockGroup('right', ['outline', 'chat'])],
    bottom: [dockGroup('bottom', ['output', 'problems', 'terminal', 'watches'])],
    footer: [],
  },
  hidden: ['chat'],
  collapsed: [],
};

const panelsOf = (d: Docking<Id>, zone: Zone) => d.zones[zone].map((g) => g.panels);

describe('docking', () => {
  it('reads the default layout', () => {
    expect(zoneOf(DEFAULTS, 'files')).toBe('left');
    expect(openPanels(DEFAULTS, 'right')).toEqual(['outline']);
    expect(panelShown(DEFAULTS, 'output')).toBe(true);
    // Open, but behind another tab.
    expect(panelShown(DEFAULTS, 'problems')).toBe(false);
    // Closed by default.
    expect(panelShown(DEFAULTS, 'chat')).toBe(false);
    expect(zoneVisible(DEFAULTS, 'footer')).toBe(false);
  });

  it('moves a panel to another zone, in front', () => {
    const d = movePanel(DEFAULTS, 'problems', { zone: 'right' });
    // The closed chat keeps its place in the right group.
    expect(panelsOf(d, 'right')).toEqual([['outline', 'chat', 'problems']]);
    expect(panelsOf(d, 'bottom')).toEqual([['output', 'terminal', 'watches']]);
    expect(frontPanel(d, 'problems')).toBe('problems');
    expect(zoneOf(d, 'problems')).toBe('right');
    // The group left keeps a displayed tab.
    expect(frontPanel(d, 'output')).toBe('output');
  });

  it('reorders the tabs of a group', () => {
    const d = movePanel(DEFAULTS, 'output', { group: 'bottom', index: 3 });
    expect(panelsOf(d, 'bottom')).toEqual([['problems', 'terminal', 'output', 'watches']]);
    const first = movePanel(DEFAULTS, 'watches', { group: 'bottom', index: 0 });
    expect(first.zones.bottom[0].panels[0]).toBe('watches');
  });

  it('empties a zone, which disappears, then creates it again', () => {
    let d = movePanel(DEFAULTS, 'files', { group: 'right', index: 0 });
    expect(zoneVisible(d, 'left')).toBe(false);
    expect(d.zones.left).toEqual([]);
    d = movePanel(d, 'output', { zone: 'left' });
    expect(zoneVisible(d, 'left')).toBe(true);
    expect(frontPanel(d, 'output')).toBe('output');
  });

  it('docks at the very bottom, a separate zone; a drop expands a collapsed zone', () => {
    let d = movePanel(DEFAULTS, 'output', { zone: 'footer' });
    expect(panelsOf(d, 'footer')).toEqual([['output']]);
    expect(panelsOf(d, 'bottom')).toEqual([['problems', 'terminal', 'watches']]);
    expect(zoneVisible(d, 'footer')).toBe(true);
    d = setCollapsed(d, 'footer', true);
    d = movePanel(d, 'files', { zone: 'footer' });
    expect(panelsOf(d, 'footer')).toEqual([['output', 'files']]);
    expect(panelShown(d, 'files')).toBe(true);
  });

  it('groups side by side at the bottom, stacked on a side', () => {
    let d = movePanel(DEFAULTS, 'problems', { group: 'bottom', split: 'after' });
    expect(panelsOf(d, 'bottom')).toEqual([['output', 'terminal', 'watches'], ['problems']]);
    expect(visibleGroups(d, 'bottom')).toHaveLength(2);
    // Equal shares (average of 1).
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([1, 1]);
    // Both tabs are on screen at the same time.
    expect(panelShown(d, 'output') && panelShown(d, 'problems')).toBe(true);

    d = movePanel(d, 'watches', { group: 'right', split: 'before' });
    expect(panelsOf(d, 'right')).toEqual([['watches'], ['outline', 'chat']]);
    // An emptied group disappears, its neighbour takes its place back.
    d = movePanel(d, 'problems', { group: locate(d, 'output').group.id, index: 0 });
    expect(panelsOf(d, 'bottom')).toEqual([['problems', 'output', 'terminal']]);
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([1]);
    // Only panel of its group, next to itself: nothing changes.
    const same = movePanel(d, 'watches', { group: locate(d, 'watches').group.id, split: 'after' });
    expect(panelsOf(same, 'right')).toEqual([['watches'], ['outline', 'chat']]);
  });

  it('normalises the shares: the whole zone is used', () => {
    let d = movePanel(DEFAULTS, 'problems', { group: 'bottom', split: 'after' });
    d = movePanel(d, 'terminal', { group: locate(d, 'problems').group.id, split: 'after' });
    // The group cut in two shares its part; the average stays 1.
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([1.5, 0.75, 0.75]);
    const shares = d.zones.bottom.map((g) => groupShare(d.zones.bottom, g));
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    // Too small saved shares: normalised.
    const small = d.zones.bottom.slice(0, 2).map((g) => ({ ...g, weight: 0.25 }));
    expect(small.map((g) => groupShare(small, g))).toEqual([0.5, 0.5]);
    expect(balanced(small).map((g) => g.weight)).toEqual([1, 1]);
    // Nothing to share: equal parts.
    const empty = small.map((g) => ({ ...g, weight: 0 }));
    expect(groupShare(empty, empty[0])).toBe(0.5);
  });

  it('resizes and closes a group', () => {
    let d = movePanel(DEFAULTS, 'problems', { group: 'bottom', split: 'after' });
    const [a, b] = d.zones.bottom;
    d = resizeGroups(d, { [a.id]: 0.7, [b.id]: 0.3 });
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([0.7, 0.3]);
    // Never zero.
    expect(resizeGroups(d, { [a.id]: 0 }).zones.bottom[0].weight).toBe(0.05);
    d = hideGroup(d, b.id);
    expect(visibleGroups(d, 'bottom')).toHaveLength(1);
    d = showPanel(d, 'problems');
    expect(panelsOf(d, 'bottom')[1]).toEqual(['problems']);
  });

  it('closes the group, or collapses the zone when it is alone', () => {
    let d = movePanel(DEFAULTS, 'problems', { group: 'bottom', split: 'after' });
    d = closeGroup(d, 'bottom', locate(d, 'problems').group.id);
    expect(zoneVisible(d, 'bottom')).toBe(true);
    expect(panelShown(d, 'problems')).toBe(false);
    d = closeGroup(d, 'bottom', locate(d, 'output').group.id);
    expect(zoneVisible(d, 'bottom')).toBe(false);
    // Collapsed zone: its panels stay open, it reopens as it was.
    expect(openPanels(d, 'bottom')).toEqual(['output', 'terminal', 'watches']);
  });

  it('closes, reopens and toggles a panel', () => {
    let d = hidePanel(DEFAULTS, 'output');
    expect(hidePanel(d, 'output')).toBe(d);
    expect(openPanels(d, 'bottom')).toEqual(['problems', 'terminal', 'watches']);
    expect(frontPanel(d, 'problems')).toBe('problems');
    expect(groupActive(d, d.zones.bottom[0])).toBe('problems');
    d = showPanel(d, 'output');
    expect(panelShown(d, 'output')).toBe(true);
    // Shortcut on a panel on screen: its zone collapses, without losing its tabs.
    d = togglePanel(d, 'output');
    expect(zoneVisible(d, 'bottom')).toBe(false);
    expect(openPanels(d, 'bottom')).toHaveLength(4);
    d = togglePanel(d, 'problems');
    expect(panelShown(d, 'problems')).toBe(true);
    // Open but behind another tab: comes to the front.
    expect(panelShown(togglePanel(d, 'output'), 'output')).toBe(true);
  });

  it('reads back an incomplete or damaged layout', () => {
    const d = normalizeDocking(
      {
        zones: {
          left: [{ id: 'l', panels: ['output', 'nope', 'output'], active: 'nope', weight: 2 }],
          right: [],
          bottom: 'broken',
        },
        hidden: ['files', 'x', 'files'],
        collapsed: ['left', 'nowhere'],
      },
      DEFAULTS,
      IDS,
    );
    // Panels missing from the saved layout: at their default place.
    expect(d.zones.left).toEqual([
      { id: 'l', panels: ['output', 'files'], active: 'output', weight: 1 },
    ]);
    expect(panelsOf(d, 'right')).toEqual([['outline', 'chat']]);
    expect(panelsOf(d, 'bottom')).toEqual([['problems', 'terminal', 'watches']]);
    // Closed by default (chat) stays closed; no duplicates.
    expect(d.hidden).toEqual(['files', 'chat']);
    expect(d.collapsed).toEqual(['left']);
    expect(normalizeDocking(undefined, DEFAULTS, IDS)).toBe(DEFAULTS);
    expect(normalizeDocking({ zones: 3 }, DEFAULTS, IDS)).toBe(DEFAULTS);
    // A panel of a second default group of its zone: in that group, not in the first one.
    const twoGroups: Docking<Id> = {
      ...DEFAULTS,
      zones: {
        ...DEFAULTS.zones,
        bottom: [
          dockGroup('bottom', ['output', 'problems']),
          dockGroup('more', ['terminal', 'watches']),
        ],
      },
    };
    const saved = { zones: { bottom: [{ id: 'bottom', panels: ['output', 'problems'] }] } };
    expect(panelsOf(normalizeDocking(saved, twoGroups, IDS), 'bottom')).toEqual([
      ['output', 'problems'],
      ['terminal', 'watches'],
    ]);
    // Layout with groups: read back as it is.
    const split = movePanel(DEFAULTS, 'problems', { group: 'bottom', split: 'after' });
    expect(normalizeDocking(JSON.parse(JSON.stringify(split)), DEFAULTS, IDS)).toEqual(split);
  });

  it('unpins a group to the edge of its zone, then pins it back', () => {
    // Unpinned: the group leaves the zone's layout, the zone hides when it was alone.
    let d = setAutoHide(DEFAULTS, 'left', true);
    expect(d.zones.left[0].autoHide).toBe(true);
    expect(autoHideGroups(d, 'left').map((g) => g.id)).toEqual(['left']);
    expect(visibleGroups(d, 'left')).toEqual([]);
    expect(zoneVisible(d, 'left')).toBe(false);
    expect(autoHidden(d, 'files')).toBe(true);
    // Within reach on the edge, but not on screen: the window slides it out.
    expect(panelShown(d, 'files')).toBe(false);
    expect(panelDocked(d, 'files')).toBe(true);
    expect(setAutoHide(d, 'left', true)).toEqual(d);
    // Shown, it stays unpinned and the collapsed zone stays collapsed.
    d = setCollapsed(d, 'left', true);
    d = showPanel(d, 'files');
    expect(d.collapsed).toEqual(['left']);
    expect(autoHidden(d, 'files')).toBe(true);
    // Its close button closes it (no collapse), it leaves the edge.
    const closed = closeGroup(d, 'left', 'left');
    expect(closed.hidden).toContain('files');
    expect(autoHideGroups(closed, 'left')).toEqual([]);
    expect(autoHidden(closed, 'files')).toBe(false);
    // Pinned back: in its zone again, the zone expanded; the field leaves the layout.
    d = setAutoHide(d, 'left', false);
    expect(d.zones.left[0]).toEqual(dockGroup('left', ['files']));
    expect(zoneVisible(d, 'left')).toBe(true);
    expect(panelShown(d, 'files')).toBe(true);
    // Unknown group: nothing changes.
    expect(setAutoHide(DEFAULTS, 'nope', true)).toBe(DEFAULTS);
  });

  it('keeps the pinned groups of a zone around an unpinned one', () => {
    const split = movePanel(DEFAULTS, 'terminal', { group: 'bottom', split: 'after' });
    const terminalGroup = locate(split, 'terminal').group.id;
    const d = setAutoHide(split, terminalGroup, true);
    expect(visibleGroups(d, 'bottom').map((g) => g.id)).toEqual(['bottom']);
    // The pinned group alone in the zone: its close button collapses the zone.
    expect(closeGroup(d, 'bottom', 'bottom').collapsed).toEqual(['bottom']);
    // Docked in the zone: a pinned group, never the edge strip.
    const moved = movePanel(d, 'files', { zone: 'bottom' });
    expect(locate(moved, 'files').group.id).toBe('bottom');
    const onlyUnpinned = movePanel(setAutoHide(d, 'bottom', true), 'files', { zone: 'bottom' });
    const target = locate(onlyUnpinned, 'files').group;
    expect(target.autoHide).toBeUndefined();
    expect(autoHideGroups(onlyUnpinned, 'bottom')).toHaveLength(2);
    // Moved out of its unpinned group: pinned in its new place.
    const out = movePanel(d, 'terminal', { zone: 'right' });
    expect(autoHidden(out, 'terminal')).toBe(false);
    expect(panelShown(out, 'terminal')).toBe(true);
  });

  it('reads back the unpinned groups of a saved layout', () => {
    const d = setAutoHide(DEFAULTS, 'bottom', true);
    const read = normalizeDocking(JSON.parse(JSON.stringify(d)), DEFAULTS, IDS);
    expect(read).toEqual(d);
    expect(read.zones.bottom[0].autoHide).toBe(true);
    // Anything but `true` is pinned.
    const odd = { zones: { left: [{ id: 'l', panels: ['files'], autoHide: 'yes' }] } };
    expect('autoHide' in normalizeDocking(odd, DEFAULTS, IDS).zones.left[0]).toBe(false);
  });
});

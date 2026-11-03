// From Loginu d1cbe0a `src/store/layout.test.ts`; differences: English, Baku panels, the saved
// layout merge instead of the legacy migrations.
import { beforeEach, describe, expect, it } from 'vitest';
import { locate, panelShown, zoneOf, zoneVisible, ZONES } from '../lib/docking';
import { DEFAULT_DOCKING, PANEL_IDS, isPanelId } from '../lib/panels';
import {
  DEFAULT_SIZES,
  LAYOUT_VERSION,
  MIN_SIZES,
  mergeLayout,
  migrateLayout,
  useLayout,
} from './layout';

const state = () => useLayout.getState();

describe('Baku panels', () => {
  it('places every panel once in the default layout', () => {
    const placed = ZONES.flatMap((z) => DEFAULT_DOCKING.zones[z].flatMap((g) => g.panels));
    expect([...placed].sort()).toEqual([...PANEL_IDS].sort());
    expect(zoneOf(DEFAULT_DOCKING, 'explorer')).toBe('left');
    expect(locate(DEFAULT_DOCKING, 'search').group.id).toBe('left');
    expect(zoneOf(DEFAULT_DOCKING, 'terminal')).toBe('bottom');
    // Outline closed: the right zone is hidden.
    expect(zoneVisible(DEFAULT_DOCKING, 'right')).toBe(false);
    expect(isPanelId('errors')).toBe(true);
    expect(isPanelId('nope')).toBe(false);
  });
});

describe('layout store', () => {
  beforeEach(() => state().resetLayout());

  it('bounds the size of the zones', () => {
    state().resize('left', 10);
    expect(state().sizes.left).toBe(MIN_SIZES.left);
    // No fixed ceiling: only what the centre can give up.
    state().resize('bottom', 5000);
    expect(state().sizes.bottom).toBe(5000);
    state().resize('right', 1800, 1500);
    expect(state().sizes.right).toBe(1500);
    state().resize('right', 1800, 50);
    expect(state().sizes.right).toBe(MIN_SIZES.right);
    // Same size: the store is not rewritten.
    const before = state().sizes;
    state().resize('right', MIN_SIZES.right);
    expect(state().sizes).toBe(before);
  });

  it('shows, then closes a panel through its shortcut', () => {
    state().toggle('outline');
    expect(panelShown(state().docking, 'outline')).toBe(true);
    state().toggle('outline');
    expect(panelShown(state().docking, 'outline')).toBe(false);
  });

  it('moves a panel and resets the layout', () => {
    state().move('terminal', { zone: 'footer' });
    expect(zoneOf(state().docking, 'terminal')).toBe('footer');
    state().closeGroup('bottom', 'bottom');
    expect(zoneVisible(state().docking, 'bottom')).toBe(false);
    state().resetLayout();
    expect(state().docking).toBe(DEFAULT_DOCKING);
    expect(state().sizes).toEqual(DEFAULT_SIZES);
  });

  it('completes a saved layout', () => {
    const merged = mergeLayout(
      {
        sizes: { left: 320, right: 'wide', bottom: 12 },
        docking: { zones: { left: [{ id: 'l', panels: ['terminal'] }] }, hidden: [] },
      },
      state(),
      DEFAULT_DOCKING,
      PANEL_IDS,
    );
    expect(merged.sizes).toEqual({ ...DEFAULT_SIZES, left: 320, bottom: MIN_SIZES.bottom });
    expect(zoneOf(merged.docking, 'terminal')).toBe('left');
    // Panels unknown to the saved layout: at their default place, outline closed.
    expect(zoneOf(merged.docking, 'explorer')).toBe('left');
    expect(zoneOf(merged.docking, 'output')).toBe('bottom');
    expect(merged.docking.hidden).toEqual(DEFAULT_DOCKING.hidden);
    // Nothing saved: the defaults.
    expect(mergeLayout(undefined, state(), DEFAULT_DOCKING, PANEL_IDS).docking).toBe(
      DEFAULT_DOCKING,
    );
  });

  it('slides an unpinned panel out and hides it again', () => {
    state().setAutoHide('bottom', true);
    expect(zoneVisible(state().docking, 'bottom')).toBe(false);
    // A shortcut or a command: slid out with the focus, then hidden again.
    state().toggle('output');
    expect(state().flyout).toMatchObject({ panel: 'output', mode: 'sticky' });
    expect(state().flyout!.focus).toBeGreaterThan(0);
    state().toggle('output');
    expect(state().flyout).toBeNull();
    // Shown by the app (a build): slid out without taking the focus.
    state().show('errors');
    expect(state().flyout).toMatchObject({ panel: 'errors', mode: 'sticky', focus: 0 });
    // The pointer over a panel opened by a click does not make it a hover one.
    state().openFlyout('errors', 'hover');
    expect(state().flyout?.mode).toBe('sticky');
    state().closeFlyout();
    state().openFlyout('errors', 'hover');
    expect(state().flyout?.mode).toBe('hover');
    // A pinned panel has no flyout.
    state().openFlyout('explorer', 'hover');
    expect(state().flyout?.panel).toBe('errors');
    // Pinned back: the flyout goes, the panel is in its zone again.
    state().setAutoHide('bottom', false);
    expect(state().flyout).toBeNull();
    expect(panelShown(state().docking, 'errors')).toBe(true);
    // Closed while slid out: the flyout goes with it.
    state().setAutoHide('bottom', true);
    state().show('terminal');
    state().hide('terminal');
    expect(state().flyout).toBeNull();
    state().resetLayout();
    expect(state().flyout).toBeNull();
  });

  it('migrates a layout saved before auto-hide', () => {
    expect(LAYOUT_VERSION).toBe(2);
    const v1 = {
      sizes: { left: 300 },
      docking: { zones: { left: [{ id: 'l', panels: ['explorer'], autoHide: 1 }], bottom: 3 } },
    };
    const migrated = migrateLayout(v1, 1) as typeof v1;
    expect(migrated.docking.zones.left).toEqual([{ id: 'l', panels: ['explorer'] }]);
    expect(migrated.docking.zones.bottom).toBe(3);
    expect(migrated.sizes).toEqual(v1.sizes);
    // Current version, or nothing saved: as it is.
    expect(migrateLayout(v1, 2)).toBe(v1);
    expect(migrateLayout(undefined, 1)).toBeUndefined();
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { useWorkspace, workspaceName } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const LOGGING = '/demo/fabrikam-logging/Fabrikam.Logging.slnx';
const paths = () => useWorkspace.getState().tabs.map((t) => t.path);
const active = () => {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeId)!;
};

describe('workspaces in main tabs', () => {
  beforeEach(() => {
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
  });

  it('opens in the start page tab, then in new tabs, and focuses an open workspace', async () => {
    const { open } = useWorkspace.getState();
    await open(SHOP);
    expect(paths()).toEqual([SHOP]);
    expect(active().workspace?.name).toBe('Contoso.Shop');
    await open(LOGGING);
    expect(paths()).toEqual([SHOP, LOGGING]);
    await open(SHOP);
    expect(paths()).toEqual([SHOP, LOGGING]);
    expect(active().path).toBe(SHOP);
  });

  it('keeps one start page tab, cycles, moves and closes tabs', async () => {
    const s = useWorkspace.getState();
    await s.open(SHOP);
    s.newTab();
    s.newTab();
    expect(paths()).toEqual([SHOP, null]);
    s.cycle(1);
    expect(active().path).toBe(SHOP);
    s.move(active().id, 1);
    expect(paths()).toEqual([null, SHOP]);
    s.close(active().id);
    expect(paths()).toEqual([null]);
    s.close(active().id);
    expect(paths()).toEqual([null]);
  });

  it('keeps the tab of a failed opening with its error', async () => {
    await useWorkspace.getState().open('/nowhere');
    expect(active().error).toMatchObject({ code: 'not-found' });
    expect(active().workspace).toBeNull();
  });
});

describe('main tabs switched off', () => {
  beforeEach(() => {
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
  });

  it('replaces the workspace of the current tab and closes the others', async () => {
    const { useSettings } = await import('./settings');
    const s = useWorkspace.getState();
    await s.open(SHOP);
    s.newTab();
    await s.open(LOGGING);
    expect(paths()).toEqual([SHOP, LOGGING]);
    useSettings.getState().set({ workspaceTabs: false });
    expect(paths()).toEqual([LOGGING]);
    await useWorkspace.getState().open(SHOP);
    expect(paths()).toEqual([SHOP]);
    useWorkspace.getState().newTab();
    expect(paths()).toEqual([SHOP]);
    useSettings.getState().set({ workspaceTabs: true });
  });

  it('names a workspace in Baku, gives its name back and follows a renamed solution', async () => {
    const s = useWorkspace.getState();
    await s.open(SHOP);
    s.setAlias(SHOP, '  Boutique ');
    expect(workspaceName(SHOP, 'Contoso.Shop')).toBe('Boutique');
    s.setAlias(SHOP, '');
    expect(workspaceName(SHOP, 'Contoso.Shop')).toBe('Contoso.Shop');
    s.setAlias(SHOP, 'Boutique');
    const renamed = '/demo/contoso-shop/Contoso.Store.sln';
    s.followRename(SHOP, renamed);
    const state = useWorkspace.getState();
    expect(state.aliases).toEqual({ [renamed]: 'Boutique' });
    expect(state.recent.some((r) => r.path === SHOP)).toBe(false);
    s.setAlias(renamed, null);
  });
});

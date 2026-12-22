import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backend } from '../lib/backend';
import { nearestTrust, setDemoTrust } from '../lib/backend/demoTrust';
import type { TrustStatus } from '../lib/types';
import { rootsToTrust, trustableParent, trustOf, useTrust } from './trust';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';

describe('trust of a workspace', () => {
  beforeEach(() => {
    setDemoTrust({});
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    useTrust.setState({ roots: {}, later: [], reviewing: null });
  });

  const open = async () => {
    await useWorkspace.getState().open(SHOP);
    await vi.waitFor(() => expect(useTrust.getState().roots[ROOT]).toBeDefined());
    const { tabs, activeId } = useWorkspace.getState();
    return tabs.find((t) => t.id === activeId)!;
  };

  it('asks about a folder never decided, and starts what was refused once trusted', async () => {
    setDemoTrust({ [ROOT]: 'unknown' });
    const tab = await open();
    expect(trustOf(useTrust.getState().roots, tab.workspace)).toBe('unknown');
    const stop = vi.spyOn(backend, 'dotnetStop');
    await useTrust.getState().decide(tab.id, 'trusted');
    expect(trustOf(useTrust.getState().roots, tab.workspace)).toBe('trusted');
    expect(stop).toHaveBeenCalledWith(tab.id);
    stop.mockRestore();
  });

  it('stays restricted when the question is closed, and when it is answered so', async () => {
    setDemoTrust({ [ROOT]: 'unknown' });
    const tab = await open();
    useTrust.getState().dismiss(tab.id);
    expect(useTrust.getState().later).toEqual([tab.id]);
    expect(trustOf(useTrust.getState().roots, tab.workspace)).toBe('unknown');
    await useTrust.getState().decide(tab.id, 'restricted');
    expect(trustOf(useTrust.getState().roots, tab.workspace)).toBe('restricted');
  });

  it('is unknown when the engine does not answer', async () => {
    const failing = vi.spyOn(backend, 'trustStatus').mockRejectedValue({ code: 'internal' });
    const tab = await open();
    expect(trustOf(useTrust.getState().roots, tab.workspace)).toBe('unknown');
    failing.mockRestore();
  });

  it('is the least trusted of the roots, attached folders included', async () => {
    const tab = await open();
    const workspace = {
      ...tab.workspace!,
      attached: [{ id: 'ui', name: 'UI', path: '/demo/ui' }],
    };
    expect(rootsToTrust(workspace).map((r) => r.root)).toEqual([ROOT, '/demo/ui']);
    expect(trustOf({ [ROOT]: 'trusted' }, workspace)).toBeNull();
    expect(trustOf({ [ROOT]: 'trusted', '/demo/ui': 'unknown' }, workspace)).toBe('unknown');
    expect(trustOf({ [ROOT]: 'trusted', '/demo/ui': 'trusted' }, workspace)).toBe('trusted');
  });

  it('offers the folder of the projects, never a home folder or a drive', () => {
    expect(trustableParent('/home/ada/source/shop')).toBe('/home/ada/source');
    expect(trustableParent('/home/ada/shop')).toBeNull();
    expect(trustableParent('/Users/ada')).toBeNull();
    expect(trustableParent('C:\\source\\Shop\\')).toBe('C:\\source');
    expect(trustableParent('C:\\Shop')).toBeNull();
    expect(trustableParent('C:\\Users\\ada\\Shop')).toBeNull();
    expect(trustableParent('/shop')).toBeNull();
  });

  it('follows the nearest decision', () => {
    const known: Record<string, TrustStatus> = { '/a': 'trusted', '/a/b': 'restricted' };
    expect(nearestTrust(known, '/a/c')).toBe('trusted');
    expect(nearestTrust(known, '/a/b/c')).toBe('restricted');
    expect(nearestTrust(known, '/z')).toBeUndefined();
  });
});

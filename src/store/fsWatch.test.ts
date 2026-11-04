import { beforeEach, describe, expect, it, vi } from 'vitest';
import { demoExternalWrite } from '../lib/backend/demo';
import { demoWatch, emitDemoFsEvent } from '../lib/backend/demoWatch';
import { useExplorer } from './explorer';
import { onFilesChanged, startFsWatch } from './fsWatch';
import { useSearch } from './search';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';

/** Lets the asynchronous demo engine answer. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('file watcher dispatch', () => {
  let tabId: string;

  beforeEach(async () => {
    startFsWatch();
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
  });

  it('watches the workspace tabs and stops when a tab closes', () => {
    expect(demoWatch.watchers(ROOT)).toEqual([tabId]);
    useWorkspace.getState().close(tabId);
    expect(demoWatch.watchers(ROOT)).toEqual([]);
  });

  it('reloads the changed listings in place and flags the search as outdated', async () => {
    const explorer = useExplorer.getState();
    explorer.load(tabId, ROOT, ['', 'src']);
    await settle();
    const before = useExplorer.getState().of(tabId).dirs;
    useSearch.setState((s) => ({
      tabs: { ...s.tabs, [tabId]: { ...s.of(tabId), query: 'Order', status: 'done' } },
    }));
    const reload = vi.spyOn(useExplorer.getState(), 'reloadChanged');
    const files: (string[] | null)[] = [];
    const stop = onFilesChanged((id, root, changed) => {
      if (id === tabId && root === ROOT) files.push(changed);
    });

    emitDemoFsEvent({ tabId, dirs: ['src'], files: ['src/New.cs'] });
    await settle();
    expect(reload).toHaveBeenCalledWith(tabId, ROOT, ['src']);
    expect(files).toEqual([['src/New.cs']]);
    expect(useSearch.getState().of(tabId).outdated).toBe(true);
    await settle();
    // Same entries on the simulated disk: the store keeps its listings.
    expect(useExplorer.getState().of(tabId).dirs).toBe(before);

    // A batch of a closed tab is ignored.
    emitDemoFsEvent({ tabId: 'tab-closed', dirs: null, files: null });
    await settle();
    expect(files).toHaveLength(1);
    stop();
    reload.mockRestore();
  });

  it('reports what another program writes, after the batching delay', async () => {
    vi.useFakeTimers();
    try {
      const files: (string[] | null)[] = [];
      const stop = onFilesChanged((id, _root, changed) => id === tabId && files.push(changed));
      demoExternalWrite(ROOT, 'README.md', '# Changed');
      await vi.advanceTimersByTimeAsync(299);
      expect(files).toEqual([]);
      await vi.advanceTimersByTimeAsync(10);
      expect(files).toEqual([['README.md']]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

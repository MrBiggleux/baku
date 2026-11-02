import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_DEBOUNCE_MS, useSearch } from './search';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';

describe('search store', () => {
  let tabId: string;

  beforeEach(async () => {
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const state = () => useSearch.getState().of(tabId);

  it('debounces typing and keeps only the results of the last query', async () => {
    const s = useSearch.getState();
    s.setQuery(tabId, 'Ord');
    s.setQuery(tabId, 'Order');
    expect(state().status).toBe('idle');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(state().status).toBe('running');
    // A new query replaces the running search: its results never mix with the new ones.
    s.setQuery(tabId, 'OrdersService');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 1000);
    expect(state().status).toBe('done');
    expect(state().files.length).toBeGreaterThan(0);
    for (const file of state().files)
      for (const match of file.matches) expect(match.text).toContain('OrdersService');
    expect(state().matchCount).toBe(state().stats?.matches);
    // Sorted by path.
    const paths = state().files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort());
  });

  it('collapses files, reports invalid patterns and clears', async () => {
    const s = useSearch.getState();
    s.setQuery(tabId, 'Order');
    s.run(tabId);
    await vi.advanceTimersByTimeAsync(1000);
    s.select(tabId, `m:${state().files[0].path}:0`);
    s.collapseAll(tabId);
    expect(state().collapsed.size).toBe(state().files.length);
    expect(state().selected).toBe(`f:${state().files[0].path}`);
    s.collapseAll(tabId, true);
    expect(state().collapsed.size).toBe(0);

    s.setFilters(tabId, { regex: true });
    s.setQuery(tabId, '(');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 100);
    expect(state().status).toBe('error');
    expect(state().error).toMatchObject({ code: 'invalid-pattern' });

    s.clear(tabId);
    expect(state()).toMatchObject({ query: '', status: 'idle', files: [] });
    expect(state().filters.regex).toBe(true);
  });

  it('forgets the search of a closed tab', async () => {
    useSearch.getState().setQuery(tabId, 'Order');
    expect(useSearch.getState().tabs[tabId]).toBeDefined();
    useWorkspace.getState().close(tabId);
    expect(useSearch.getState().tabs[tabId]).toBeUndefined();
  });
});

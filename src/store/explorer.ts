// State of the explorer, per main tab (ADR 0009: feature stores are keyed by tab id).
import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { DirListings, ExplorerView } from '../lib/explorerTree';
import { listingsToReload, sameListing } from '../lib/fsChanges';
import { useWorkspace } from './workspace';

export interface ExplorerTabState {
  view: ExplorerView;
  /** Keys of the expanded rows (`sln:`, `sf:…`, `p:…`, `d:…`). */
  expanded: ReadonlySet<string>;
  selected: string | null;
  /** Listings loaded, by relative directory ('' = root). */
  dirs: DirListings;
  showIgnored: boolean;
}

const initial = (): ExplorerTabState => ({
  view: 'solution',
  // The solution is expanded at first, as in Rider and Visual Studio.
  expanded: new Set(['sln:']),
  selected: null,
  dirs: {},
  showIgnored: false,
});

interface ExplorerState {
  tabs: Record<string, ExplorerTabState>;
  /** State of a tab (initial state if the tab never showed its explorer). */
  of(tabId: string): ExplorerTabState;
  setView(tabId: string, view: ExplorerView): void;
  toggle(tabId: string, key: string, open?: boolean): void;
  select(tabId: string, key: string | null): void;
  setShowIgnored(tabId: string, show: boolean): void;
  /** Loads the listings not loaded yet (one request per directory, never twice). */
  load(tabId: string, root: string, dirs: string[]): void;
  /** Reloads every listing of the tab (refresh button). */
  refresh(tabId: string): void;
  /**
   * Changes on disk (file watcher): reads again the loaded listings of the changed directories
   * (`null`: all of them), in place, without showing them as loading.
   */
  reloadChanged(tabId: string, root: string, dirs: readonly string[] | null): void;
}

export const useExplorer = create<ExplorerState>()((set, get) => {
  const update = (tabId: string, patch: (s: ExplorerTabState) => Partial<ExplorerTabState>) =>
    set((state) => {
      const current = state.tabs[tabId] ?? initial();
      return { tabs: { ...state.tabs, [tabId]: { ...current, ...patch(current) } } };
    });

  return {
    tabs: {},
    of: (tabId) => get().tabs[tabId] ?? initial(),
    setView: (tabId, view) => update(tabId, () => ({ view })),
    toggle: (tabId, key, open) =>
      update(tabId, (s) => {
        const expanded = new Set(s.expanded);
        if (open ?? !expanded.has(key)) expanded.add(key);
        else expanded.delete(key);
        return { expanded };
      }),
    select: (tabId, key) => update(tabId, () => ({ selected: key })),
    setShowIgnored: (tabId, show) => update(tabId, () => ({ showIgnored: show, dirs: {} })),
    load(tabId, root, wanted) {
      const state = get().of(tabId);
      const missing = wanted.filter((dir) => state.dirs[dir] === undefined);
      if (!missing.length) return;
      update(tabId, (s) => ({
        dirs: { ...s.dirs, ...Object.fromEntries(missing.map((d) => [d, 'loading' as const])) },
      }));
      for (const dir of missing)
        void backend.listFiles(root, dir, [], state.showIgnored).then(
          (entries) => update(tabId, (s) => ({ dirs: { ...s.dirs, [dir]: entries } })),
          // Unreadable directory: shown empty rather than loading forever.
          () => update(tabId, (s) => ({ dirs: { ...s.dirs, [dir]: [] } })),
        );
    },
    refresh: (tabId) => update(tabId, () => ({ dirs: {} })),
    reloadChanged(tabId, root, changed) {
      const state = get().tabs[tabId];
      if (!state) return;
      const { showIgnored } = state;
      for (const dir of listingsToReload(state.dirs, changed))
        void backend.listFiles(root, dir, [], showIgnored).then(
          (entries) => {
            const now = get().tabs[tabId];
            // Hidden files toggled or refreshed meanwhile: that newer listing wins.
            if (!now || now.showIgnored !== showIgnored) return;
            const current = now.dirs[dir];
            if (!Array.isArray(current) || sameListing(current, entries)) return;
            update(tabId, (s) => ({ dirs: { ...s.dirs, [dir]: entries } }));
          },
          // Deleted directory: forgotten (read again if it comes back and is expanded).
          () => {
            const current = get().tabs[tabId]?.dirs[dir];
            if (!Array.isArray(current)) return;
            update(tabId, (s) => {
              const dirs = { ...s.dirs };
              delete dirs[dir];
              return { dirs };
            });
          },
        );
    },
  };
});

// A closed tab forgets its explorer state.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useExplorer.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useExplorer.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});

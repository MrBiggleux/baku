// State of the explorer, per main tab (ADR 0009: feature stores are keyed by tab id).
import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { DirListings, ExplorerView } from '../lib/explorerTree';
import { movedPath } from '../lib/fileOps';
import { onDisk, relocate } from '../lib/locations';
import type { FileEntry } from '../lib/types';
import { listingsToReload, sameListing } from '../lib/fsChanges';
import { useWorkspace } from './workspace';

export interface ExplorerTabState {
  view: ExplorerView;
  /** Keys of the expanded rows (`sln:`, `root:`, `sf:…`, `p:…`, `d:…`). */
  expanded: ReadonlySet<string>;
  selected: string | null;
  /** Listings loaded, by directory location ('' = root, `@<id>` = an attached folder). */
  dirs: DirListings;
  showIgnored: boolean;
  /** Key of the row being renamed in place (F2), `null` otherwise. */
  renaming: string | null;
}

/** Rows expanded at first and after "collapse all": the solution, the workspace folder. */
export const ROOT_KEYS = ['sln:', 'root:'] as const;

/**
 * Entries of a directory location (`@<id>/…` in an attached folder), their paths as locations
 * too, so that the tree, the keys and the open documents never see the absolute roots.
 */
async function listLocation(root: string, dir: string, showIgnored: boolean): Promise<FileEntry[]> {
  const [base, relative] = onDisk(root, dir);
  const entries = await backend.listFiles(base, relative, [], showIgnored);
  return base === root ? entries : entries.map((e) => ({ ...e, path: relocate(dir, e.path) }));
}

const initial = (): ExplorerTabState => ({
  view: 'solution',
  // The solution is expanded at first, as in Rider and Visual Studio.
  expanded: new Set(ROOT_KEYS),
  selected: null,
  dirs: {},
  showIgnored: false,
  renaming: null,
});

interface ExplorerState {
  tabs: Record<string, ExplorerTabState>;
  /** State of a tab (initial state if the tab never showed its explorer). */
  of(tabId: string): ExplorerTabState;
  setView(tabId: string, view: ExplorerView): void;
  toggle(tabId: string, key: string, open?: boolean): void;
  select(tabId: string, key: string | null): void;
  setShowIgnored(tabId: string, show: boolean): void;
  /** Starts (`key`) or ends (`null`) the rename in place of a row. */
  setRenaming(tabId: string, key: string | null): void;
  /**
   * Shows a path of the Files view: expands its folders (`d:` keys), and selects it when
   * `select` is given (`d:` or `f:` key of the path).
   */
  revealPath(tabId: string, dirs: readonly string[], select?: string): void;
  /**
   * An entry was renamed or moved: the keys of its expanded folders and of the selection follow
   * it (`d:old/…` → `d:new/…`).
   */
  movePath(tabId: string, from: string, to: string): void;
  /**
   * Loads the listings not loaded yet (one request per directory, never twice); `root` is the
   * workspace root, attached folders are resolved from the locations.
   */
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
    setRenaming: (tabId, key) => update(tabId, () => ({ renaming: key })),
    revealPath: (tabId, dirs, select) =>
      update(tabId, (s) => {
        const expanded = new Set(s.expanded);
        for (const dir of dirs) if (dir) expanded.add(`d:${dir}`);
        return { expanded, selected: select ?? s.selected };
      }),
    movePath: (tabId, from, to) =>
      update(tabId, (s) => {
        // `d:src/A` and `f:src/A/B.cs` → the same keys under the new path.
        const follow = (key: string) => {
          const kind = key.slice(0, 2);
          if (kind !== 'd:' && kind !== 'f:') return key;
          const moved = movedPath(key.slice(2), from, to);
          return moved === null ? key : kind + moved;
        };
        return {
          expanded: new Set([...s.expanded].map(follow)),
          selected: s.selected && follow(s.selected),
        };
      }),
    load(tabId, root, wanted) {
      const state = get().of(tabId);
      const missing = wanted.filter((dir) => state.dirs[dir] === undefined);
      if (!missing.length) return;
      update(tabId, (s) => ({
        dirs: { ...s.dirs, ...Object.fromEntries(missing.map((d) => [d, 'loading' as const])) },
      }));
      for (const dir of missing)
        void listLocation(root, dir, state.showIgnored).then(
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
        void listLocation(root, dir, showIgnored).then(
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

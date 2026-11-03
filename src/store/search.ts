// Find in files (issue #19), per main tab (ADR 0009: feature stores are keyed by tab id).
// Typing is debounced (300 ms); every new search cancels the one before it, and the results of
// a replaced search are ignored (generation number per tab). The workspace root and its
// attached folders (issue #38) are searched together, one engine search per root, their
// results as locations (`@<id>/…`), after those of the workspace root.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { searchRoots, workspaceRoots } from '../lib/locations';
import { mergeFiles, splitGlobs } from '../lib/searchResults';
import type { FileMatches, SearchStats, SearchUpdate } from '../lib/types';
import { useLayout } from './layout';
import { useWorkspace } from './workspace';

/** Options of the search form (globs as typed, comma-separated). */
export interface SearchFilters {
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  include: string;
  exclude: string;
  includeIgnored: boolean;
}

export type SearchStatus = 'idle' | 'running' | 'done' | 'error';

export interface SearchTabState {
  query: string;
  filters: SearchFilters;
  /** Include / exclude fields shown. */
  showFilters: boolean;
  /** Replace field shown (issue #71), and its text (`$1`, `${name}` with a regex). */
  showReplace: boolean;
  replace: string;
  status: SearchStatus;
  /** Failure of the last search (`invalid-pattern`, `not-found`…). */
  error: unknown;
  /** Files with matches, sorted by path. */
  files: FileMatches[];
  /** Matches received so far. */
  matchCount: number;
  /** Summary of the finished search. */
  stats: SearchStats | null;
  /** Roots searched: the workspace root, then the attached folders, one per line. */
  root: string | null;
  /** Paths of the collapsed files. */
  collapsed: ReadonlySet<string>;
  /** Key of the selected row (`f:…`, `m:…`). */
  selected: string | null;
  /** Files changed on disk since the search ran (file watcher): results may be outdated. */
  outdated: boolean;
}

/** Delay between the last key typed and the search. */
export const SEARCH_DEBOUNCE_MS = 300;

const initial = (): SearchTabState => ({
  query: '',
  filters: {
    regex: false,
    caseSensitive: false,
    wholeWord: false,
    include: '',
    exclude: '',
    includeIgnored: false,
  },
  showFilters: false,
  showReplace: false,
  replace: '',
  status: 'idle',
  error: null,
  files: [],
  matchCount: 0,
  stats: null,
  root: null,
  collapsed: new Set(),
  selected: null,
  outdated: false,
});

interface SearchState {
  tabs: Record<string, SearchTabState>;
  /** Incremented to ask the panel to focus its query field (`focusSearch`). */
  focusToken: number;
  /** The request is for the replace field (`focusReplace`). */
  focusReplace: boolean;
  of(tabId: string): SearchTabState;
  /** Query typed: searched after the debounce delay. */
  setQuery(tabId: string, query: string): void;
  /** Options changed: toggles search at once, glob fields after the debounce delay. */
  setFilters(tabId: string, patch: Partial<SearchFilters>, debounce?: boolean): void;
  setShowFilters(tabId: string, show: boolean): void;
  setShowReplace(tabId: string, show: boolean): void;
  setReplace(tabId: string, replace: string): void;
  /** Searches now (Enter, refresh button), cancelling the running search. */
  run(tabId: string): void;
  /** Stops the running search; the results found so far stay. */
  cancel(tabId: string): void;
  /** Empties the query and the results. */
  clear(tabId: string): void;
  toggleFile(tabId: string, path: string, open?: boolean): void;
  /** Collapses every file (or expands them all when `open`). */
  collapseAll(tabId: string, open?: boolean): void;
  select(tabId: string, key: string | null): void;
  /** Files changed on disk (file watcher): shown results are flagged as possibly outdated. */
  markOutdated(tabId: string): void;
}

// Runtime state of the searches, outside the store (not data to render).
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const cancels = new Map<string, () => void>();
const generations = new Map<string, number>();

export const useSearch = create<SearchState>()((set, get) => {
  const update = (tabId: string, patch: (s: SearchTabState) => Partial<SearchTabState>) =>
    set((state) => {
      const current = state.tabs[tabId] ?? initial();
      return { tabs: { ...state.tabs, [tabId]: { ...current, ...patch(current) } } };
    });

  /** Stops what runs or waits for this tab, and makes its pending results stale. */
  function stop(tabId: string) {
    clearTimeout(timers.get(tabId));
    timers.delete(tabId);
    cancels.get(tabId)?.();
    cancels.delete(tabId);
    const generation = (generations.get(tabId) ?? 0) + 1;
    generations.set(tabId, generation);
    return generation;
  }

  function later(tabId: string) {
    clearTimeout(timers.get(tabId));
    timers.set(
      tabId,
      setTimeout(() => get().run(tabId), SEARCH_DEBOUNCE_MS),
    );
  }

  async function run(tabId: string) {
    const generation = stop(tabId);
    const { query, filters } = get().of(tabId);
    const workspace = useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace ?? null;
    const root = rootsKey(workspace);
    if (!workspace || !query) {
      update(tabId, () => ({
        status: 'idle',
        error: null,
        files: [],
        matchCount: 0,
        stats: null,
        root,
        selected: null,
        outdated: false,
      }));
      return;
    }
    update(tabId, () => ({
      status: 'running',
      error: null,
      files: [],
      matchCount: 0,
      stats: null,
      root,
      collapsed: new Set(),
      selected: null,
      outdated: false,
    }));
    const fresh = () => generations.get(tabId) === generation;
    const roots = searchRoots(workspace, splitGlobs(filters.include), splitGlobs(filters.exclude));
    // One summary per root; the search ends with the last one.
    const finished: SearchStats[] = [];
    let failure: unknown = null;
    let pending = roots.length;
    const end = () => {
      cancels.delete(tabId);
      update(tabId, () =>
        failure !== null
          ? { status: 'error', error: failure }
          : { status: 'done', stats: mergeStats(finished) },
      );
    };
    const onUpdate = (prefix: string) => (u: SearchUpdate) => {
      if (!fresh()) return;
      if ('files' in u) {
        const files = prefix ? u.files.map((f) => ({ ...f, path: prefix + f.path })) : u.files;
        update(tabId, (s) => ({
          files: mergeFiles(s.files, files),
          matchCount: s.matchCount + files.reduce((n, f) => n + f.matches.length, 0),
        }));
      } else {
        if (u.error !== undefined && u.error !== null) failure ??= u.error;
        else if (u.stats) finished.push(u.stats);
        if (--pending === 0) end();
      }
    };
    if (!roots.length) {
      // Every include glob names a root of another workspace: nothing to search.
      end();
      return;
    }
    const started = await Promise.allSettled(
      roots.map((r) =>
        backend.startSearch(
          r.root,
          {
            query,
            regex: filters.regex,
            caseSensitive: filters.caseSensitive,
            wholeWord: filters.wholeWord,
            include: r.include,
            exclude: r.exclude,
            includeIgnored: filters.includeIgnored,
          },
          onUpdate(r.prefix),
        ),
      ),
    );
    const stops = started.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
    const cancelAll = () => stops.forEach((cancel) => cancel());
    const rejected = started.find((s) => s.status === 'rejected');
    if (rejected) {
      cancelAll();
      if (fresh()) update(tabId, () => ({ status: 'error', error: rejected.reason }));
      return;
    }
    // Replaced while starting: cancelled at once.
    if (!fresh()) cancelAll();
    else if (get().of(tabId).status === 'running') cancels.set(tabId, cancelAll);
  }

  return {
    tabs: {},
    focusToken: 0,
    focusReplace: false,
    of: (tabId) => get().tabs[tabId] ?? initial(),
    setQuery(tabId, query) {
      update(tabId, () => ({ query }));
      later(tabId);
    },
    setFilters(tabId, patch, debounce = false) {
      update(tabId, (s) => ({ filters: { ...s.filters, ...patch } }));
      if (!get().of(tabId).query) return;
      if (debounce) later(tabId);
      else void run(tabId);
    },
    setShowFilters: (tabId, show) => update(tabId, () => ({ showFilters: show })),
    setShowReplace: (tabId, show) => update(tabId, () => ({ showReplace: show })),
    setReplace: (tabId, replace) => update(tabId, () => ({ replace })),
    run: (tabId) => void run(tabId),
    cancel(tabId) {
      clearTimeout(timers.get(tabId));
      timers.delete(tabId);
      // The engine still reports the end (`stats.cancelled`), shown in the summary.
      cancels.get(tabId)?.();
      cancels.delete(tabId);
    },
    clear(tabId) {
      stop(tabId);
      update(tabId, (s) => ({
        ...initial(),
        filters: s.filters,
        showFilters: s.showFilters,
        showReplace: s.showReplace,
        replace: s.replace,
      }));
    },
    toggleFile: (tabId, path, open) =>
      update(tabId, (s) => {
        const collapsed = new Set(s.collapsed);
        if (open ?? collapsed.has(path)) collapsed.delete(path);
        else collapsed.add(path);
        return { collapsed };
      }),
    collapseAll: (tabId, open = false) =>
      update(tabId, (s) => ({
        collapsed: open ? new Set() : new Set(s.files.map((f) => f.path)),
        selected: s.selected?.startsWith('m:')
          ? `f:${s.selected.slice(2, s.selected.lastIndexOf(':'))}`
          : s.selected,
      })),
    select: (tabId, key) => update(tabId, () => ({ selected: key })),
    markOutdated(tabId) {
      const s = get().tabs[tabId];
      // Written once: later batches change nothing until the next search.
      if (!s || s.outdated || !s.query || (s.status !== 'done' && s.status !== 'running')) return;
      update(tabId, () => ({ outdated: true }));
    },
  };
});

/** Roots of a workspace as the search keeps them (`root`), to search again when they change. */
const rootsKey = (workspace: Parameters<typeof workspaceRoots>[0] | null) =>
  workspace
    ? workspaceRoots(workspace)
        .map((r) => r.root)
        .join('\n')
    : null;

/** Summary of a search over several roots (pure, tested). */
export function mergeStats(stats: readonly SearchStats[]): SearchStats {
  return {
    files: stats.reduce((n, s) => n + s.files, 0),
    matches: stats.reduce((n, s) => n + s.matches, 0),
    searched: stats.reduce((n, s) => n + s.searched, 0),
    limitHit: stats.some((s) => s.limitHit),
    cancelled: stats.some((s) => s.cancelled),
    elapsedMs: Math.max(0, ...stats.map((s) => s.elapsedMs)),
  };
}

/** Shows the Search panel and puts the cursor in its query field (`findInFiles` shortcut). */
export function focusSearch() {
  useLayout.getState().show('search');
  useSearch.setState((s) => ({ focusToken: s.focusToken + 1, focusReplace: false }));
}

/** Shows the Search panel with its replace field, the cursor in it (`replaceInFiles`, #71). */
export function focusReplace() {
  const tabId = useWorkspace.getState().activeId;
  useSearch.getState().setShowReplace(tabId, true);
  useLayout.getState().show('search');
  // The query first when empty: there is nothing to replace yet.
  const replace = !!useSearch.getState().of(tabId).query;
  useSearch.setState((s) => ({ focusToken: s.focusToken + 1, focusReplace: replace }));
}

// A closed tab stops its search and forgets it; a tab whose workspace changed (opened in its
// place) searches again in the new one.
useWorkspace.subscribe((state) => {
  const { tabs } = useSearch.getState();
  const roots = new Map(state.tabs.map((t) => [t.id, rootsKey(t.workspace)]));
  let forget = false;
  for (const [id, search] of Object.entries(tabs)) {
    if (!roots.has(id)) {
      useSearch.getState().cancel(id);
      generations.delete(id);
      forget = true;
    } else if (search.root && roots.get(id) && roots.get(id) !== search.root && search.query)
      useSearch.getState().run(id);
  }
  if (forget)
    useSearch.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => roots.has(id))),
    });
});

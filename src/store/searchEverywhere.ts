// Search everywhere (issue #50): the popup's open state and tab, and the items chosen recently
// (shown first, and alone before anything is typed), kept per workspace root in the browser's
// storage (a convenience: lost storage only empties the list).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const EVERYWHERE_TABS = [
  'all',
  'files',
  'types',
  'symbols',
  'actions',
  'text',
  // The settings of the Settings window (issue #71).
  'settings',
] as const;
export type EverywhereTab = (typeof EVERYWHERE_TABS)[number];

/** An item chosen in the popup, enough to show it again and to open it. */
export interface RecentItem {
  kind: 'file' | 'symbol' | 'action' | 'text' | 'setting';
  /**
   * Unique per kind: location (`path:line:column:name`), path, command id, or the title key of
   * a setting (its section in `path`).
   */
  key: string;
  label: string;
  hint?: string;
  path?: string;
  line?: number;
  column?: number;
  /** LSP `SymbolKind` of a symbol. */
  symbolKind?: number;
}

/** Recent items kept per workspace root. */
export const MAX_RECENT = 20;

interface EverywhereState {
  open: boolean;
  tab: EverywhereTab;
  /** Opened once: the popup's chunk is loaded and stays mounted. */
  loaded: boolean;
  /** Incremented by each opening: a fresh query each time. */
  serial: number;
  /** Most recent first, by workspace root. */
  recent: Record<string, RecentItem[]>;
  show(tab?: EverywhereTab): void;
  hide(): void;
  setTab(tab: EverywhereTab): void;
  remember(root: string, item: RecentItem): void;
}

export const useEverywhere = create<EverywhereState>()(
  persist(
    (set) => ({
      open: false,
      tab: 'all',
      loaded: false,
      serial: 0,
      recent: {},
      show: (tab = 'all') =>
        set((s) => ({ open: true, tab, loaded: true, serial: s.open ? s.serial : s.serial + 1 })),
      hide: () => set({ open: false }),
      setTab: (tab) => set({ tab }),
      remember: (root, item) =>
        set((s) => {
          const others = (s.recent[root] ?? []).filter(
            (r) => r.kind !== item.kind || r.key !== item.key,
          );
          return { recent: { ...s.recent, [root]: [item, ...others].slice(0, MAX_RECENT) } };
        }),
    }),
    {
      name: 'baku.searchEverywhere',
      version: 1,
      partialize: (s) => ({ recent: s.recent }),
    },
  ),
);

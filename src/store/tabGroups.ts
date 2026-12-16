// Tab groups of the editor area (lib/tabGroups.ts): the automatic grouping (one choice for every
// workspace), and per workspace (by root) the groups made by hand, the colours chosen for the
// automatic ones and the collapsed groups. Kept in the browser's storage.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  AUTO_GROUPINGS,
  colorOfKey,
  isTabGroupColor,
  nextColor,
  type AutoGrouping,
  type ManualTabGroup,
  type TabGroupColor,
  type TabGroupInfo,
} from '../lib/tabGroups';

/** Tab groups of a workspace. */
export interface RootTabGroups {
  manual: ManualTabGroup[];
  /** Colour chosen for an automatic group, by key. */
  colors: Record<string, TabGroupColor>;
  /** Keys of the collapsed groups. */
  collapsed: string[];
}

const EMPTY: RootTabGroups = { manual: [], colors: {}, collapsed: [] };

/** The group editor (bubble under a group's label): its group and where it opens. */
export interface GroupEditorTarget {
  root: string;
  key: string;
  /** Shown for an automatic group (its project, extension or folder). */
  name: string;
  anchor: { left: number; top: number; bottom: number };
  /** Element given the focus back when the bubble closes (the tab it was opened from). */
  returnFocus: HTMLElement | null;
}

interface TabGroupsState {
  auto: AutoGrouping;
  byRoot: Record<string, RootTabGroups>;
  editor: GroupEditorTarget | null;
  of(root: string): RootTabGroups;
  setAuto(auto: AutoGrouping): void;
  /** A new group made by hand with these documents (taken out of their group); its id. */
  create(root: string, paths: readonly string[], name?: string): string;
  rename(root: string, id: string, name: string): void;
  /** Colour of a group made by hand, or of an automatic one (by key). */
  setColor(root: string, key: string, color: TabGroupColor): void;
  /** Adds a document to a group made by hand (out of any other). */
  add(root: string, id: string, path: string): void;
  /** Takes a document out of its group made by hand. */
  remove(root: string, path: string): void;
  /** Removes a group made by hand (its documents stay open). */
  ungroup(root: string, id: string): void;
  toggle(root: string, key: string): void;
  openEditor(target: GroupEditorTarget): void;
  closeEditor(): void;
}

/** Ids of the groups made by hand: never the prefix of an automatic key (`project:`…). */
const newId = (groups: readonly ManualTabGroup[]) => {
  let n = groups.length + 1;
  while (groups.some((g) => g.id === `m${n}`)) n++;
  return `m${n}`;
};

export const useTabGroups = create<TabGroupsState>()(
  persist(
    (set, get) => {
      const update = (root: string, change: (groups: RootTabGroups) => RootTabGroups) =>
        set((s) => ({ byRoot: { ...s.byRoot, [root]: change(s.byRoot[root] ?? EMPTY) } }));
      const without = (manual: ManualTabGroup[], paths: readonly string[]) =>
        manual.map((g) => ({ ...g, paths: g.paths.filter((p) => !paths.includes(p)) }));
      return {
        auto: 'none',
        byRoot: {},
        editor: null,
        of: (root) => get().byRoot[root] ?? EMPTY,
        setAuto: (auto) => set({ auto }),
        create(root, paths, name = '') {
          const current = get().of(root).manual;
          const id = newId(current);
          update(root, (g) => ({
            ...g,
            manual: [
              ...without(g.manual, paths),
              { id, name, color: nextColor(g.manual.map((m) => m.color)), paths: [...paths] },
            ],
          }));
          return id;
        },
        rename: (root, id, name) =>
          update(root, (g) => ({
            ...g,
            manual: g.manual.map((m) => (m.id === id ? { ...m, name } : m)),
          })),
        setColor: (root, key, color) =>
          update(root, (g) =>
            g.manual.some((m) => m.id === key)
              ? { ...g, manual: g.manual.map((m) => (m.id === key ? { ...m, color } : m)) }
              : { ...g, colors: { ...g.colors, [key]: color } },
          ),
        add: (root, id, path) =>
          update(root, (g) => ({
            ...g,
            manual: without(g.manual, [path]).map((m) =>
              m.id === id ? { ...m, paths: [...m.paths, path] } : m,
            ),
          })),
        remove: (root, path) =>
          update(root, (g) => ({
            ...g,
            // A group left without documents goes, as in a browser.
            manual: without(g.manual, [path]).filter((m) => m.paths.length),
          })),
        ungroup: (root, id) =>
          update(root, (g) => ({
            ...g,
            manual: g.manual.filter((m) => m.id !== id),
            collapsed: g.collapsed.filter((k) => k !== id),
          })),
        toggle: (root, key) =>
          update(root, (g) => ({
            ...g,
            collapsed: g.collapsed.includes(key)
              ? g.collapsed.filter((k) => k !== key)
              : [...g.collapsed, key],
          })),
        openEditor: (editor) => set({ editor }),
        closeEditor: () => set({ editor: null }),
      };
    },
    {
      name: 'baku.tabGroups',
      version: 1,
      // The bubble is not kept; what is read back is checked (the storage can be edited).
      partialize: (s) => ({ auto: s.auto, byRoot: s.byRoot }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<TabGroupsState>;
        return {
          ...current,
          auto: AUTO_GROUPINGS.includes(saved.auto as AutoGrouping)
            ? (saved.auto as AutoGrouping)
            : 'none',
          byRoot: sanitize(saved.byRoot),
        };
      },
    },
  ),
);

/** The saved groups, without what is not valid. */
function sanitize(value: unknown): Record<string, RootTabGroups> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, RootTabGroups> = {};
  for (const [root, raw] of Object.entries(value as Record<string, Partial<RootTabGroups>>)) {
    const manual = (Array.isArray(raw?.manual) ? raw.manual : []).filter(
      (m): m is ManualTabGroup =>
        typeof m?.id === 'string' &&
        typeof m.name === 'string' &&
        isTabGroupColor(m.color) &&
        Array.isArray(m.paths) &&
        m.paths.every((p) => typeof p === 'string'),
    );
    const colors = Object.fromEntries(
      Object.entries(raw?.colors ?? {}).filter(([, c]) => isTabGroupColor(c)),
    ) as Record<string, TabGroupColor>;
    const collapsed = (Array.isArray(raw?.collapsed) ? raw.collapsed : []).filter(
      (k) => typeof k === 'string',
    );
    out[root] = { manual, colors, collapsed };
  }
  return out;
}

/**
 * Group of a document as shown: its group made by hand, else its automatic group (`auto` from
 * lib/tabGroups.ts `autoGroupOf`), with the colour chosen for it.
 */
export function groupInfo(
  groups: RootTabGroups,
  path: string,
  auto: { key: string; name: string } | null,
): TabGroupInfo | null {
  const manual = groups.manual.find((m) => m.paths.includes(path));
  if (manual) return { key: manual.id, name: manual.name, color: manual.color, manual: true };
  if (!auto) return null;
  return { ...auto, color: groups.colors[auto.key] ?? colorOfKey(auto.key), manual: false };
}

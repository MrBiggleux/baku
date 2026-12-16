// Workspaces in main tabs (ADR 0009, like Rider on macOS) and recent workspaces. Open tabs and
// recents are persisted under `baku.workspaces`; workspaces are reopened at start-up.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend, inDemo } from '../lib/backend';
import { newAttachedId, setKnownFolders } from '../lib/locations';
import { useSettings } from './settings';
import type { AttachedFolder, Workspace, WorkspaceKind } from '../lib/types';

export interface RecentWorkspace {
  path: string;
  name: string;
  kind: WorkspaceKind;
  /** Last opening, ISO date. */
  openedAt: string;
}

/**
 * A main tab: a workspace, or the start page (`path` null). Feature stores key their state by
 * tab id, never by "the current workspace".
 */
export interface WorkspaceTab {
  id: string;
  /** What the tab opens; null: start page. */
  path: string | null;
  /** Loaded workspace; null while opening, on the start page, or after an error. */
  workspace: Workspace | null;
  opening: boolean;
  /** Last opening error (engine error `{ code, subject, detail }`). */
  error: unknown;
}

/** Recent workspaces kept, most recent first. */
const MAX_RECENT = 12;

let nextId = 1;
const newId = () => `tab-${Date.now().toString(36)}-${nextId++}`;
const startTab = (): WorkspaceTab => ({
  id: newId(),
  path: null,
  workspace: null,
  opening: false,
  error: null,
});

interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeId: string;
  recent: RecentWorkspace[];
  /**
   * Names given in Baku to workspaces, by workspace path: shown on the main tab, the start page,
   * the status bar and the workspace's home, never written to disk.
   */
  aliases: Record<string, string>;
  /** Main tab whose name is being edited (not saved). */
  renamingId: string | null;
  /** Names a workspace in Baku; an empty name or `null` gives its own name back. */
  setAlias(path: string, name: string | null): void;
  /** Starts (a tab id) or ends (`null`) the edition of a main tab's name. */
  setRenaming(id: string | null): void;
  /**
   * The solution file of a workspace was renamed: its name in Baku and its recent entry follow
   * the new path.
   */
  followRename(from: string, to: string): void;
  /** Opens a workspace: its tab if already open, the start page tab if active, else a new tab. */
  open(path: string): Promise<void>;
  /** New tab on the start page. */
  newTab(): void;
  activate(id: string): void;
  /** Next (1) or previous (-1) tab, cycling (Ctrl+Tab). */
  cycle(step: 1 | -1): void;
  close(id: string): void;
  closeOthers(id: string): void;
  /** Moves a tab to another index (drag in the tab strip). */
  move(id: string, index: number): void;
  forget(path: string): void;
  /**
   * Attached folders of a tab's workspace (issue #38): replaces the list, saved by the engine
   * per workspace (never in the solution). A failure to save is thrown to the caller, the
   * list then stays unchanged.
   */
  setAttached(tabId: string, attached: AttachedFolder[]): Promise<void>;
  /**
   * Reads the workspace of a tab again in place (its solution changed, issue #34), or opens
   * `path` in it instead (the `.slnx` converted from its `.sln`). A failure is thrown.
   */
  reload(tabId: string, path?: string): Promise<void>;
}

const first = startTab();

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => {
      /** Loads the workspace of a tab and records it in the recents. */
      async function load(id: string, path: string) {
        const patch = (p: Partial<WorkspaceTab>) =>
          set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p } : t)) }));
        patch({ path, opening: true, error: null });
        try {
          const workspace = await backend.openWorkspace(path);
          patch({ workspace, opening: false });
          const entry: RecentWorkspace = {
            path: workspace.path,
            name: workspace.name,
            kind: workspace.kind,
            openedAt: new Date().toISOString(),
          };
          set((s) => ({
            recent: [entry, ...s.recent.filter((r) => r.path !== entry.path)].slice(0, MAX_RECENT),
          }));
        } catch (error) {
          patch({ opening: false, error });
        }
      }

      return {
        tabs: [first],
        activeId: first.id,
        recent: [],
        aliases: {},
        renamingId: null,
        setAlias(path, name) {
          const clean = name?.trim() ?? '';
          set((s) => {
            const aliases = { ...s.aliases };
            if (clean) aliases[path] = clean;
            else delete aliases[path];
            return { aliases };
          });
        },
        setRenaming: (id) => set({ renamingId: id }),
        followRename(from, to) {
          set((s) => {
            const aliases = { ...s.aliases };
            if (from in aliases) {
              aliases[to] = aliases[from];
              delete aliases[from];
            }
            return { aliases, recent: s.recent.filter((r) => r.path !== from) };
          });
        },
        async open(path) {
          const { tabs, activeId } = get();
          const existing = tabs.find((t) => t.path === path && !t.error);
          if (existing) {
            set({ activeId: existing.id });
            return;
          }
          const active = tabs.find((t) => t.id === activeId);
          let id: string;
          // Start page tab, or main tabs switched off: the workspace replaces the current one.
          if (active && (active.path === null || !useSettings.getState().workspaceTabs))
            id = active.id;
          else {
            const tab = startTab();
            id = tab.id;
            const at = tabs.findIndex((t) => t.id === activeId) + 1;
            set({ tabs: [...tabs.slice(0, at), tab, ...tabs.slice(at)] });
          }
          set({ activeId: id });
          await load(id, path);
        },
        newTab() {
          if (!useSettings.getState().workspaceTabs) return;
          const existing = get().tabs.find((t) => t.path === null);
          if (existing) {
            set({ activeId: existing.id });
            return;
          }
          const tab = startTab();
          set((s) => ({ tabs: [...s.tabs, tab], activeId: tab.id }));
        },
        activate: (id) => set({ activeId: id }),
        cycle(step) {
          const { tabs, activeId } = get();
          const index = tabs.findIndex((t) => t.id === activeId);
          set({ activeId: tabs[(index + step + tabs.length) % tabs.length].id });
        },
        close(id) {
          const { tabs, activeId } = get();
          const index = tabs.findIndex((t) => t.id === id);
          if (index < 0) return;
          const rest = tabs.filter((t) => t.id !== id);
          // The last tab closed leaves the start page, as an empty window would.
          if (!rest.length) rest.push(startTab());
          const nextActive = activeId === id ? rest[Math.min(index, rest.length - 1)].id : activeId;
          set({ tabs: rest, activeId: nextActive });
        },
        closeOthers: (id) =>
          set((s) => ({ tabs: s.tabs.filter((t) => t.id === id), activeId: id })),
        move(id, index) {
          const tabs = [...get().tabs];
          const from = tabs.findIndex((t) => t.id === id);
          if (from < 0) return;
          const [tab] = tabs.splice(from, 1);
          tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, tab);
          set({ tabs });
        },
        forget: (path) => set((s) => ({ recent: s.recent.filter((r) => r.path !== path) })),
        async reload(tabId, path) {
          const tab = get().tabs.find((t) => t.id === tabId);
          const target = path ?? tab?.path;
          if (!tab || !target) return;
          const workspace = await backend.openWorkspace(target);
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === tabId ? { ...t, path: target, workspace, opening: false, error: null } : t,
            ),
          }));
          if (path) {
            const entry: RecentWorkspace = {
              path: workspace.path,
              name: workspace.name,
              kind: workspace.kind,
              openedAt: new Date().toISOString(),
            };
            set((s) => ({
              recent: [entry, ...s.recent.filter((r) => r.path !== entry.path)].slice(
                0,
                MAX_RECENT,
              ),
            }));
          }
        },
        async setAttached(tabId, attached) {
          const workspace = get().tabs.find((t) => t.id === tabId)?.workspace;
          if (!workspace) return;
          await backend.saveAttachedFolders(workspace.path, attached);
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === tabId && t.workspace ? { ...t, workspace: { ...t.workspace, attached } } : t,
            ),
          }));
        },
      };
    },
    {
      name: 'baku.workspaces',
      version: 1,
      // Saved: recents, and the paths of the open tabs (workspaces are reopened, files may
      // have changed meanwhile).
      partialize: (s) => ({
        recent: s.recent,
        aliases: s.aliases,
        open: s.tabs.map((t) => t.path),
        active: s.tabs.findIndex((t) => t.id === s.activeId),
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as {
          recent?: RecentWorkspace[];
          aliases?: Record<string, string>;
          open?: (string | null)[];
          active?: number;
        };
        const aliases = Object.fromEntries(
          Object.entries(saved.aliases ?? {}).filter(
            ([path, name]) => typeof path === 'string' && typeof name === 'string' && name.trim(),
          ),
        );
        const tabs = (saved.open ?? []).map((path) => ({ ...startTab(), path }));
        if (!tabs.length) return { ...current, recent: saved.recent ?? [], aliases };
        const active = tabs[saved.active ?? 0] ?? tabs[0];
        return { ...current, recent: saved.recent ?? [], aliases, tabs, activeId: active.id };
      },
    },
  ),
);

// Main tabs switched off in the settings: only the active tab stays open.
useSettings.subscribe((state, previous) => {
  if (previous.workspaceTabs && !state.workspaceTabs) {
    const { activeId, closeOthers } = useWorkspace.getState();
    closeOthers(activeId);
  }
});

// The attached folders of every open workspace, known to the location helpers
// (lib/locations.ts) before any component or store resolves a path in them.
useWorkspace.subscribe((state, previous) => {
  if (state.tabs !== previous.tabs)
    setKnownFolders(state.tabs.flatMap((t) => t.workspace?.attached ?? []));
});

/** Attached folder for a picked folder: its name as label, a new id. */
export function attachedFolder(path: string, taken: readonly AttachedFolder[]): AttachedFolder {
  const name =
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || path;
  return { id: newAttachedId(taken), name, path };
}

/** Name of a workspace in Baku: its alias, else its own name. */
export const workspaceName = (path: string, name: string) =>
  useWorkspace.getState().aliases[path] ?? name;

/**
 * Name of a workspace in Baku, following its alias (React tip: the selector returns a string, so
 * the caller re-renders only when that name changes, not on every change of the aliases).
 */
export const useWorkspaceName = (path: string | undefined, name: string) =>
  useWorkspace((s) => (path ? (s.aliases[path] ?? name) : name));

/** Active tab (React tip: a narrow selector, so only its changes re-render the caller). */
export const useActiveTab = () =>
  useWorkspace((s) => s.tabs.find((t) => t.id === s.activeId) ?? s.tabs[0]);

/** Reopens the workspaces of the tabs restored from the last session. */
export function restoreTabs() {
  const { tabs } = useWorkspace.getState();
  for (const tab of tabs)
    if (tab.path && !tab.workspace && !tab.opening) {
      const { path, id } = tab;
      // Loaded in place, keeping the tab order and the active tab.
      void (async () => {
        const patch = (p: Partial<WorkspaceTab>) =>
          useWorkspace.setState((s) => ({
            tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p } : t)),
          }));
        patch({ opening: true });
        try {
          patch({ workspace: await backend.openWorkspace(path), opening: false });
        } catch (error) {
          patch({ opening: false, error });
        }
      })();
    }
}

/** Demo mode: the simulated workspaces appear as recent ones on the first start. */
export async function seedDemoRecent() {
  if (!inDemo || useWorkspace.getState().recent.length) return;
  const { DEMO_WORKSPACES } = await import('../lib/backend/demoData');
  const day = 86_400_000;
  useWorkspace.setState({
    recent: DEMO_WORKSPACES.map((w, i) => ({
      path: w.path,
      name: w.name,
      kind: w.kind,
      openedAt: new Date(Date.now() - (i + 1) * day * (i + 1)).toISOString(),
    })),
  });
}

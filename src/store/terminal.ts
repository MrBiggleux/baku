// Terminals of the integrated terminal, per main tab (ADR 0009: a terminal belongs to a tab and
// is killed when the tab closes). This store only keeps what the UI lists (sub-tabs, shell,
// state); the xterm.js instances live in `components/terminal/sessions.ts`, loaded with the
// first terminal, so that xterm.js is never on the start-up path.
//
// Issue #73: a sub-tab holds a group of terminals side by side (split), and each workspace may
// have its own default shell (saved by workspace path in Baku's data: a shell is the machine's,
// not the repository's), over the setting.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { absolutePath } from '../lib/editorActions';
import type { Shell } from '../lib/types';
import { useExplorer } from './explorer';
import { useLayout } from './layout';
import { useSettings } from './settings';
import { useWorkspace } from './workspace';

export interface TerminalEntry {
  /** Key of the terminal in the UI (stable, known before the shell starts). */
  key: string;
  /** Main tab that owns it. */
  tabId: string;
  shellId: string;
  /** Sub-tab label: the shell name, numbered when there are several. */
  name: string;
  /** Folder it opened in (its relative file links are resolved against it). */
  cwd: string;
  /** Sub-tab it is shown in (split terminals share one): the key of its first terminal. */
  group: string;
  /** Id of the engine terminal once started (`spawnTerminal`). */
  engineId: string | null;
  /** The shell ended (exit code, `null` if unknown); the output stays readable. */
  exited: { code: number | null } | null;
}

interface TabTerminals {
  list: TerminalEntry[];
  active: string | null;
}

const EMPTY: TabTerminals = { list: [], active: null };

interface TerminalState {
  tabs: Record<string, TabTerminals>;
  /** Shells detected by the engine (loaded on first need). */
  shells: Shell[] | null;
  /** Default shell of each workspace, by workspace path (saved); over the setting. */
  workspaceShells: Record<string, string>;
  loadShells(): Promise<Shell[]>;
  /**
   * Adds a terminal to a tab (default shell when `shellId` is absent) and makes it active; it
   * opens in `cwd` (absolute) when given, else in the folder selected in the explorer. `group`:
   * the sub-tab of a split, else a new one.
   */
  create(tabId: string, shellId?: string, cwd?: string, group?: string): Promise<string | null>;
  /** Splits the active terminal: a new one beside it, same shell and folder. */
  split(tabId: string): Promise<string | null>;
  /** Default shell of a workspace (`''`: the setting's). */
  setWorkspaceShell(workspace: string, shellId: string): void;
  /** The find bar of the terminal panel is open (Ctrl+F in a terminal). */
  finding: boolean;
  setFinding(open: boolean): void;
  activate(tabId: string, key: string): void;
  close(tabId: string, key: string): void;
  patch(key: string, patch: Partial<TerminalEntry>): void;
}

let nextKey = 1;
let loading: Promise<Shell[]> | null = null;

/**
 * Shell of a new terminal: the chosen one, else the workspace's, else the setting, else the
 * detected default.
 */
export function pickShell(
  shells: Shell[],
  wanted: string | undefined,
  workspaceShell = '',
): Shell | undefined {
  const preferred = [wanted, workspaceShell, useSettings.getState().defaultShell];
  for (const id of preferred) {
    const found = id ? shells.find((s) => s.id === id) : undefined;
    if (found) return found;
  }
  return shells.find((s) => s.isDefault) ?? shells.at(0);
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace ?? null;

/** Label of a new terminal: the shell name, then "name 2", "name 3"… */
export function terminalName(list: readonly TerminalEntry[], shellName: string): string {
  const taken = new Set(list.map((t) => t.name));
  if (!taken.has(shellName)) return shellName;
  let n = 2;
  while (taken.has(`${shellName} ${n}`)) n++;
  return `${shellName} ${n}`;
}

/** Folder of a new terminal: the folder selected in the Files view, else the workspace root. */
function startFolder(tabId: string): string {
  const tab = useWorkspace.getState().tabs.find((t) => t.id === tabId);
  const root = tab?.workspace?.root ?? '';
  if (!root) return '';
  const selected = useExplorer.getState().tabs[tabId]?.selected;
  // `d:<folder location>`: a folder of the Files view or an attached folder (lib/explorerTree.ts).
  if (selected?.startsWith('d:') && selected.length > 2)
    return absolutePath(root, selected.slice(2));
  return root;
}

export const useTerminals = create<TerminalState>()(
  persist(
    (set, get) => {
      const update = (tabId: string, change: (t: TabTerminals) => TabTerminals) =>
        set((s) => ({ tabs: { ...s.tabs, [tabId]: change(s.tabs[tabId] ?? EMPTY) } }));

      return {
        tabs: {},
        shells: null,
        workspaceShells: {},
        finding: false,
        setFinding: (finding) => set({ finding }),
        loadShells() {
          const known = get().shells;
          if (known) return Promise.resolve(known);
          loading ??= backend.listShells().then(
            (shells) => {
              set({ shells });
              return shells;
            },
            () => {
              loading = null;
              return [];
            },
          );
          return loading;
        },
        async create(tabId, shellId, folder, group) {
          const cwd = folder ?? startFolder(tabId);
          const shells = await get().loadShells();
          const workspace = workspaceOf(tabId)?.path;
          const shell = pickShell(
            shells,
            shellId,
            workspace ? get().workspaceShells[workspace] : '',
          );
          // The tab was closed meanwhile.
          if (!useWorkspace.getState().tabs.some((t) => t.id === tabId)) return null;
          const key = `term-${nextKey++}`;
          update(tabId, (t) => ({
            list: [
              ...t.list,
              {
                key,
                tabId,
                // Empty: the engine starts its own default shell.
                shellId: shell?.id ?? '',
                name: terminalName(t.list, shell?.name ?? 'Terminal'),
                cwd,
                group: group && t.list.some((e) => e.group === group) ? group : key,
                engineId: null,
                exited: null,
              },
            ],
            active: key,
          }));
          return key;
        },
        split(tabId) {
          const tab = get().tabs[tabId];
          const current = tab?.list.find((e) => e.key === tab.active);
          if (!current) return get().create(tabId);
          return get().create(tabId, current.shellId || undefined, current.cwd, current.group);
        },
        setWorkspaceShell: (workspace, shellId) =>
          set((s) => {
            const workspaceShells = { ...s.workspaceShells };
            if (shellId) workspaceShells[workspace] = shellId;
            else delete workspaceShells[workspace];
            return { workspaceShells };
          }),
        activate: (tabId, key) => update(tabId, (t) => ({ ...t, active: key })),
        close(tabId, key) {
          const entry = get().tabs[tabId]?.list.find((t) => t.key === key);
          if (!entry) return;
          if (entry.engineId && !entry.exited) void backend.killTerminal(entry.engineId);
          update(tabId, (t) => {
            const index = t.list.findIndex((e) => e.key === key);
            const list = t.list.filter((e) => e.key !== key);
            // The pane beside it in its split, else the neighbouring sub-tab.
            const sibling = list.find((e) => e.group === entry.group);
            let active = t.active;
            if (t.active === key)
              active = sibling?.key ?? list[Math.min(index, list.length - 1)]?.key ?? null;
            // A split whose first terminal closed keeps its sub-tab under the next one's key.
            const regrouped =
              entry.group === key && sibling
                ? list.map((e) => (e.group === key ? { ...e, group: sibling.key } : e))
                : list;
            return { list: regrouped, active };
          });
        },
        patch: (key, patch) =>
          set((s) => {
            const tabId = Object.keys(s.tabs).find((id) =>
              s.tabs[id].list.some((t) => t.key === key),
            );
            if (!tabId) return s;
            const tab = s.tabs[tabId];
            return {
              tabs: {
                ...s.tabs,
                [tabId]: {
                  ...tab,
                  list: tab.list.map((t) => (t.key === key ? { ...t, ...patch } : t)),
                },
              },
            };
          }),
      };
    },
    {
      name: 'baku.terminal',
      version: 1,
      partialize: (s) => ({ workspaceShells: s.workspaceShells }),
    },
  ),
);

/** Terminals of a main tab (React tip: a narrow selector, a stable empty value). */
export const useTabTerminals = (tabId: string) => useTerminals((s) => s.tabs[tabId] ?? EMPTY);

/** `terminalSplit`: the active terminal of the active main tab split, panel shown. */
export function splitTerminal() {
  useLayout.getState().show('terminal');
  return useTerminals.getState().split(useWorkspace.getState().activeId);
}

/** `newTerminal` command: a new terminal in the active main tab, panel shown. */
export function newTerminal(shellId?: string) {
  useLayout.getState().show('terminal');
  return useTerminals.getState().create(useWorkspace.getState().activeId, shellId);
}

/** "Open in terminal" of the explorer: a new terminal in a folder of the tab, panel shown. */
export function terminalIn(tabId: string, cwd: string) {
  useLayout.getState().show('terminal');
  return useTerminals.getState().create(tabId, undefined, cwd);
}

/**
 * A new terminal of a tab in `cwd`, panel shown, in which `line(shell)` is typed once its shell
 * runs (`arduino-cli debug`, E-M4b). A WSL shell cannot run the machine's programs by their
 * Windows path: the default shell that is not WSL types it. Returns the terminal's key.
 */
export async function runInTerminal(
  tabId: string,
  cwd: string,
  line: (shell: Shell | undefined) => string,
): Promise<string | null> {
  const terminals = useTerminals.getState();
  const shells = await terminals.loadShells();
  const workspace = workspaceOf(tabId)?.path;
  let shell = pickShell(shells, undefined, workspace ? terminals.workspaceShells[workspace] : '');
  if (shell?.kind === 'wsl') shell = shells.find((s) => s.kind !== 'wsl') ?? shell;
  useLayout.getState().show('terminal');
  const key = await terminals.create(tabId, shell?.id, cwd);
  if (!key) return null;
  const text = `${line(shell)}\r`;
  const find = () => useTerminals.getState().tabs[tabId]?.list.find((e) => e.key === key);
  // React tip: outside a component, a store is read with `getState()` and followed with
  // `subscribe()`; the shell starts once the view has measured the terminal.
  const send = (engineId: string) => void backend.writeTerminal(engineId, text);
  const started = find()?.engineId;
  if (started) send(started);
  else {
    const stop = useTerminals.subscribe(() => {
      const entry = find();
      if (!entry || entry.exited) stop();
      else if (entry.engineId) {
        stop();
        send(entry.engineId);
      }
    });
  }
  return key;
}

// A closed main tab kills its terminals (the engine knows them by tab, even those still starting).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((t) => t.id));
  const closed = previous.tabs.filter((t) => !open.has(t.id)).map((t) => t.id);
  if (!closed.length) return;
  for (const tabId of closed) void backend.killTabTerminals(tabId);
  const { tabs } = useTerminals.getState();
  if (closed.some((id) => tabs[id]))
    useTerminals.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});

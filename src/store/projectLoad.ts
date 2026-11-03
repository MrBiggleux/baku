// Unloaded projects of each workspace (issue #73, Visual Studio's "Unload Project"): kept in
// `.baku/projects.json` next to the launch configurations (never in the solution, which other
// IDEs read), by path relative to the root. An unloaded project is greyed in the explorer, not
// offered as a startup project, left out of a solution's build (the engine builds a solution
// filter without it) and of the C# language server (restarted on a change).
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** The file, relative to the workspace root (`baku_core::workspace::UNLOADED_FILE`). */
export const PROJECTS_FILE = '.baku/projects.json';

const NONE: readonly string[] = [];

/** Unloaded projects read from the file's text (none when it cannot be read). */
export function parseUnloaded(text: string): string[] {
  try {
    const json = JSON.parse(text) as { unloaded?: unknown };
    return Array.isArray(json.unloaded)
      ? json.unloaded.filter((p): p is string => typeof p === 'string').map(normalize)
      : [];
  } catch {
    return [];
  }
}

/** Text of the file for a list (sorted, one path per line, as the other `.baku` files). */
export const writeUnloaded = (unloaded: readonly string[]) =>
  `${JSON.stringify({ version: 1, unloaded: [...unloaded].sort() }, null, 2)}\n`;

const normalize = (path: string) => path.replace(/\\/g, '/').replace(/^\.\//, '');

/** Is a project (path relative to the root) in a list, case ignored as on Windows? */
export const isUnloaded = (list: readonly string[], path: string) =>
  list.some((p) => p.toLowerCase() === normalize(path).toLowerCase());

interface ProjectLoadState {
  /** Unloaded projects by workspace root (absent: not read yet). */
  roots: Record<string, readonly string[]>;
  /** Reads the file of a root once. */
  load(root: string): Promise<readonly string[]>;
  /** Unloads or reloads a project of a tab's workspace. */
  setUnloaded(tabId: string, path: string, unloaded: boolean): Promise<void>;
}

const loading = new Map<string, Promise<readonly string[]>>();

export const useProjectLoad = create<ProjectLoadState>()((set, get) => ({
  roots: {},
  load(root) {
    const known = get().roots[root];
    if (known) return Promise.resolve(known);
    let pending = loading.get(root);
    if (!pending) {
      pending = backend.readFile(root, PROJECTS_FILE).then(
        (file) => parseUnloaded(file.text),
        () => [] as string[],
      );
      pending = pending.then((list) => {
        set((s) => ({ roots: { ...s.roots, [root]: list } }));
        loading.delete(root);
        return list;
      });
      loading.set(root, pending);
    }
    return pending;
  },
  async setUnloaded(tabId, path, unloaded) {
    const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
    if (!root) return;
    const current = await get().load(root);
    const others = current.filter((p) => p.toLowerCase() !== normalize(path).toLowerCase());
    const next = unloaded ? [...others, normalize(path)] : others;
    const text = writeUnloaded(next);
    try {
      await backend
        .writeFile(root, PROJECTS_FILE, text)
        .catch(() => backend.createFile(root, PROJECTS_FILE, text));
    } catch (error) {
      notify.error(t('explorer.projectLoad.failed'), error);
      return;
    }
    set((s) => ({ roots: { ...s.roots, [root]: next } }));
    // Roslyn opens the loaded projects only: started again without (or with) this one.
    void backend.lspRestart(tabId, 'csharp').catch(() => {});
  },
}));

/** Unloaded projects of a root (React tip: a narrow selector, a stable empty value). */
export const useUnloaded = (root: string | null | undefined) =>
  useProjectLoad((s) => (root && s.roots[root]) || NONE);

/** Unloaded projects of a root, as known now (read by `load`). */
export const unloadedOf = (root: string | null | undefined) =>
  (root && useProjectLoad.getState().roots[root]) || NONE;

// Tasks of each main tab (issue #22): the scripts of the package.json files and the custom tasks
// of the workspace (`.baku/tasks.json`). Loaded when the Tasks panel first shows a tab, again
// when one of those files changes on disk; the runs themselves are output channels
// (store/output.ts).
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { customKey, customSpec, scriptKey, scriptSpec } from '../lib/tasks';
import type { CustomTask, PackageTasks } from '../lib/types';
import { onFilesChanged } from './fsWatch';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface TabTasks {
  /** Workspace root the lists belong to. */
  root: string | null;
  packages: readonly PackageTasks[];
  custom: readonly CustomTask[];
  loading: boolean;
  error: unknown;
}

const EMPTY: TabTasks = { root: null, packages: [], custom: [], loading: false, error: null };

interface TasksState {
  tabs: Record<string, TabTasks>;
  /** Lists the tasks of a tab's workspace once (again with `force`: refresh, files changed). */
  load(tabId: string, force?: boolean): Promise<void>;
  /** Saves the custom tasks of a tab's workspace. */
  saveCustom(tabId: string, tasks: CustomTask[]): Promise<boolean>;
  runScript(tabId: string, pkg: PackageTasks, script: string): void;
  runCustom(tabId: string, task: CustomTask): void;
}

const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? null;

/** Loads by tab: a newer load (refresh) makes an older answer ignored. */
const generations = new Map<string, number>();

export const useTasks = create<TasksState>()((set, get) => {
  const update = (tabId: string, change: (s: TabTasks) => Partial<TabTasks>) =>
    set((s) => {
      if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });

  return {
    tabs: {},
    async load(tabId, force) {
      const root = rootOf(tabId);
      if (!root) return;
      const current = get().tabs[tabId];
      if (!force && current?.root === root) return;
      const generation = (generations.get(tabId) ?? 0) + 1;
      generations.set(tabId, generation);
      update(tabId, (s) => ({
        root,
        loading: true,
        // Another workspace in the tab: the old lists go.
        ...(s.root !== root ? { packages: [], custom: [] } : {}),
      }));
      // Each list on its own: an unreadable tasks.json does not hide the npm scripts.
      const [packages, custom] = await Promise.allSettled([
        backend.discoverTasks(root),
        backend.readCustomTasks(root),
      ]);
      if (generations.get(tabId) !== generation) return;
      update(tabId, (s) => ({
        loading: false,
        packages: packages.status === 'fulfilled' ? packages.value : s.packages,
        custom: custom.status === 'fulfilled' ? custom.value : s.custom,
        error:
          packages.status === 'rejected'
            ? packages.reason
            : custom.status === 'rejected'
              ? custom.reason
              : null,
      }));
    },
    async saveCustom(tabId, tasks) {
      const root = rootOf(tabId);
      if (!root) return false;
      try {
        await backend.writeCustomTasks(root, tasks);
        update(tabId, () => ({ custom: tasks }));
        return true;
      } catch (error) {
        notify.error(t('tasks.saveFailed'), error);
        return false;
      }
    },
    runScript(tabId, pkg, script) {
      const root = rootOf(tabId);
      if (!root) return;
      const spec = scriptSpec(root, pkg, script);
      const label = pkg.dir ? `${script} · ${pkg.name ?? pkg.dir}` : script;
      void start(tabId, scriptKey(pkg, script), label, spec);
    },
    runCustom(tabId, task) {
      const root = rootOf(tabId);
      if (!root) return;
      void start(tabId, customKey(task), task.name, customSpec(root, task));
    },
  };
});

async function start(
  tabId: string,
  key: string,
  label: string,
  spec: ReturnType<typeof customSpec>,
) {
  const error = await useOutput.getState().run({
    tabId,
    key,
    kind: 'task',
    label,
    cwd: spec.cwd,
    start: () => backend.startProcess(tabId, spec),
  });
  if (error) notify.error(t('output.startFailed', { name: label }), error);
}

/** Tasks of a tab (React tip: a narrow selector, a stable empty value). */
export const useTabTasks = (tabId: string) => useTasks((s) => s.tabs[tabId] ?? EMPTY);

// A package.json or the custom tasks changed on disk: the lists of that tab are read again.
onFilesChanged((tabId, _root, files) => {
  if (!useTasks.getState().tabs[tabId]?.root) return;
  if (
    files === null ||
    files.some(
      (f) => f === 'package.json' || f.endsWith('/package.json') || f === '.baku/tasks.json',
    )
  )
    void useTasks.getState().load(tabId, true);
});

// A closed tab forgets its tasks (its processes are stopped by store/output.ts).
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((tab) => tab.id));
  const tabs = useTasks.getState().tabs;
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  for (const id of Object.keys(tabs)) if (!open.has(id)) generations.delete(id);
  useTasks.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});

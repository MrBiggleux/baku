// Tasks of each main tab (issue #22): the scripts of the package.json files and the custom tasks
// of the workspace (`.baku/tasks.json`). The package.json files of the attached folders (issue
// #38: the Angular or React front-end next to the API) are found too, their paths as locations
// (`@<id>/…`). Loaded when the Tasks panel first shows a tab, again
// when one of those files changes on disk; the runs themselves are output channels
// (store/output.ts).
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { displayPath, locate, workspaceRoots } from '../lib/locations';
import { toDiagnostic, type Diagnostic } from '../lib/diagnostics';
import { cargoGroups, cmakeGroups, type NativeGroup, type NativeTask } from '../lib/nativeTasks';
import { isWindows } from '../lib/shortcuts';
import { customKey, customSpec, scriptKey, scriptSpec } from '../lib/tasks';
import type { CustomTask, PackageTasks } from '../lib/types';
import { reportBuild } from './build';
import { onFilesChanged } from './fsWatch';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface TabTasks {
  /** Roots the lists belong to: the workspace root, then the attached folders, one per line. */
  root: string | null;
  packages: readonly PackageTasks[];
  custom: readonly CustomTask[];
  /** Cargo workspaces and CMake projects (ADR 0021). */
  native: readonly NativeGroup[];
  /** `Cargo.toml` files that could not be read (no cargo on the machine). */
  nativeError: unknown;
  loading: boolean;
  error: unknown;
}

const EMPTY: TabTasks = {
  root: null,
  packages: [],
  custom: [],
  native: [],
  nativeError: null,
  loading: false,
  error: null,
};

interface TasksState {
  tabs: Record<string, TabTasks>;
  /** Lists the tasks of a tab's workspace once (again with `force`: refresh, files changed). */
  load(tabId: string, force?: boolean): Promise<void>;
  /** Saves the custom tasks of a tab's workspace. */
  saveCustom(tabId: string, tasks: CustomTask[]): Promise<boolean>;
  runScript(tabId: string, pkg: PackageTasks, script: string): void;
  runCustom(tabId: string, task: CustomTask): void;
  /** A cargo or CMake task: a build whose diagnostics go to the Error List. */
  runNative(tabId: string, task: NativeTask): void;
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;
const rootOf = (tabId: string) => workspaceOf(tabId)?.root ?? null;

/**
 * Scripts of every root of a workspace, the workspace root first; an unreadable attached
 * folder (moved, deleted) is skipped, the workspace root's failure is the error.
 */
async function discoverAll(workspace: NonNullable<ReturnType<typeof workspaceOf>>) {
  const roots = workspaceRoots(workspace);
  const found = await Promise.allSettled(roots.map((r) => backend.discoverTasks(r.root)));
  const [main] = found;
  if (main.status === 'rejected') throw main.reason;
  return found.flatMap((result, i) => {
    if (result.status === 'rejected') return [];
    const { prefix } = roots[i];
    if (!prefix) return result.value;
    return result.value.map((pkg) => ({
      ...pkg,
      path: prefix + pkg.path,
      dir: pkg.dir ? prefix + pkg.dir : prefix.slice(0, -1),
    }));
  });
}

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
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      const root = workspaceRoots(workspace)
        .map((r) => r.root)
        .join('\n');
      const current = get().tabs[tabId];
      if (!force && current?.root === root) return;
      const generation = (generations.get(tabId) ?? 0) + 1;
      generations.set(tabId, generation);
      update(tabId, (s) => ({
        root,
        loading: true,
        // Another workspace in the tab: the old lists go.
        ...(s.root !== root ? { packages: [], custom: [], native: [] } : {}),
      }));
      // Each list on its own: an unreadable tasks.json does not hide the npm scripts.
      const [packages, custom, native] = await Promise.allSettled([
        discoverAll(workspace),
        backend.readCustomTasks(workspace.root),
        backend.nativeProjects(workspace.root),
      ]);
      if (generations.get(tabId) !== generation) return;
      update(tabId, (s) => ({
        loading: false,
        packages: packages.status === 'fulfilled' ? packages.value : s.packages,
        custom: custom.status === 'fulfilled' ? custom.value : s.custom,
        native:
          native.status === 'fulfilled'
            ? [
                ...cargoGroups(workspace.root, native.value.cargo),
                ...cmakeGroups(workspace.root, native.value.cmake, isWindows),
              ]
            : s.native,
        nativeError: native.status === 'fulfilled' ? (native.value.cargoError ?? null) : null,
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
      // An attached folder's package.json runs in that folder.
      const { root: base, path: dir } = locate(root, pkg.dir);
      const spec = scriptSpec(base, { ...pkg, dir }, script);
      const label = pkg.dir ? `${script} · ${pkg.name ?? displayPath(pkg.dir)}` : script;
      void start(tabId, scriptKey(pkg, script), label, spec);
    },
    runCustom(tabId, task) {
      const root = rootOf(tabId);
      if (!root) return;
      void start(tabId, customKey(task), task.name, customSpec(root, task));
    },
    runNative(tabId, task) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      const seen = new Set<string>();
      const diagnostics: Diagnostic[] = [];
      reportBuild(tabId, { diagnostics: [], result: null });
      void useOutput
        .getState()
        .run({
          tabId,
          key: task.key,
          kind: 'build',
          label: task.name,
          cwd: task.spec.cwd,
          start: () => backend.startProcess(tabId, task.spec),
          onEntries(entries) {
            for (const entry of entries) {
              // gcc gives errors no code (warnings have their `-W` flag): the severity stands in.
              const coded =
                entry.file && entry.level
                  ? { ...entry, code: entry.code ?? entry.level.toLowerCase() }
                  : entry;
              const diagnostic = toDiagnostic(
                coded,
                workspace.root,
                task.spec.cwd,
                workspace.attached,
              );
              if (diagnostic && !seen.has(diagnostic.key)) {
                seen.add(diagnostic.key);
                diagnostics.push(diagnostic);
              }
            }
            reportBuild(tabId, { diagnostics: [...diagnostics] });
          },
        })
        .then((error) => {
          if (error) notify.error(t('output.startFailed', { name: task.name }), error);
        });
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
      (f) =>
        f === '.baku/tasks.json' ||
        /(^|\/)(package\.json|Cargo\.toml|CMakeLists\.txt|CMake(User)?Presets\.json)$/.test(f),
    )
  )
    void useTasks.getState().load(tabId, true);
});

// A closed tab forgets its tasks (its processes are stopped by store/output.ts); a folder
// attached or detached lists the tasks again.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((tab) => tab.id));
  const tabs = useTasks.getState().tabs;
  for (const tab of state.tabs) {
    const known = tabs[tab.id]?.root;
    if (!known || !tab.workspace) continue;
    const roots = workspaceRoots(tab.workspace)
      .map((r) => r.root)
      .join('\n');
    if (roots !== known) void useTasks.getState().load(tab.id);
  }
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  for (const id of Object.keys(tabs)) if (!open.has(id)) generations.delete(id);
  useTasks.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});

// npm package manager (modelled on the NuGet manager, store/nuget.ts): the package.json files of
// the workspace, the package manager each one uses (npm, pnpm, Yarn, Bun: lib/npm/packages.ts),
// its dependencies with the versions installed in node_modules and the registry's latest, the
// registry's search and package details (`baku_core::npm`), and install / update / remove run
// with that manager in the Output panel, the lists read again when it ends.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import {
  addCommand,
  dependenciesOf,
  detectManager,
  removeCommand,
  type Dependency,
  type DependencyKind,
  type NodeManager,
} from '../lib/npm/packages';
import { joinPath } from '../lib/tasks';
import type { NpmPackage } from '../lib/types';
import { useLayout } from './layout';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface NpmProject {
  /** package.json, relative to the workspace root. */
  path: string;
  /** Its `name`, else its folder. */
  name: string;
}

export interface NpmProjectState {
  manager: NodeManager;
  dependencies: Dependency[];
  /** Versions in node_modules, by package. */
  installed: Record<string, string>;
  /** The registry's latest, by package (once read). */
  latest: Record<string, string> | null;
}

interface NpmState {
  /** The window: its tab, or `null` when closed. */
  window: { tabId: string } | null;
  projects: NpmProject[] | null;
  selected: string | null;
  project: NpmProjectState | null;
  loading: boolean;
  /** Package details, by name (read once per window). */
  details: Record<string, NpmPackage>;
  open(tabId: string, packageJson?: string): Promise<void>;
  close(): void;
  select(path: string): Promise<void>;
  /** Reads the selected project again (after an install). */
  reload(): Promise<void>;
  checkUpdates(): Promise<void>;
  detailsOf(name: string): Promise<NpmPackage | null>;
  add(specs: string[], kind: DependencyKind): Promise<void>;
  remove(names: string[]): Promise<void>;
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

export const useNpm = create<NpmState>()((set, get) => {
  const tabOf = () => get().window?.tabId ?? null;

  async function readProject(tabId: string, path: string): Promise<NpmProjectState> {
    const workspace = workspaceOf(tabId)!;
    const json = await backend
      .readFile(workspace.root, path)
      .then((f) => JSON.parse(f.text) as Record<string, unknown>)
      .catch(() => null);
    const folder = folderOf(path);
    const locks = await Promise.all(
      ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json'].map((name) =>
        backend
          .findFiles([workspace.root], name, 20)
          .then((r) =>
            r.matches
              .map((m) => m.path)
              .filter(
                (p) =>
                  p.endsWith(name) &&
                  (folder + '/').startsWith(folderOf(p) ? `${folderOf(p)}/` : ''),
              ),
          )
          .catch(() => [] as string[]),
      ),
    );
    const dependencies = dependenciesOf(json);
    const installed: Record<string, string> = {};
    await Promise.all(
      dependencies.map(async (d) => {
        const file = joinPath(folder, `node_modules/${d.name}/package.json`).replace(/^\//, '');
        const version = await backend
          .readFile(workspace.root, file)
          .then((f) => (JSON.parse(f.text) as { version?: string }).version)
          .catch(() => undefined);
        if (version) installed[d.name] = version;
      }),
    );
    return {
      manager: detectManager(json as { packageManager?: string } | null, locks.flat()),
      dependencies,
      installed,
      latest: null,
    };
  }

  async function runCommand(args: string[], label: string) {
    const tabId = tabOf();
    const selected = get().selected;
    const workspace = tabId ? workspaceOf(tabId) : null;
    const project = get().project;
    if (!tabId || !workspace || selected === null || !project) return;
    const cwd = joinPath(workspace.root, folderOf(selected)).replace(/[\\/]$/, '');
    useLayout.getState().show('output');
    await useOutput.getState().run({
      tabId,
      key: `npm:${selected}`,
      kind: 'task',
      label,
      cwd,
      start: () =>
        backend.startProcess(tabId, {
          program: project.manager,
          args,
          cwd,
          env: { FORCE_COLOR: '1' },
          profile: 'npm',
        }),
      onExit: (exit) => {
        if (exit?.code === 0) notify.success(label);
        void get().reload();
      },
    });
  }

  return {
    window: null,
    projects: null,
    selected: null,
    project: null,
    loading: false,
    details: {},

    async open(tabId, packageJson) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      set({ window: { tabId }, loading: true, details: {} });
      const found = await backend
        .findFiles([workspace.root], 'package.json', 200)
        .then((r) =>
          r.matches
            .map((m) => m.path)
            .filter((p) => p.split('/').pop() === 'package.json' && !p.includes('node_modules/')),
        )
        .catch(() => [] as string[]);
      found.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
      const projects = await Promise.all(
        found.map(async (path) => {
          const name = await backend
            .readFile(workspace.root, path)
            .then((f) => (JSON.parse(f.text) as { name?: string }).name)
            .catch(() => undefined);
          return { path, name: name ?? (folderOf(path).split('/').pop() || path) };
        }),
      );
      set({ projects });
      const chosen = packageJson && found.includes(packageJson) ? packageJson : (found[0] ?? null);
      if (chosen) await get().select(chosen);
      else set({ loading: false, selected: null, project: null });
    },

    close: () => set({ window: null }),

    async select(path) {
      const tabId = tabOf();
      if (!tabId) return;
      set({ selected: path, loading: true });
      const project = await readProject(tabId, path);
      if (get().selected === path) set({ project, loading: false });
      void get().checkUpdates();
    },

    async reload() {
      const tabId = tabOf();
      const path = get().selected;
      if (!tabId || path === null) return;
      const latest = get().project?.latest ?? null;
      const project = await readProject(tabId, path);
      if (get().selected === path) set({ project: { ...project, latest } });
    },

    async checkUpdates() {
      const tabId = tabOf();
      const workspace = tabId ? workspaceOf(tabId) : null;
      const project = get().project;
      const path = get().selected;
      if (!workspace || !project || path === null) return;
      const names = [...new Set(project.dependencies.map((d) => d.name))];
      const latest = await backend
        .npmLatest(joinPath(workspace.root, folderOf(path)), names)
        .catch(() => ({}));
      if (get().selected === path)
        set((s) => (s.project ? { project: { ...s.project, latest } } : s));
    },

    async detailsOf(name) {
      const known = get().details[name];
      if (known) return known;
      const tabId = tabOf();
      const workspace = tabId ? workspaceOf(tabId) : null;
      const path = get().selected;
      if (!workspace) return null;
      try {
        const found = await backend.npmPackage(
          joinPath(workspace.root, folderOf(path ?? '')),
          name,
        );
        set((s) => ({ details: { ...s.details, [name]: found } }));
        return found;
      } catch {
        // Not in the registry (a private package without its token, a typo): the details say so.
        return null;
      }
    },

    add: (specs, kind) => {
      const manager = get().project?.manager ?? 'npm';
      return runCommand(
        addCommand(manager, specs, kind),
        t('npm.channel.add', { packages: specs.join(', ') }),
      );
    },

    remove: (names) => {
      const manager = get().project?.manager ?? 'npm';
      return runCommand(
        removeCommand(manager, names),
        t('npm.channel.remove', { packages: names.join(', ') }),
      );
    },
  };
});

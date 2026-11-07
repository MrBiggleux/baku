// NuGet package manager (issue #35): its window (which tab, scope and view), and per main tab
// the installed packages of the projects (read by the workspace host), the versions and states
// of those packages on the feeds (one batched request, cached), the sources of nuget.config,
// and the edits with their restore in the Output panel. The window's chunk is loaded on its
// first opening (App.tsx, `React.lazy`).
import { create } from 'zustand';
import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import {
  absoluteProject,
  metadataRequests,
  projectFrameworks,
  relativeProject,
} from '../lib/nuget/packages';
import { newRequestId } from '../lib/nuget/search';
import type {
  NugetMethod,
  NugetMethods,
  NugetOperation,
  NugetPackageMetadata,
  NugetProject,
  NugetSources,
} from '../lib/nuget/types';
import type { Workspace } from '../lib/types';
import { useAiSettings } from './aiSettings';
import { evaluableProjects, useDotnet } from './dotnet';
import { useOutput } from './output';
import { errorText, notify } from './toasts';
import { useWorkspace } from './workspace';

export type NugetView = 'browse' | 'installed' | 'updates' | 'consolidate';

/** What the window shows: the solution (`project` absent) or one project (relative path). */
export interface NugetTarget {
  tabId: string;
  project?: string;
  view: NugetView;
  /** Package selected when the window opens (explorer: "manage"). */
  packageId?: string;
}

export interface NugetTabState {
  projects: NugetProject[] | null;
  loading: boolean;
  error: unknown;
  /** By lower-case id. */
  metadata: Readonly<Record<string, NugetPackageMetadata>>;
  metadataLoading: boolean;
  sources: NugetSources | null;
  /** An edit or a restore is running. */
  busy: boolean;
}

const initial = (): NugetTabState => ({
  projects: null,
  loading: false,
  error: null,
  metadata: {},
  metadataLoading: false,
  sources: null,
  busy: false,
});

/** The tab's workspace, and what the host needs to know of it. */
export function nugetContext(tabId: string) {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || workspace.kind === 'folder') return null;
  const solution =
    workspace.kind === 'sln' || workspace.kind === 'slnx' ? workspace.path : undefined;
  return { workspace, root: workspace.root, solution };
}

/** A `nuget/*` call of the tab's host. */
export function nugetCall<M extends NugetMethod>(
  tabId: string,
  workspace: Workspace,
  method: M,
  params: NugetMethods[M]['params'],
  requestId = newRequestId(),
): Promise<NugetMethods[M]['result']> {
  return backend.nugetCall(tabId, workspace.path, method, params, requestId);
}

/** Message of a failure: what the host said (a feed, a project file), else the engine's text. */
export function nugetErrorText(error: unknown): string {
  if (
    isEngineError(error) &&
    error.code === 'dotnet-host-failed' &&
    error.subject?.startsWith('nuget/') &&
    error.detail
  )
    return error.detail;
  return errorText(error);
}

/** Absolute paths of the evaluable projects of a workspace. */
const projectPaths = (workspace: Workspace) =>
  evaluableProjects(workspace.solution.nodes).map((p) => absoluteProject(workspace.root, p));

/** Where the packages of a tab live: its workspace and root (and solution, for NuGet). */
export interface PackageContext {
  workspace: Workspace;
  root: string;
  solution?: string;
}

/**
 * An ecosystem of the package manager window: NuGet through the workspace host, or npm (and
 * pnpm, Yarn, Bun) through the registry (store/npmPackages.ts). The window and its store are
 * the same; the adapter answers the `nuget/*` methods in the shapes of lib/nuget/types.ts.
 */
export interface PackageAdapter {
  ecosystem: 'nuget' | 'npm';
  context(tabId: string): PackageContext | null;
  call<M extends NugetMethod>(
    tabId: string,
    context: PackageContext,
    method: M,
    params: NugetMethods[M]['params'],
    requestId: number,
  ): Promise<NugetMethods[M]['result']>;
  cancel(requestId: number): void;
  /** The project files the window lists (absolute). */
  projectPaths(context: PackageContext): Promise<string[]> | string[];
  /** Restores (installs) the packages of projects, in the Output panel. */
  restore(tabId: string, context: PackageContext, projects: NugetProject[]): Promise<void>;
  /** After an edit: what else reads the projects again (the explorer's evaluation). */
  afterEdit?(tabId: string, context: PackageContext): void;
}

const nugetAdapter: PackageAdapter = {
  ecosystem: 'nuget',
  context: nugetContext,
  call: (tabId, context, method, params, requestId) =>
    nugetCall(tabId, context.workspace, method, params, requestId),
  cancel: (requestId) => void backend.nugetCancel(requestId).catch(() => {}),
  projectPaths: (context) => projectPaths(context.workspace),
  async restore(tabId, context, projects) {
    const legacy = projects.filter((p) => p.style === 'packagesConfig');
    const modern = projects.filter((p) => p.style !== 'packagesConfig');
    const runs: { kind: 'dotnet' | 'packages-config'; paths: string[] }[] = [];
    if (modern.length || !projects.length)
      runs.push({
        kind: 'dotnet',
        paths: context.solution ? [] : modern.map((p) => relativeProject(context.root, p.path)),
      });
    if (legacy.length)
      runs.push({
        kind: 'packages-config',
        paths: legacy.map((p) => relativeProject(context.root, p.path)),
      });
    for (const run of runs) {
      const key = run.kind === 'dotnet' ? 'nuget-restore' : 'nuget-restore-packages-config';
      const failure = await useOutput.getState().run({
        tabId,
        key,
        kind: 'task',
        label:
          run.kind === 'dotnet' ? t('nuget.restore.channel') : t('nuget.restore.channelConfig'),
        cwd: context.root,
        start: () => backend.nugetRestore(tabId, context.workspace.path, run.kind, run.paths),
        onExit: (exit) => {
          if (exit && exit.code !== 0 && !exit.killed) restoreFailed();
        },
      });
      if (failure) notify.error(t('nuget.restore.startFailed'), failure);
    }
  },
  afterEdit: (tabId, context) => useDotnet.getState().evaluate(tabId, context.workspace, true),
};

/** A failed restore: the notification offers the AI's explanation when it is on. */
export function restoreFailed() {
  notify.event('error', t('nuget.restore.failed'), {
    toast: true,
    action: useAiSettings.getState().enabled
      ? { label: t('ui.notifications.actions.explain'), command: 'ai.output' }
      : { label: t('ui.notifications.actions.output'), panel: 'output' },
  });
}

export interface NugetState {
  /** The ecosystem of this store (its adapter's). */
  ecosystem: PackageAdapter['ecosystem'];
  /** The tab's context, for the window's own requests. */
  context(tabId: string): PackageContext | null;
  /** A `nuget/*` request of the tab, answered by the adapter. */
  call<M extends NugetMethod>(
    tabId: string,
    method: M,
    params: NugetMethods[M]['params'],
    requestId?: number,
  ): Promise<NugetMethods[M]['result']>;
  cancel(requestId: number): void;
  window: NugetTarget | null;
  /** Opened once: the chunk is loaded and stays mounted. */
  loaded: boolean;
  /** Prereleases in searches, versions and updates (kept for the session). */
  prerelease: boolean;
  /** Source of the searches: a name, or '' for every enabled source. */
  source: string;
  tabs: Record<string, NugetTabState>;
  open(target: NugetTarget): void;
  close(): void;
  setView(view: NugetView): void;
  setScope(project: string | undefined): void;
  setPrerelease(on: boolean): void;
  setSource(source: string): void;
  of(tabId: string): NugetTabState;
  /** Installed packages and sources of the tab (again with `force`), then their metadata. */
  load(tabId: string, force?: boolean): Promise<void>;
  /** Versions and states of the installed packages, one request for all of them. */
  loadMetadata(tabId: string, force?: boolean): Promise<void>;
  /**
   * Explorer badges: metadata of the packages the evaluations show, asked once per tab (a
   * short delay groups the rows that mount together).
   */
  wantBadges(tabId: string): void;
  /** Applies operations (install, update, uninstall), then restores; true when written. */
  apply(tabId: string, operations: NugetOperation[]): Promise<boolean>;
  /** Restores the packages of the tab's projects (Output panel). */
  restore(tabId: string, projects?: NugetProject[]): Promise<void>;
}

const badgeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const badgesAsked = new Set<string>();

/** A package manager store for an ecosystem (the same window shows either). */
export function createPackageStore(adapter: PackageAdapter) {
  const store = create<NugetState>()((set, get) => {
    const update = (tabId: string, patch: (s: NugetTabState) => Partial<NugetTabState>) =>
      set((state) => {
        if (!useWorkspace.getState().tabs.some((t) => t.id === tabId)) return state;
        const current = state.tabs[tabId] ?? initial();
        return { tabs: { ...state.tabs, [tabId]: { ...current, ...patch(current) } } };
      });

    const call = <M extends NugetMethod>(
      tabId: string,
      context: PackageContext,
      method: M,
      params: NugetMethods[M]['params'],
      requestId = newRequestId(),
    ) => adapter.call(tabId, context, method, params, requestId);

    async function fetchMetadata(tabId: string, requests: { id: string; versions?: string[] }[]) {
      const context = adapter.context(tabId);
      if (!context || !requests.length) return;
      update(tabId, () => ({ metadataLoading: true }));
      try {
        const result = await call(tabId, context, 'nuget/metadata', {
          root: context.root,
          packages: requests,
          targetFrameworks: projectFrameworks(get().of(tabId).projects ?? []),
        });
        update(tabId, (s) => ({
          metadataLoading: false,
          metadata: {
            ...s.metadata,
            ...Object.fromEntries(result.packages.map((p) => [p.id.toLowerCase(), p])),
          },
        }));
      } catch {
        // Offline, no SDK: the badges and updates stay unknown (the window says why on its own).
        update(tabId, () => ({ metadataLoading: false }));
      }
    }

    return {
      ecosystem: adapter.ecosystem,
      context: (tabId) => adapter.context(tabId),
      call(tabId, method, params, requestId) {
        const context = adapter.context(tabId);
        if (!context) return Promise.reject({ code: 'not-found', subject: tabId });
        return call(tabId, context, method, params, requestId);
      },
      cancel: (requestId) => adapter.cancel(requestId),
      window: null,
      loaded: false,
      prerelease: false,
      source: '',
      tabs: {},
      open(target) {
        set({ window: target, loaded: true });
        void get().load(target.tabId);
      },
      close: () => set({ window: null }),
      setView: (view) => set((s) => (s.window ? { window: { ...s.window, view } } : s)),
      setScope: (project) => set((s) => (s.window ? { window: { ...s.window, project } } : s)),
      setPrerelease: (prerelease) => set({ prerelease }),
      setSource: (source) => set({ source }),
      of: (tabId) => get().tabs[tabId] ?? initial(),

      async load(tabId, force) {
        const context = adapter.context(tabId);
        const state = get().of(tabId);
        if (!context || state.loading || (state.projects && !force)) return;
        update(tabId, () => ({ loading: true, error: null }));
        try {
          const [sources, result] = await Promise.all([
            state.sources && !force
              ? Promise.resolve(state.sources)
              : call(tabId, context, 'nuget/sources', { root: context.root }),
            Promise.resolve(adapter.projectPaths(context)).then((projects) =>
              call(tabId, context, 'nuget/projects', { projects, solutionPath: context.solution }),
            ),
          ]);
          update(tabId, () => ({ loading: false, sources, projects: result.projects }));
          await get().loadMetadata(tabId, force);
        } catch (error) {
          update(tabId, () => ({ loading: false, error }));
        }
      },

      async loadMetadata(tabId, force) {
        const { projects, metadata } = get().of(tabId);
        if (!projects) return;
        if (force) {
          const context = adapter.context(tabId);
          if (context) await call(tabId, context, 'nuget/clearCache', {}).catch(() => {});
        }
        const frameworks = projectFrameworks(projects);
        const requests = metadataRequests(projects).filter((r) => {
          const known = metadata[r.id.toLowerCase()];
          // Known, with the states of every installed version and the latest version of every
          // framework: nothing to ask.
          return (
            force ||
            !known ||
            r.versions.some((v) => !known.states.some((s) => s.version === v)) ||
            frameworks.some((f) => !known.frameworks?.some((x) => x.targetFramework === f))
          );
        });
        await fetchMetadata(tabId, requests);
      },

      wantBadges(tabId) {
        if (badgesAsked.has(tabId) || badgeTimers.has(tabId)) return;
        badgeTimers.set(
          tabId,
          setTimeout(() => {
            badgeTimers.delete(tabId);
            badgesAsked.add(tabId);
            const evaluated = Object.values(useDotnet.getState().tabs[tabId]?.projects ?? {});
            const versions = new Map<string, Set<string>>();
            for (const project of evaluated)
              for (const p of project.packageReferences) {
                if (p.implicit) continue;
                const set = versions.get(p.name) ?? new Set<string>();
                if (p.version) set.add(p.version);
                versions.set(p.name, set);
              }
            const known = get().of(tabId).metadata;
            void fetchMetadata(
              tabId,
              [...versions]
                .filter(([id]) => !known[id.toLowerCase()])
                .map(([id, set]) => ({ id, versions: [...set] })),
            );
          }, 800),
        );
      },

      async apply(tabId, operations) {
        const context = adapter.context(tabId);
        if (!context || !operations.length || get().of(tabId).busy) return false;
        update(tabId, () => ({ busy: true }));
        const ids = [...new Set(operations.map((o) => o.id))].join(', ');
        try {
          const result = await call(tabId, context, 'nuget/edit', {
            operations,
            solutionPath: context.solution,
          });
          const notes = result.notes
            .filter((n) => n.code !== 'already-installed')
            .map((n) =>
              t(`nuget.notes.${n.code}`, {
                id: n.id,
                project: relativeProject(context.root, n.project),
                detail: n.detail ? relativeProject(context.root, n.detail) : '',
              }),
            );
          if (result.written.length)
            notify.success(
              t('nuget.applied', { packages: ids, count: String(result.written.length) }),
              notes.join('\n') || undefined,
              { source: context.workspace.name },
            );
          else if (notes.length)
            notify.warning(t('nuget.nothingWritten', { packages: ids }), notes.join('\n'));
          update(tabId, () => ({ busy: false }));
          // The explorer and this window read the projects again.
          adapter.afterEdit?.(tabId, context);
          await get().load(tabId, true);
          if (result.restore.length) {
            const restored = get()
              .of(tabId)
              .projects?.filter((p) => result.restore.includes(p.path));
            await get().restore(tabId, restored);
          }
          return result.written.length > 0;
        } catch (error) {
          update(tabId, () => ({ busy: false }));
          notify.error(t('nuget.applyFailed', { packages: ids }), nugetErrorText(error));
          return false;
        }
      },

      async restore(tabId, chosen) {
        const context = adapter.context(tabId);
        if (!context) return;
        await adapter.restore(tabId, context, chosen ?? get().of(tabId).projects ?? []);
      },
    };
  });

  // A closed tab forgets its packages.
  useWorkspace.subscribe((state) => {
    const open = new Set(state.tabs.map((tab) => tab.id));
    const { tabs, window } = store.getState();
    const closed = Object.keys(tabs).filter((id) => !open.has(id));
    for (const id of [...badgesAsked]) if (!open.has(id)) badgesAsked.delete(id);
    if (!closed.length && (!window || open.has(window.tabId))) return;
    store.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
      window: window && open.has(window.tabId) ? window : null,
    });
  });
  return store;
}

export type PackageStore = ReturnType<typeof createPackageStore>;

export const useNuget = createPackageStore(nugetAdapter);

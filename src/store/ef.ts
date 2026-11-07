// Entity Framework manager of each main tab (ADR 0018, P2-M2): the projects and contexts of the
// workspace (`ef_discover`, files only), the models read by the probe after a build of the
// startup project through the usual build path (`useBuild`), `.edmx` files read as models, the
// migrations of each context, and the EF commands (`dotnet ef` / `ef6`) run in the "ef" Output
// channel. Only this store is on the start-up path (palette commands); the panel, the document
// view and the dialogs load on first use.
import { create } from 'zustand';
import { isEngineError, t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import { buildConfiguration, programOf } from '../lib/debug/launch';
import { contextKey, defaultStartup, efDocumentPath, toolVersionFor } from '../lib/ef/documents';
import type {
  EfDiagramPositions,
  EfDiscovery,
  EfMigration,
  EfModel,
  EfOperation,
  EfProject,
  EfTarget,
} from '../lib/ef/types';
import { joinPath } from '../lib/tasks';
import type { Workspace } from '../lib/types';
import { configurationOf, useBuild } from './build';
import { useDiagrams } from './diagrams';
import { evaluableProjects, useDotnet } from './dotnet';
import { useEditors } from './editors';
import { useLayout } from './layout';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** Output channel of the EF commands (one per tab). */
export const EF_CHANNEL = 'ef';

/** The model of a context, as the probe read it (or why it could not). */
export interface ContextModel {
  project: string;
  context: string;
  fullName?: string;
  provider?: string;
  efVersion?: string;
  runtime?: string;
  model?: EfModel;
  /** The context could not be created or read (its exception). */
  error?: string;
  messages: readonly { level: string; text: string }[];
  readAt: number;
  /** Inside the probe, and the whole run (process start included). */
  durationMs: number;
  totalMs: number;
}

/** Reading the models of a project: build, then probe; or why it failed. */
export type ProbeState =
  | { status: 'building' | 'probing' }
  | { status: 'failed'; stage: 'build' | 'probe'; error: unknown };

export interface MigrationsState {
  list: readonly EfMigration[] | null;
  loading: boolean;
  error: unknown;
}

export interface EdmxState {
  model?: EfModel;
  error?: unknown;
  loading: boolean;
}

/** A dialog of the EF manager (EfDialogs.tsx). */
export type EfDialog =
  | { kind: 'add-migration'; project: string; context: string }
  | { kind: 'script'; project: string; context: string }
  | { kind: 'scaffold'; project: string }
  | { kind: 'install-tool'; project: string };

export type EfView = 'model' | 'diagram';

export interface TabEf {
  discovery: EfDiscovery | null;
  loading: boolean;
  error: unknown;
  /** Startup project chosen for a project of contexts (relative paths). */
  startups: Readonly<Record<string, string>>;
  probes: Readonly<Record<string, ProbeState>>;
  /** By `contextKey(project, context)`. */
  models: Readonly<Record<string, ContextModel>>;
  migrations: Readonly<Record<string, MigrationsState>>;
  /** By `.edmx` path. */
  edmx: Readonly<Record<string, EdmxState>>;
  /** Label of the EF command running in the Output channel. */
  running: string | null;
}

const EMPTY: TabEf = {
  discovery: null,
  loading: false,
  error: null,
  startups: {},
  probes: {},
  models: {},
  migrations: {},
  edmx: {},
  running: null,
};

const workspaceOf = (tabId: string): Workspace | null =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Builds a project of a tab through the usual build path, and waits for its end. */
async function buildAndWait(tabId: string, project: string): Promise<boolean> {
  await useBuild.getState().build(tabId, 'build', project);
  return new Promise((resolve) => {
    let stop: () => void = () => {};
    const check = () => {
      const build = useBuild.getState().tabs[tabId];
      if (build?.running) return;
      stop();
      resolve(build?.result?.status === 'succeeded');
    };
    stop = useBuild.subscribe(check);
    check();
  });
}

/** The built assembly of a project (`TargetPath`), from its MSBuild evaluation when known. */
/** The built assembly of a project of the tab (the scratches' application, store/scratch.ts). */
export async function projectAssembly(tabId: string, project: string): Promise<string> {
  const workspace = workspaceOf(tabId);
  return workspace ? (await assemblyOf(tabId, workspace, project)).path : '';
}

async function assemblyOf(tabId: string, workspace: Workspace, project: string) {
  const configuration = buildConfiguration(
    configurationOf(useBuild.getState().tabs[tabId], workspace),
  );
  let evaluation = useDotnet.getState().tabs[tabId]?.projects[project];
  if (!evaluation?.targetPath && workspace.kind !== 'folder')
    evaluation =
      (
        await backend
          .evaluateProjects(tabId, workspace.path, [project], configuration)
          .catch(() => null)
      )?.projects[0] ?? evaluation;
  return {
    configuration,
    path: programOf(joinPath(workspace.root, project), configuration, evaluation) ?? '',
  };
}

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');

interface EfState {
  tabs: Record<string, TabEf>;
  of(tabId: string): TabEf;
  /** Projects, contexts, migrations in the sources, `.edmx` files and the tool. */
  discover(tabId: string, force?: boolean): Promise<void>;
  setStartup(tabId: string, project: string, startup: string): void;
  /** The startup project used for a project of contexts. */
  startupOf(tabId: string, project: string): string | null;
  /** Builds the startup project, then reads the models of the project's contexts. */
  readModels(tabId: string, project: string): Promise<void>;
  /** Opens a context's model as a document (read first when it was not), as a list or diagram. */
  openContext(tabId: string, project: string, context: string, view?: EfView): void;
  /** View of each EF document (`ef:` path): the model as a list, or its diagram. */
  views: Readonly<Record<string, EfView>>;
  setView(path: string, view: EfView): void;
  openEdmx(tabId: string, path: string): void;
  loadEdmx(tabId: string, path: string): Promise<void>;
  loadMigrations(tabId: string, project: string, context: string): Promise<void>;
  /** Runs an EF command in the Output channel; the lists are read again when it ends. */
  run(
    tabId: string,
    project: string,
    context: string | null,
    operation: EfOperation,
  ): Promise<void>;
  /** `database update` after a confirmation naming the server and the database. */
  updateDatabase(
    tabId: string,
    project: string,
    context: string,
    migration?: string,
  ): Promise<void>;
  /** The class diagram of #54 of the entity classes (no build, wrong system). */
  classDiagram(tabId: string, project: string): void;
  dialog: EfDialog | null;
  openDialog(dialog: EfDialog | null): void;
  /** Diagram positions of a context (`.baku/ef/`), saved as the user moves nodes. */
  readPositions(tabId: string, context: string): Promise<EfDiagramPositions | null>;
  writePositions(tabId: string, positions: EfDiagramPositions): Promise<void>;
}

export const useEf = create<EfState>()((set, get) => {
  const update = (tabId: string, change: (s: TabEf) => Partial<TabEf>) =>
    set((s) => {
      if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });
  const projectOf = (tabId: string, path: string): EfProject | undefined =>
    get()
      .of(tabId)
      .discovery?.projects.find((p) => p.path === path);

  /** The target of a command: absolute project files, configuration, EF6 assemblies. */
  async function targetOf(
    tabId: string,
    project: string,
    context: string | null,
  ): Promise<EfTarget | null> {
    const workspace = workspaceOf(tabId);
    const info = projectOf(tabId, project);
    const startup = get().startupOf(tabId, project);
    if (!workspace || !info || !startup) return null;
    const startupInfo = projectOf(tabId, startup);
    const own = await assemblyOf(tabId, workspace, startup);
    const target: EfTarget = {
      root: workspace.root,
      project: joinPath(workspace.root, project),
      startupProject: joinPath(workspace.root, startup),
      context: context ?? undefined,
      configuration: own.configuration,
    };
    if (info.framework === 'ef6')
      target.ef6 = {
        assembly: (await assemblyOf(tabId, workspace, project)).path,
        startupAssembly: own.path,
        version: info.efVersion ?? '',
        netfx: !!startupInfo?.netfx,
      };
    return target;
  }

  return {
    tabs: {},
    dialog: null,
    views: {},
    setView: (path, view) => set((s) => ({ views: { ...s.views, [path]: view } })),
    of: (tabId) => get().tabs[tabId] ?? EMPTY,
    async discover(tabId, force) {
      const workspace = workspaceOf(tabId);
      const state = get().of(tabId);
      if (!workspace || state.loading || (state.discovery && !force)) return;
      update(tabId, () => ({ loading: true, error: null }));
      try {
        const projects = evaluableProjects(workspace.solution.nodes).filter((p) =>
          /\.(cs|vb|fs)proj$/i.test(p),
        );
        const discovery = await backend.efDiscover(workspace.root, projects);
        update(tabId, () => ({ discovery, loading: false }));
      } catch (error) {
        update(tabId, () => ({ loading: false, error }));
      }
    },
    setStartup: (tabId, project, startup) =>
      update(tabId, (s) => ({ startups: { ...s.startups, [project]: startup } })),
    startupOf(tabId, project) {
      const state = get().of(tabId);
      return state.discovery
        ? defaultStartup(state.discovery, project, state.startups[project])
        : null;
    },
    async readModels(tabId, project) {
      const workspace = workspaceOf(tabId);
      const startup = get().startupOf(tabId, project);
      const info = projectOf(tabId, project);
      if (!workspace || !startup || !info) return;
      const busy = get().of(tabId).probes[project];
      if (busy?.status === 'building' || busy?.status === 'probing') return;
      const setProbe = (state: ProbeState | null) =>
        update(tabId, (s) => {
          const probes = { ...s.probes };
          if (state) probes[project] = state;
          else delete probes[project];
          return { probes };
        });
      const startupInfo = projectOf(tabId, startup);
      // An application on the .NET Framework cannot be probed here: said before building.
      if (startupInfo?.netfx) {
        setProbe({
          status: 'failed',
          stage: 'probe',
          error: { code: 'ef-unsupported', subject: startupInfo.name, detail: 'netfx' },
        });
        return;
      }
      setProbe({ status: 'building' });
      if (!(await buildAndWait(tabId, startup))) {
        setProbe({
          status: 'failed',
          stage: 'build',
          error: { code: 'ef-not-built', subject: startupInfo?.name ?? startup },
        });
        return;
      }
      setProbe({ status: 'probing' });
      try {
        const [own, target] = await Promise.all([
          assemblyOf(tabId, workspace, startup),
          assemblyOf(tabId, workspace, project),
        ]);
        const result = await backend.efProbe({
          startupAssembly: own.path,
          assembly: target.path,
          workingDir: folderOf(joinPath(workspace.root, startup)),
        });
        if (result.error && !result.contexts.length)
          throw { code: 'ef-probe-failed', detail: result.error };
        const readAt = Date.now();
        update(tabId, (s) => {
          const models = { ...s.models };
          for (const context of result.contexts)
            models[contextKey(project, context.name)] = {
              project,
              context: context.name,
              fullName: context.fullName,
              provider: context.provider,
              efVersion: result.efVersion,
              runtime: result.runtime,
              model: context.model,
              error: context.error,
              messages: result.messages,
              readAt,
              durationMs: context.durationMs,
              totalMs: result.totalMs,
            };
          return { models };
        });
        setProbe(null);
      } catch (error) {
        setProbe({ status: 'failed', stage: 'probe', error });
      }
    },
    openContext(tabId, project, context, view) {
      const path = efDocumentPath({ kind: 'context', project, context });
      if (view) get().setView(path, view);
      useEditors.getState().open(tabId, path, { pin: true });
      if (!get().of(tabId).models[contextKey(project, context)])
        void get().readModels(tabId, project);
    },
    openEdmx(tabId, path) {
      useEditors.getState().open(tabId, efDocumentPath({ kind: 'edmx', path }), { pin: true });
      if (!get().of(tabId).edmx[path]?.model) void get().loadEdmx(tabId, path);
    },
    async loadEdmx(tabId, path) {
      const workspace = workspaceOf(tabId);
      if (!workspace) return;
      update(tabId, (s) => ({ edmx: { ...s.edmx, [path]: { loading: true } } }));
      try {
        const model = await backend.efEdmxRead(workspace.root, path);
        update(tabId, (s) => ({ edmx: { ...s.edmx, [path]: { model, loading: false } } }));
      } catch (error) {
        update(tabId, (s) => ({ edmx: { ...s.edmx, [path]: { error, loading: false } } }));
      }
    },
    async loadMigrations(tabId, project, context) {
      const key = contextKey(project, context);
      const set = (patch: Partial<MigrationsState>) =>
        update(tabId, (s) => ({
          migrations: {
            ...s.migrations,
            [key]: {
              ...(s.migrations[key] ?? { list: null, loading: false, error: null }),
              ...patch,
            },
          },
        }));
      if (get().of(tabId).migrations[key]?.loading) return;
      set({ loading: true, error: null });
      try {
        const target = await targetOf(tabId, project, context);
        if (!target) throw { code: 'not-found', subject: project };
        set({ list: await backend.efMigrations(target), loading: false });
      } catch (error) {
        set({ loading: false, error });
      }
    },
    async run(tabId, project, context, operation) {
      if (get().of(tabId).running) {
        notify.info(t('ef.busy'));
        return;
      }
      const target = await targetOf(tabId, project, context);
      const workspace = workspaceOf(tabId);
      if (!target || !workspace) return;
      const label = t(`ef.operations.${operation.kind}`);
      update(tabId, () => ({ running: label }));
      const error = await useOutput.getState().run({
        tabId,
        key: EF_CHANNEL,
        kind: 'task',
        label: t('ef.channel', {
          operation: label,
          context: context ?? projectOf(tabId, project)?.name ?? '',
        }),
        cwd: folderOf(target.startupProject),
        start: () => backend.efRun(tabId, target, operation),
        onExit(exit) {
          update(tabId, () => ({ running: null }));
          const ok = !!exit && !exit.killed && exit.code === 0;
          if (exit && !exit.killed)
            notify.event(
              ok ? 'success' : 'error',
              t(ok ? 'ef.succeeded' : 'ef.failed', { operation: label }),
              {
                source: context ?? undefined,
                toast: !ok,
                action: { label: t('ui.notifications.actions.output'), panel: 'output' },
              },
            );
          if (!ok) return;
          // What the command changed: the migrations, the sources, the tool.
          void get().discover(tabId, true);
          if (context && operation.kind !== 'tool-install')
            void get().loadMigrations(tabId, project, context);
          if (operation.kind === 'migrations-script') {
            const relative = operation.output.startsWith(workspace.root)
              ? operation.output
                  .slice(workspace.root.length)
                  .replace(/^[\\/]/, '')
                  .replace(/\\/g, '/')
              : null;
            if (relative) useEditors.getState().open(tabId, relative, { pin: true });
          }
        },
      });
      if (error) {
        update(tabId, () => ({ running: null }));
        if (isEngineError(error) && error.code === 'ef-tool-missing')
          get().openDialog({ kind: 'install-tool', project });
        else notify.error(t('ef.startFailed', { operation: label }), error);
      }
    },
    async updateDatabase(tabId, project, context, migration) {
      const target = await targetOf(tabId, project, context);
      if (!target) return;
      let info;
      try {
        info = await backend.efContextInfo(target);
      } catch (error) {
        if (isEngineError(error) && error.code === 'ef-tool-missing')
          get().openDialog({ kind: 'install-tool', project });
        else notify.error(t('ef.update.infoFailed'), error);
        return;
      }
      // The server and the database, never the connection string (its password).
      const ok = await askConfirm({
        title: t('ef.update.title'),
        message: t(migration ? 'ef.update.messageTo' : 'ef.update.message', {
          context,
          server: info.dataSource || t('ef.update.unknown'),
          database: info.databaseName || t('ef.update.unknown'),
          provider: info.providerName ?? '',
          migration: migration === '0' ? t('ef.update.none') : (migration ?? ''),
        }),
        confirmLabel: t('ef.update.confirm'),
        danger: true,
      });
      if (ok) await get().run(tabId, project, context, { kind: 'database-update', migration });
    },
    classDiagram(tabId, project) {
      const info = projectOf(tabId, project);
      if (!info) return;
      const files = new Set<string>();
      for (const context of info.contexts) {
        files.add(context.file);
        for (const set of context.entitySets) if (set.file) files.add(set.file);
      }
      const paths = [...files];
      if (!paths.length) return;
      useDiagrams.getState().open({
        kind: 'classes',
        tabId,
        scope: { kind: 'files', path: paths[0], paths, title: info.name },
      });
    },
    openDialog: (dialog) => set({ dialog }),
    async readPositions(tabId, context) {
      const workspace = workspaceOf(tabId);
      return workspace ? backend.efDiagramRead(workspace.root, context).catch(() => null) : null;
    },
    async writePositions(tabId, positions) {
      const workspace = workspaceOf(tabId);
      if (workspace)
        await backend
          .efDiagramWrite(workspace.root, positions)
          .catch((error: unknown) => notify.error(t('ef.diagram.saveFailed'), error));
    },
  };
});

/** Shows the EF panel and reads the workspace's projects (palette, menus). */
export function showEfPanel(tabId: string) {
  useLayout.getState().show('ef');
  void useEf.getState().discover(tabId);
}

/** The `dotnet-ef` version to offer for a project (its EF Core version). */
export const offeredToolVersion = (tabId: string, project: string) =>
  toolVersionFor(
    useEf
      .getState()
      .of(tabId)
      .discovery?.projects.find((p) => p.path === project),
  );

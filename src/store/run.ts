// "Run without debugging" of each main tab (issue #73, Ctrl+F5 in Visual Studio): what F5
// would debug (the startup project with its launch profile and framework, or an entry of
// `.baku/launch.json`, every member of a compound one), built first, then started as plain
// processes: one Output channel each (store/output.ts), a process tree that never outlives
// Baku (`process::lifetime`), stopped together from the title bar. A launch profile that opens
// the browser opens it once the server answers; a browser configuration opens its page in the
// system's browser. The startup project gets its chosen argument set (store/argumentSets.ts);
// "Run every argument set" builds it once, then runs it with each set, one after the other.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import {
  compoundOf,
  isBrowser,
  jsConfig,
  membersOf,
  waitsForServer,
} from '../lib/debug/configurations';
import {
  frameworkOf,
  onWindows,
  startupBlocker,
  startupOf,
  startupProjects,
} from '../lib/debug/launch';
import { iisExpressSpec, iisUrlOf, webSiteUrlOf } from '../lib/debug/iisExpress';
import { RUN_CHANNEL, runSpec } from '../lib/debug/run';
import { runName } from '../lib/debug/argumentSets';
import { joinPath, parseArgs } from '../lib/tasks';
import type { ExitInfo, ProcessSpec, Workspace } from '../lib/types';
import { projectArguments, startupArguments, useArgumentSets } from './argumentSets';
import { useBuild } from './build';
import { buildAndWait, dotnetConfig, useDebug } from './debug';
import { useDotnet } from './dotnet';
import { useLaunchConfigs } from './launchConfigs';
import { useOutput } from './output';
import { unloadedOf } from './projectLoad';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** A program of the tab run without debugging. */
export interface RunEntry {
  /** Output channel (`run:<name>`). */
  key: string;
  name: string;
  status: 'building' | 'running';
  /** What was started (a running program): the profiler finds its process by it. */
  program?: string;
  args?: readonly string[];
}

const NO_RUNS: readonly RunEntry[] = [];

export interface RunOptions {
  traceEnv?: (name: string) => Promise<Record<string, string>>;
}

interface RunState {
  tabs: Record<string, readonly RunEntry[]>;
  /**
   * Runs what F5 would debug, without the debugger. `traceEnv`: the startup project is traced
   * (the profiler's requests, ADR 0012): called with its name, it gives the variables added to
   * its environment (IIS Express included).
   */
  run(tabId: string, options?: RunOptions): Promise<void>;
  /**
   * Builds the startup project once, then runs it with each of its argument sets, one after the
   * other (each waits for the previous one to end; stopping ends the series).
   */
  runSets(tabId: string): Promise<void>;
  /** Opens the editor of the startup project's argument sets. */
  editSets(tabId: string): void;
  /** Stops every program the tab runs (and a build started for them, and a series of sets). */
  stop(tabId: string): void;
}

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** A series of argument sets running, by tab: stopping the tab forgets it. */
const series = new Map<string, object>();

export const useRun = create<RunState>()((set, get) => {
  const entries = (tabId: string) => get().tabs[tabId] ?? NO_RUNS;
  const put = (tabId: string, entry: RunEntry) =>
    set((s) => ({
      tabs: {
        ...s.tabs,
        [tabId]: [...(s.tabs[tabId] ?? []).filter((e) => e.key !== entry.key), entry],
      },
    }));
  const drop = (tabId: string, key: string) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: entries(tabId).filter((e) => e.key !== key) } }));
  const alive = (tabId: string, key: string) => entries(tabId).some((e) => e.key === key);

  /**
   * Starts a program in its channel; resolves once started, with `exited`, settled when it ends
   * (`null`: it did not start, or its channel was reused).
   */
  async function start(tabId: string, name: string, spec: ProcessSpec) {
    const key = `${RUN_CHANNEL}:${name}`;
    let ended: (exit: ExitInfo | null) => void = () => {};
    const exited = new Promise<ExitInfo | null>((resolve) => (ended = resolve));
    put(tabId, { key, name, status: 'running', program: spec.program, args: spec.args });
    const error = await useOutput.getState().run({
      tabId,
      key,
      kind: 'task',
      label: t('debug.run.channel', { name }),
      cwd: spec.cwd,
      start: () => backend.startProcess(tabId, spec),
      onExit: (exit) => {
        drop(tabId, key);
        ended(exit);
      },
    });
    if (error) {
      drop(tabId, key);
      ended(null);
      notify.error(t('debug.run.failed'), error);
    }
    return { key, exited };
  }

  /** A page opened in the system's browser once its server answers, while `key` still runs. */
  function openWhenServing(tabId: string, key: string | null, url: string) {
    void backend
      .debugWaitServer(url)
      .then(() => {
        if (!key || alive(tabId, key)) return backend.openUrl(url);
      })
      .catch(() => {});
  }

  /**
   * A .NET project (built), started with a launch profile; `extra.args` replace the profile's.
   * Resolves once started, with what settles when it ends (`null`: nothing started).
   */
  async function runDotnet(
    tabId: string,
    workspace: Workspace,
    project: string,
    name: string,
    profile: string | null | undefined,
    framework: string | null,
    extra: { args?: readonly string[]; env?: Record<string, string> } = {},
  ): Promise<Promise<ExitInfo | null> | null> {
    const dotnet = useDotnet.getState().tabs[tabId]?.status?.dotnetPath ?? 'dotnet';
    const { config, cwd, browser } = await dotnetConfig(
      tabId,
      workspace,
      project,
      profile,
      framework,
    );
    const spec = runSpec(
      {
        ...config,
        ...(extra.args ? { args: [...extra.args] } : {}),
        env: { ...config.env, ...extra.env },
        cwd,
      },
      dotnet,
    );
    if (!spec) return null;
    const { key, exited } = await start(tabId, name, spec);
    if (browser) openWhenServing(tabId, key, browser);
    return exited;
  }

  /** A legacy ASP.NET project served by IIS Express at its `IISUrl`, the browser opened on it. */
  async function runIisExpress(
    tabId: string,
    workspace: Workspace,
    project: string,
    name: string,
    env?: Record<string, string>,
  ) {
    // The project file; for a web site, the solution (its address).
    const site = /\/$/.test(project);
    const file = site ? workspace.path.replace(/\\/g, '/').split('/').pop()! : project;
    const [text, tools] = await Promise.all([
      backend
        .readFile(workspace.root, file)
        .then((f) => f.text)
        .catch(() => ''),
      backend.prerequisites().catch(() => []),
    ]);
    const executable = tools.find((tool) => tool.id === 'iis-express')?.path;
    if (!executable) {
      notify.info(t('debug.blocked', { name }), t('debug.iisExpress.missing'));
      return;
    }
    // A web site is its folder: its address is in the solution (`VWDPort`).
    const url = site
      ? webSiteUrlOf(text, project, name)
      : (iisUrlOf(text) ?? 'http://localhost:8080/');
    const folder = site
      ? joinPath(workspace.root, project.replace(/\/+$/, ''))
      : joinPath(workspace.root, project).replace(/[\\/][^\\/]*$/, '');
    const spec = iisExpressSpec(executable, folder, url);
    const { key } = await start(
      tabId,
      name,
      env ? { ...spec, env: { ...spec.env, ...env } } : spec,
    );
    openWhenServing(tabId, key, url);
  }

  /**
   * Builds projects one after the other; false when one was cancelled, or failed and the user
   * did not want the last build run anyway (as Visual Studio asks).
   */
  async function build(
    tabId: string,
    building: string,
    projects: { path: string; framework?: string | null }[],
  ) {
    for (const { path, framework } of projects) {
      const outcome = await buildAndWait(tabId, path, framework);
      if (outcome === 'succeeded') continue;
      if (outcome !== 'failed' || !alive(tabId, building)) return false;
      return askConfirm({
        title: t('debug.buildFailed.title'),
        message: t('debug.buildFailed.message'),
        confirmLabel: t('debug.buildFailed.confirm'),
      });
    }
    return true;
  }

  return {
    tabs: {},

    async run(tabId, options = {}) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      const choice = useDebug.getState().choices[workspace.path];
      const key = choice?.launch ?? 'startup';
      const building = `${RUN_CHANNEL}:build`;
      if (key === 'startup') {
        const evaluations = useDotnet.getState().tabs[tabId]?.projects;
        const project = startupOf(
          startupProjects(workspace, evaluations, unloadedOf(workspace.root)),
          choice?.project,
        );
        if (!project) {
          notify.info(t('debug.noProject'));
          return;
        }
        const blocker = startupBlocker(project, onWindows());
        // A legacy ASP.NET application: built, then served by IIS Express (audit B2).
        if (blocker === 'iis-express') {
          // A web site has no project to build: ASP.NET compiles it when it is served.
          if (project.kind !== 'web-site') {
            put(tabId, { key: building, name: project.name, status: 'building' });
            const built = await build(tabId, building, [{ path: project.path }]);
            if (!alive(tabId, building)) return;
            drop(tabId, building);
            if (!built) return;
          }
          const env = await options.traceEnv?.(project.name);
          await runIisExpress(tabId, workspace, project.path, project.name, env);
          return;
        }
        if (blocker) {
          notify.info(t('debug.blocked', { name: project.name }), t(`debug.blockers.${blocker}`));
          return;
        }
        const framework = frameworkOf(evaluations?.[project.path], choice?.framework);
        put(tabId, { key: building, name: project.name, status: 'building' });
        const built = await build(tabId, building, [{ path: project.path, framework }]);
        if (!alive(tabId, building)) return;
        drop(tabId, building);
        if (!built) return;
        try {
          const env = await options.traceEnv?.(project.name);
          const { args, set: chosen } = startupArguments(workspace.path, project.path);
          await runDotnet(
            tabId,
            workspace,
            project.path,
            runName(project.name, chosen),
            choice?.profile,
            framework,
            { ...(env ? { env } : {}), ...(args ? { args } : {}) },
          );
        } catch (error) {
          notify.error(t('debug.run.failed'), error);
        }
        return;
      }
      const file = await useLaunchConfigs.getState().load(workspace.root);
      const members = membersOf(file, key);
      if (!members.length) {
        notify.info(t('debug.launch.missing'));
        return;
      }
      const projects = [
        ...new Set(members.flatMap((m) => (m.type === 'dotnet' && m.project ? [m.project] : []))),
      ];
      put(tabId, {
        key: building,
        name: compoundOf(file, key)?.name ?? members[0].name,
        status: 'building',
      });
      const built = await build(
        tabId,
        building,
        projects.map((path) => ({ path })),
      );
      if (!alive(tabId, building)) return;
      drop(tabId, building);
      if (!built) return;
      for (const member of members) {
        if ((member.request ?? 'launch') === 'attach') continue;
        try {
          if (member.type === 'dotnet')
            await runDotnet(
              tabId,
              workspace,
              member.project ?? '',
              member.name,
              member.profile,
              null,
              {
                ...(member.args?.length ? { args: member.args } : {}),
                env: member.env,
              },
            );
          else if (isBrowser(member.type)) {
            const url = member.url ?? 'http://localhost:4200';
            if (waitsForServer(member, members)) openWhenServing(tabId, null, url);
            else void backend.openUrl(url);
          } else {
            const spec = runSpec(
              {
                ...jsConfig(member, workspace.root),
                breakpoints: [],
                functionBreakpoints: [],
                exceptionFilters: [],
              },
              'dotnet',
            );
            if (spec) await start(tabId, member.name, spec);
          }
        } catch (error) {
          notify.error(t('debug.run.failed'), error);
        }
      }
    },

    async runSets(tabId) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      const choice = useDebug.getState().choices[workspace.path];
      if ((choice?.launch ?? 'startup') !== 'startup') {
        notify.info(t('debug.args.startupOnly'));
        return;
      }
      const evaluations = useDotnet.getState().tabs[tabId]?.projects;
      const project = startupOf(
        startupProjects(workspace, evaluations, unloadedOf(workspace.root)),
        choice?.project,
      );
      if (!project) {
        notify.info(t('debug.noProject'));
        return;
      }
      const blocker = startupBlocker(project, onWindows());
      if (blocker) {
        notify.info(t('debug.blocked', { name: project.name }), t(`debug.blockers.${blocker}`));
        return;
      }
      const { sets } = projectArguments(workspace.path, project.path);
      if (!sets.length) {
        get().editSets(tabId);
        return;
      }
      const token = {};
      series.set(tabId, token);
      const framework = frameworkOf(evaluations?.[project.path], choice?.framework);
      const building = `${RUN_CHANNEL}:build`;
      put(tabId, { key: building, name: project.name, status: 'building' });
      const built = await build(tabId, building, [{ path: project.path, framework }]);
      if (!alive(tabId, building)) return;
      drop(tabId, building);
      if (!built || series.get(tabId) !== token) return;
      const results: string[] = [];
      for (const set of sets) {
        if (series.get(tabId) !== token) break;
        let exit: ExitInfo | null = null;
        try {
          const exited = await runDotnet(
            tabId,
            workspace,
            project.path,
            runName(project.name, set),
            choice?.profile,
            framework,
            { args: parseArgs(set.args) },
          );
          exit = exited ? await exited : null;
        } catch (error) {
          notify.error(t('debug.run.failed'), error);
        }
        results.push(
          `${set.name} · ${
            !exit
              ? t('debug.args.series.notStarted')
              : exit.killed
                ? t('debug.args.series.stopped')
                : t('debug.args.series.exit', { code: exit.code ?? '?' })
          }`,
        );
      }
      const done = series.get(tabId) === token;
      if (done) series.delete(tabId);
      (done ? notify.success : notify.info)(
        t(done ? 'debug.args.series.done' : 'debug.args.series.interrupted', {
          count: results.length,
        }),
        results.join('\n'),
      );
    },

    editSets(tabId) {
      const workspace = tabOf(tabId)?.workspace;
      if (!workspace) return;
      const choice = useDebug.getState().choices[workspace.path];
      const project = startupOf(
        startupProjects(
          workspace,
          useDotnet.getState().tabs[tabId]?.projects,
          unloadedOf(workspace.root),
        ),
        choice?.project,
      );
      if (!project) {
        notify.info(t('debug.noProject'));
        return;
      }
      useArgumentSets.getState().edit({
        tabId,
        workspace: workspace.path,
        root: workspace.root,
        project: project.path,
        name: project.name,
        profile: choice?.profile ?? null,
      });
    },

    stop(tabId) {
      series.delete(tabId);
      for (const entry of entries(tabId)) {
        if (entry.status === 'building') {
          drop(tabId, entry.key);
          useBuild.getState().cancel(tabId);
        } else useOutput.getState().stop(tabId, entry.key);
      }
    },
  };
});

/** Programs a tab runs without debugging (React tip: a narrow selector, a stable empty value). */
export const useRuns = (tabId: string) => useRun((s) => s.tabs[tabId] ?? NO_RUNS);

// A closed tab forgets its runs (their processes are stopped by store/output.ts).
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((tab) => tab.id));
  const tabs = useRun.getState().tabs;
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  useRun.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});

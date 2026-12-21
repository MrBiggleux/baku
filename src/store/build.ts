// .NET build of each main tab (issue #23): configuration chosen in the status bar, the running
// build, its diagnostics (Error List, explorer badges) and its result. The output goes to the
// "build" channel of the Output panel (store/output.ts); the diagnostics come from the same
// lines, decoded by the kit's `dotnet-build` profile.
import { create } from 'zustand';
import { rememberedConfiguration, useSolutionConfiguration } from './solutionConfiguration';
import { isEngineError, t } from '../i18n';
import { backend } from '../lib/backend';
import { toDiagnostic, type Diagnostic } from '../lib/diagnostics';
import { joinPath } from '../lib/tasks';
import { buildConfiguration, programOf, startupProjects } from '../lib/debug/launch';
import type { BuildAction, BuildOptions, ExitInfo, Workspace } from '../lib/types';
import { compileCheckFor, localizeNote } from './compileCheck';
import { useDotnet } from './dotnet';
import { useAiSettings } from './aiSettings';
import { useLayout } from './layout';
import { useOutput } from './output';
import { useSettings } from './settings';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export interface BuildResult {
  action: BuildAction;
  /** Name of what was built (solution or project). */
  target: string;
  status: 'succeeded' | 'failed' | 'cancelled';
  errors: number;
  warnings: number;
  durationMs: number;
  /** Built by the compile check of .NET Framework projects (issue #37), not by an MSBuild. */
  compileCheck?: boolean;
}

export interface TabBuild {
  /** Chosen solution configuration (`Debug|Any CPU`); `null`: the first one. */
  configuration: string | null;
  running: { action: BuildAction; target: string } | null;
  /** Diagnostics of the last build, once each, in order of appearance. */
  diagnostics: readonly Diagnostic[];
  result: BuildResult | null;
}

const EMPTY: TabBuild = { configuration: null, running: null, diagnostics: [], result: null };

/** Output channel of the builds (one per tab). */
export const BUILD_CHANNEL = 'build';

/**
 * Configuration used by a tab: the chosen one, else the one last chosen for its workspace
 * (remembered across sessions), else the first of the solution, else Debug.
 */
export function configurationOf(build: TabBuild | undefined, workspace: Workspace | null) {
  const list = workspace?.solution.configurations ?? [];
  const chosen = build?.configuration;
  return chosen && (list.includes(chosen) || !list.length)
    ? chosen
    : (rememberedConfiguration(workspace) ?? 'Debug|Any CPU');
}

/** A workspace that `dotnet build` can build (a solution or a project). */
export const isBuildable = (workspace: Workspace | null | undefined) =>
  !!workspace && workspace.kind !== 'folder';

const fileName = (path: string) => path.replace(/\\/g, '/').split('/').pop()!;

/* Fast up-to-date check (as Visual Studio's). */

/** Stamp of the inputs at the last successful build, by `tab\nproject\nconfiguration\nframework`. */
const stamps = new Map<string, string>();
const stampKey = (
  tabId: string,
  project: string,
  configuration: string,
  framework?: string | null,
) => [tabId, project, configuration, framework ?? ''].join('\n');

/** `a/b/../c` → `a/c`. */
function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/**
 * What a build of a project reads and writes: the project and those it references (their
 * folders), their imports, and its output assembly. `null` when one of them is not evaluated
 * (yet): the build then runs.
 */
function inputsOf(
  tabId: string,
  workspace: Workspace,
  project: string,
  configuration: string,
  framework?: string | null,
): { projects: string[]; files: string[]; outputs: string[] } | null {
  const state = useDotnet.getState().tabs[tabId];
  // Evaluated with another configuration (being evaluated again): its outputs are not this one's.
  if (state?.running || (state?.evaluatedWith && state.evaluatedWith !== configuration))
    return null;
  const evaluations = state?.projects ?? {};
  const seen = new Set<string>();
  const files = new Set<string>();
  const queue = [normalize(project)];
  while (queue.length) {
    const current = queue.shift()!;
    if (seen.has(current.toLowerCase())) continue;
    seen.add(current.toLowerCase());
    const key = Object.keys(evaluations).find(
      (k) => normalize(k).toLowerCase() === current.toLowerCase(),
    );
    const evaluation = key ? evaluations[key] : undefined;
    if (!evaluation || evaluation.error) return null;
    for (const file of evaluation.imports) files.add(file);
    const folder = current.includes('/') ? current.slice(0, current.lastIndexOf('/')) : '';
    for (const reference of evaluation.projectReferences)
      queue.push(normalize(folder ? `${folder}/${reference}` : reference));
  }
  const main = Object.keys(evaluations).find(
    (k) => normalize(k).toLowerCase() === normalize(project).toLowerCase(),
  );
  const output = programOf(
    joinPath(workspace.root, project),
    buildConfiguration(configuration),
    main ? evaluations[main] : undefined,
    framework,
  );
  if (!output) return null;
  return {
    projects: [...seen].map((p) =>
      joinPath(
        workspace.root,
        Object.keys(evaluations).find((k) => normalize(k).toLowerCase() === p) ?? p,
      ),
    ),
    files: [...files],
    outputs: [output],
  };
}

/** Stamp of inputs; `null` when unknown, or when `withOutputs` and an output is missing. */
async function stampOf(
  inputs: ReturnType<typeof inputsOf>,
  withOutputs: boolean,
): Promise<string | null> {
  if (!inputs) return null;
  const stamp = await backend
    .dotnetBuildStamp(inputs.projects, inputs.files, inputs.outputs)
    .catch(() => null);
  return stamp?.hash && (stamp.outputsExist || !withOutputs) ? stamp.hash : null;
}

/**
 * The fast up-to-date check before a start: true when no input of the project changed since
 * its last successful build and its output exists (`dotnet build` would have nothing to do);
 * the Output says so. Off in the settings: always false.
 */
export async function upToDate(
  tabId: string,
  project: string,
  framework?: string | null,
): Promise<boolean> {
  if (!useSettings.getState().upToDateCheck) return false;
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  if (!workspace || !isBuildable(workspace)) return false;
  const configuration = configurationOf(useBuild.getState().tabs[tabId], workspace);
  const recorded = stamps.get(stampKey(tabId, project, configuration, framework));
  if (!recorded) return false;
  const now = await stampOf(inputsOf(tabId, workspace, project, configuration, framework), true);
  if (now !== recorded) return false;
  const name = fileName(project).replace(/\.\w+$/, '');
  useOutput
    .getState()
    .append(
      tabId,
      BUILD_CHANNEL,
      t('build.channel', { action: t('build.actions.build'), target: name }),
      [{ text: t('build.upToDate.skipped', { name }), level: 'INFO' }],
    );
  return true;
}

interface BuildState {
  tabs: Record<string, TabBuild>;
  setConfiguration(tabId: string, configuration: string): void;
  /**
   * Builds the workspace of a tab (its solution or project), or one of its projects (`project`:
   * path relative to the root; `options.framework`: one framework of a multi-targeted project,
   * issue #73). One build at a time per tab. Projects unloaded in the explorer are left out of
   * a solution's build by the engine.
   */
  build(
    tabId: string,
    action: BuildAction,
    project?: string,
    options?: BuildOptions,
  ): Promise<void>;
  cancel(tabId: string): void;
}

export const useBuild = create<BuildState>()((set, get) => {
  const update = (tabId: string, change: (b: TabBuild) => Partial<TabBuild>) =>
    set((s) => {
      // A closed tab is not brought back by a late event.
      if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });

  return {
    tabs: {},
    setConfiguration: (tabId, configuration) => {
      update(tabId, () => ({ configuration }));
      const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
      if (workspace) useSolutionConfiguration.getState().remember(workspace.path, configuration);
      // The projects' outputs (`bin/<configuration>`) follow: evaluated again with it.
      useDotnet.getState().setConfiguration(tabId, configuration);
    },
    async build(tabId, action, project, options) {
      const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
      if (!workspace || !isBuildable(workspace)) {
        notify.info(t('build.noTarget'));
        return;
      }
      const state = get().tabs[tabId];
      if (state?.running) {
        notify.info(t('build.busy'));
        return;
      }
      const sdkMissing = useDotnet.getState().tabs[tabId]?.status?.sdkFound === false;
      const target = project ? joinPath(workspace.root, project) : workspace.path;
      const targetName = fileName(target).replace(/\.\w+$/, '');
      const configuration = configurationOf(state, workspace);
      const cwd = target.replace(/[\\/][^\\/]*$/, '') || workspace.root;
      const seen = new Set<string>();
      update(tabId, () => ({
        running: { action, target: targetName },
        diagnostics: [],
        result: null,
      }));
      // T4 templates declared with Visual Studio's custom tool: generated first (a failure
      // stops the build, its errors in the Error List).
      if (action !== 'clean') {
        const t4 = await import('./t4').then((m) => m.beforeBuild(tabId));
        if (t4.diagnostics.length) update(tabId, () => ({ diagnostics: t4.diagnostics }));
        if (!t4.ok) {
          update(tabId, () => ({ running: null }));
          notify.error(t('t4.buildStopped'));
          return;
        }
        for (const d of t4.diagnostics) seen.add(d.key);
      }
      // Fast up-to-date check: the inputs when MSBuild starts (after T4), kept once it
      // succeeded if nothing changed during the build; a clean forgets the tab's stamps.
      if (action === 'clean')
        for (const key of [...stamps.keys()]) if (key.startsWith(`${tabId}\n`)) stamps.delete(key);
      const inputs =
        project && action !== 'clean'
          ? inputsOf(tabId, workspace, project, configuration, options?.framework)
          : null;
      const key = project ? stampKey(tabId, project, configuration, options?.framework) : '';
      if (key) stamps.delete(key);
      const before = await stampOf(inputs, false);
      // A build of the solution builds the startup projects too: their stamps are recorded with
      // it, so that starting one afterwards does not build again.
      const covered =
        !project && action !== 'clean'
          ? await Promise.all(
              startupProjects(workspace, useDotnet.getState().tabs[tabId]?.projects)
                .filter((p) => p.kind !== 'web-site')
                .map(async (p) => {
                  const projectInputs = inputsOf(tabId, workspace, p.path, configuration);
                  const stamp = stampKey(tabId, p.path, configuration);
                  stamps.delete(stamp);
                  return {
                    key: stamp,
                    inputs: projectInputs,
                    before: await stampOf(projectInputs, false),
                  };
                }),
            )
          : [];
      // .NET Framework projects: the compile check (issue #37, said in the label) or Visual
      // Studio's MSBuild (issue #69, which needs no .NET SDK).
      const check = await compileCheckFor(tabId, target, workspace.path);
      const compileCheck = check?.builder === 'compile-check';
      // Known without an SDK (status bar): said at once, as the status bar does.
      if (sdkMissing && !(check?.builder === 'visual-studio' && check.msbuild)) {
        update(tabId, () => ({ running: null }));
        notify.error(t('build.startFailed'), { code: 'dotnet-sdk-missing' });
        return;
      }
      const done = (exit: ExitInfo | null) => {
        const diagnostics = get().tabs[tabId]?.diagnostics ?? [];
        const errors = diagnostics.filter((d) => d.severity === 'error').length;
        const warnings = diagnostics.filter((d) => d.severity === 'warning').length;
        update(tabId, () => ({
          running: null,
          result: exit && {
            action,
            target: targetName,
            status: exit.killed ? 'cancelled' : exit.code === 0 ? 'succeeded' : 'failed',
            errors,
            warnings,
            durationMs: exit.durationMs,
            compileCheck,
          },
        }));
        if (exit && !exit.killed && exit.code === 0 && before)
          void stampOf(inputs, true).then((after) => {
            if (after === before) stamps.set(key, after);
          });
        if (exit && !exit.killed && exit.code === 0)
          for (const entry of covered)
            if (entry.before)
              void stampOf(entry.inputs, true).then((after) => {
                if (after && after === entry.before) stamps.set(entry.key, after);
              });
        // As in Visual Studio: the Error List comes forward when the build has errors.
        if (exit && !exit.killed && errors) useLayout.getState().show('errors');
        // Notification centre (issue #68): the end of the build, a toast when it failed.
        if (exit) {
          const failed = !exit.killed && exit.code !== 0;
          const duration = (exit.durationMs / 1000).toFixed(1);
          notify.event(
            exit.killed ? 'info' : failed ? 'error' : 'success',
            t(exit.killed ? 'build.cancelled' : failed ? 'build.failed' : 'build.succeeded'),
            {
              detail: exit.killed ? undefined : t('build.summary', { errors, warnings, duration }),
              source: targetName,
              toast: failed,
              // A failure without a compiler error (a restore, an SDK, a tool): the AI explains
              // the output when it is on.
              action:
                failed && errors
                  ? { label: t('ui.notifications.actions.errors'), panel: 'errors' }
                  : failed && useAiSettings.getState().enabled
                    ? { label: t('ui.notifications.actions.explain'), command: 'ai.output' }
                    : { label: t('ui.notifications.actions.output'), panel: 'output' },
            },
          );
        }
      };
      const error = await useOutput.getState().run({
        tabId,
        key: BUILD_CHANNEL,
        kind: 'build',
        label: compileCheck
          ? t('netfx.channel', { target: targetName })
          : t('build.channel', { action: t(`build.actions.${action}`), target: targetName }),
        cwd,
        start: () =>
          backend.dotnetBuild(
            tabId,
            target,
            action,
            configuration,
            useSettings.getState().netfxBuild,
            options,
          ),
        onEntries(entries) {
          const found: Diagnostic[] = [];
          for (const entry of entries) {
            const diagnostic = localizeNote(
              toDiagnostic(entry, workspace.root, cwd, workspace.attached),
            );
            if (diagnostic && !seen.has(diagnostic.key)) {
              seen.add(diagnostic.key);
              found.push(diagnostic);
            }
          }
          if (found.length) update(tabId, (b) => ({ diagnostics: [...b.diagnostics, ...found] }));
        },
        onExit: done,
      });
      if (error) {
        notify.error(t('build.startFailed'), error);
        // A missing SDK found by the engine: the status bar says it too from now on.
        if (isEngineError(error) && error.code === 'dotnet-sdk-missing')
          useDotnet.getState().loadStatus(tabId, true);
      }
    },
    cancel(tabId) {
      if (get().tabs[tabId]?.running) useOutput.getState().stop(tabId, BUILD_CHANNEL);
    },
  };
});

/** Build state of a tab (React tip: a narrow selector, a stable empty value). */
export const useTabBuild = (tabId: string) => useBuild((s) => s.tabs[tabId] ?? EMPTY);

/**
 * Diagnostics and result of a build Baku did not run through `dotnet build` (the Verify of a
 * sketch, store/boards.ts): the Error List, the status bar and the explorer badges show them
 * like a .NET build's.
 */
export function reportBuild(
  tabId: string,
  report: { diagnostics?: readonly Diagnostic[]; result?: BuildResult | null },
) {
  useBuild.setState((s) => {
    if (!useWorkspace.getState().tabs.some((tab) => tab.id === tabId)) return s;
    const current = s.tabs[tabId] ?? EMPTY;
    return { tabs: { ...s.tabs, [tabId]: { ...current, ...report } } };
  });
}

/** Builds the workspace of the active main tab (palette, shortcut, status bar). */
export function buildActive(action: BuildAction) {
  return useBuild.getState().build(useWorkspace.getState().activeId, action);
}

// A closed tab forgets its build state (its process is stopped by store/output.ts).
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((tab) => tab.id));
  const tabs = useBuild.getState().tabs;
  if (Object.keys(tabs).every((id) => open.has(id))) return;
  useBuild.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});

// Unit tests of each main tab (issue #45): the test projects and their tests (discovery by the
// engine, cached per file, refreshed after a build and when test files change), the state of
// each test, and the runs. A run goes project after project: .NET projects are built first by
// the build store (diagnostics in the Error List), then each project runs in its own channel of
// the Output panel (`test:<project>`, stopped with its process tree) and its report is read
// once it has ended. Debugging a .NET test attaches netcoredbg to the test host that waits for
// it (store/debug.ts); a Vitest or Jest run is launched by js-debug instead of
// `baku_core::process` (lib/tests/debug.ts): its output still comes to the project's channel
// and its end to `onExit`, and cancelling stops the debug session with the runner's tree.
// Angular's builders (issue #48) run through `ng test`; a debugged Karma run is a process
// without a browser, whose page js-debug opens once Karma prints its address (the page's
// session ends with Karma, and stopping it from the debug toolbar stops Karma).
// A run with coverage (issue #77, ADR 0014) asks each project's collector for its report; the
// reports go to store/coverage.ts. Coverage and debugging are exclusive.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import { coverageBlocker } from '../lib/coverage/collectors';
import { buildConfiguration } from '../lib/debug/launch';
import { toWorkspacePath } from '../lib/diagnostics';
import { workspaceRoots } from '../lib/locations';
import { joinPath } from '../lib/tasks';
import { debugBlocker, debuggeePid, jsTestDebugger, karmaServerUrl } from '../lib/tests/debug';
import { debugUnavailableText } from '../lib/tests/format';
import { applyReport, isBusy } from '../lib/tests/results';
import {
  failedSelections,
  fileSelections,
  type ProjectSelection,
  type ProjectView,
  type TestState,
  type TestStates,
} from '../lib/tests/tree';
import type { ExitInfo, TestCase, TestProject, TestRunRequest, Workspace } from '../lib/types';
import { configurationOf, isBuildable, useBuild } from './build';
import { followDownloads, markTermsSeen, termsSeen, useCoverage } from './coverage';
import { useDebug } from './debug';
import { evaluableProjects, useDotnet } from './dotnet';
import { useLayout } from './layout';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

/** Summary of the last run of a tab. */
export interface RunSummary {
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  cancelled: boolean;
}

export interface TabTests {
  /** Test projects with their tests (sources, then listing and reports). */
  views: readonly ProjectView[];
  states: TestStates;
  loading: boolean;
  loaded: boolean;
  /** Last discovery failure (engine error). */
  error: unknown;
  /** The run in progress: its projects (keys) and the one running. */
  run: {
    projects: readonly string[];
    current: string | null;
    debug: boolean;
    coverage: boolean;
  } | null;
  last: RunSummary | null;
  /** Row selected in the panel (lib/tests/tree.ts keys). */
  selected: string | null;
}

const EMPTY: TabTests = {
  views: [],
  states: {},
  loading: false,
  loaded: false,
  error: null,
  run: null,
  last: null,
  selected: null,
};

/** Output channel of a project's runs. */
export const testChannel = (projectKey: string) => `test:${projectKey}`;

/** Discovered projects (before the extra tests), and the extra tests, by tab. */
const discovered = new Map<string, ProjectView[]>();
const extras = new Map<string, Map<string, TestCase[]>>();
/** Discovery runs by tab: a newer one makes an older one's answer obsolete. */
const generations = new Map<string, number>();
/** Tabs whose run was cancelled. */
const cancelled = new Set<string>();
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** Projects with their extra tests (from the listing and the reports) added. */
function withExtras(tabId: string): ProjectView[] {
  const extra = extras.get(tabId);
  return (discovered.get(tabId) ?? []).map((view) => {
    const more = extra?.get(view.key);
    if (!more?.length) return view;
    const known = new Set(view.project.tests.map((test) => test.id));
    const added = more.filter((test) => !known.has(test.id));
    return added.length
      ? { ...view, project: { ...view.project, tests: [...view.project.tests, ...added] } }
      : view;
  });
}

function addExtras(tabId: string, projectKey: string, tests: readonly TestCase[]) {
  if (!tests.length) return false;
  let byProject = extras.get(tabId);
  if (!byProject) extras.set(tabId, (byProject = new Map()));
  const list = byProject.get(projectKey) ?? [];
  const known = new Set(list.map((test) => test.id));
  const added = tests.filter((test) => !known.has(test.id));
  if (!added.length) return false;
  byProject.set(projectKey, [...list, ...added]);
  return true;
}

/** What the engine needs to find the tests of a workspace, root by root. */
function discoveryRoots(tabId: string, workspace: Workspace) {
  const evaluated = useDotnet.getState().tabs[tabId]?.projects ?? {};
  const dotnet =
    workspace.kind === 'folder'
      ? []
      : evaluableProjects(workspace.solution.nodes).map((path) => ({
          path,
          packages: evaluated[path]?.packageReferences.map((p) => p.name) ?? [],
        }));
  return workspaceRoots(workspace).map((root) => ({
    ...root,
    request: { dotnet: root.id === null ? dotnet : [], js: true },
  }));
}

/** Waits for the end of a build started by the store; its result (`null`: it did not run). */
function buildAndWait(tabId: string, project?: string): Promise<'succeeded' | 'failed' | null> {
  const before = useBuild.getState().tabs[tabId]?.result ?? null;
  return new Promise((resolve) => {
    void useBuild
      .getState()
      .build(tabId, 'build', project)
      .then(() => {
        const check = () => {
          const build = useBuild.getState().tabs[tabId];
          if (build?.running) return;
          unsubscribe();
          const result = build?.result ?? null;
          if (!result || result === before || result.status === 'cancelled') resolve(null);
          else resolve(result.status === 'succeeded' ? 'succeeded' : 'failed');
        };
        const unsubscribe = useBuild.subscribe(check);
        check();
      });
  });
}

const isDotnet = (project: TestProject) => project.platform !== 'node';

/** How tests run: under the debugger, or with coverage (never both). */
export interface RunOptions {
  debug?: boolean;
  coverage?: boolean;
}

/**
 * Microsoft.Testing.Extensions.CodeCoverage is driven only for a project that references it,
 * after a note on its terms, once (ADR 0014, decision 9).
 */
async function acceptTerms(selections: readonly ProjectSelection[]): Promise<boolean> {
  if (termsSeen() || !selections.some((s) => s.view.project.coverage === 'mtp-code-coverage'))
    return true;
  const ok = await askConfirm({
    title: t('coverage.terms.title'),
    message: t('coverage.terms.message'),
    confirmLabel: t('coverage.terms.accept'),
  });
  if (ok) markTermsSeen();
  return ok;
}

interface TestsState {
  tabs: Record<string, TabTests>;
  /** Discovers the tests of a tab once (again with `force`). */
  load(tabId: string, force?: boolean): Promise<void>;
  /** After a build: discovery again, then `--list-tests` of the built .NET test projects. */
  refreshAfterBuild(tabId: string): Promise<void>;
  /** Runs (or debugs, or covers) tests: one selection per project. */
  run(tabId: string, selections: ProjectSelection[], options?: RunOptions): Promise<void>;
  runAll(tabId: string, options?: RunOptions): Promise<void>;
  runFailed(tabId: string): Promise<void>;
  /** Tests of a file (location), e.g. the current editor's. */
  runFile(tabId: string, location: string, debug?: boolean, coverage?: boolean): Promise<void>;
  cancel(tabId: string): void;
  select(tabId: string, key: string | null): void;
}

export const useTests = create<TestsState>()((set, get) => {
  const update = (tabId: string, change: (t: TabTests) => Partial<TabTests>) =>
    set((s) => {
      // A closed tab is not brought back by a late answer.
      if (!tabOf(tabId)) return s;
      const current = s.tabs[tabId] ?? EMPTY;
      return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
    });
  const setStates = (
    tabId: string,
    projectKey: string,
    change: (states: Readonly<Record<string, TestState>>) => Record<string, TestState | null>,
  ) =>
    update(tabId, (tab) => {
      const current = tab.states[projectKey] ?? {};
      const next: Record<string, TestState> = { ...current };
      for (const [id, state] of Object.entries(change(current))) {
        if (state) next[id] = state;
        else delete next[id];
      }
      return { states: { ...tab.states, [projectKey]: next } };
    });

  /** Runs one project and applies its report; `false` when the run was cancelled. */
  async function runProject(
    tabId: string,
    selection: ProjectSelection,
    options: { debug: boolean; coverage: boolean; noBuild: boolean; configuration?: string },
  ): Promise<RunSummary | null> {
    const { view } = selection;
    const workspace = tabOf(tabId)?.workspace;
    if (!workspace) return null;
    const request: TestRunRequest = {
      project: { ...view.project, tests: [] },
      tests: selection.tests ?? [],
      configuration: options.configuration,
      noBuild: options.noBuild,
      debug: options.debug,
      ...(options.coverage ? { coverage: true } : {}),
    };
    const karma = view.project.framework === 'karma';
    const dotnet = isDotnet(view.project);
    const cwd = joinPath(view.root, view.project.dir);
    let command;
    try {
      command = await backend.testsCommand(view.root, request, tabId);
    } catch (error) {
      notify.error(t('tests.startFailed', { name: view.project.name }), error);
      return null;
    } finally {
      if (options.coverage) useCoverage.getState().setDownload(tabId, null);
    }
    const text: string[] = [];
    let attached = false;
    const started = Date.now();
    let startError: unknown = null;
    // Vitest, Jest: the runner is launched by js-debug, stopped through it. Karma of Angular's
    // builders: `ng test` runs as a process, its page is opened by js-debug once Karma serves it.
    const page = options.debug && karma ? command.page : undefined;
    const debugJs = options.debug && !dotnet && !page ? jsTestDebugger() : null;
    const pageDebugger = page ? jsTestDebugger() : null;
    const channel = testChannel(view.key);
    let pageOpened = false;
    let ended = false;
    let unwatch = () => {};
    const openPage = (url: string) => {
      if (!page || !pageDebugger) return;
      pageOpened = true;
      const name = t('tests.channel', { name: view.project.name });
      void pageDebugger
        .openPage(tabId, { ...page, url }, name)
        .then(() => {
          if (ended) return;
          // The page's session ended first (stopped from the debug toolbar): Karma goes too.
          let seen = !!useDebug.getState().tabs[tabId]?.sessions.length;
          unwatch = useDebug.subscribe((state) => {
            const open = !!state.tabs[tabId]?.sessions.length;
            if (open) seen = true;
            else if (seen) {
              unwatch();
              useOutput.getState().stop(tabId, channel);
            }
          });
        })
        .catch((error: unknown) => {
          useOutput.getState().stop(tabId, channel);
          if ((error as { code?: string } | null)?.code !== 'cancelled')
            notify.error(t('tests.startFailed', { name: view.project.name }), error);
        });
    };
    const exit = await new Promise<ExitInfo | null>((resolve) => {
      void useOutput
        .getState()
        .run({
          tabId,
          key: channel,
          kind: 'task',
          label: t('tests.channel', { name: view.project.name }),
          cwd,
          start: () =>
            debugJs
              ? debugJs.start(tabId, command.spec, t('tests.channel', { name: view.project.name }))
              : backend.startProcess(tabId, command.spec),
          ...(debugJs ? { stop: () => debugJs.stop(tabId) } : {}),
          onEntries(entries) {
            if (karma) for (const entry of entries) text.push(entry.text);
            if (page && !pageOpened)
              for (const entry of entries) {
                const url = karmaServerUrl(entry.text);
                if (url) {
                  openPage(url);
                  break;
                }
              }
            if (options.debug && dotnet && !attached)
              for (const entry of entries) {
                const pid = debuggeePid(entry.text);
                if (pid === null) continue;
                attached = true;
                void useDebug.getState().attach(tabId, {
                  pid,
                  name: view.project.name,
                  commandLine: '',
                  title: '',
                  user: '',
                  mine: true,
                  session: '',
                  kind: 'dotnet',
                });
                break;
              }
          },
          onExit: resolve,
          // "Run again" in the Output panel: the same tests, through the store.
          restart: () => get().run(tabId, [selection], { coverage: options.coverage }),
        })
        .then((error) => {
          startError = error;
        });
    });
    if (page) {
      ended = true;
      unwatch();
      // Karma ended (or was stopped): its page goes with it, also while it is still opening.
      if (pageOpened) pageDebugger?.stop(tabId);
    }
    if (startError || !exit) {
      // Cancelled while js-debug was being downloaded or started: not a failure.
      const code = (startError as { code?: string } | null)?.code;
      if (startError && code !== 'cancelled')
        notify.error(t('tests.startFailed', { name: view.project.name }), startError);
      return null;
    }
    if (exit.killed) return { passed: 0, failed: 0, skipped: 0, durationMs: 0, cancelled: true };
    let report;
    try {
      report = await backend.testsResults(
        view.root,
        request.project,
        command.resultsDir,
        karma ? text.join('\n') : null,
        options.coverage,
      );
    } catch (error) {
      notify.error(t('tests.resultsFailed', { name: view.project.name }), error);
      return null;
    }
    if (!report.found && exit.code !== 0)
      notify.error(t('tests.noResults', { name: view.project.name }), undefined, {
        source: view.project.name,
      });
    const previous = get().tabs[tabId]?.states[view.key] ?? {};
    const toFile = (printed: string) => {
      const location = toWorkspacePath(workspace.root, cwd, printed, workspace.attached);
      return location?.startsWith(view.prefix) ? location.slice(view.prefix.length) : null;
    };
    if (report.coverage) useCoverage.getState().add(tabId, view, cwd, report.coverage);
    else if (report.coverageError != null)
      notify.error(t('coverage.readFailed', { name: view.project.name }), report.coverageError);
    else if (options.coverage && report.found)
      notify.info(t('coverage.noReport', { name: view.project.name }));
    const applied = applyReport(view.project.tests, selection.tests, report, previous, toFile);
    if (addExtras(tabId, view.key, applied.extra))
      update(tabId, () => ({ views: withExtras(tabId) }));
    setStates(tabId, view.key, () => applied.states);
    // js-debug gives no exit code: the channel ends as the report says.
    if (debugJs && exit.code === null)
      useOutput.getState().settle(tabId, testChannel(view.key), report.found && !applied.failed);
    return {
      passed: applied.passed,
      failed: applied.failed,
      skipped: applied.skipped,
      durationMs: Date.now() - started,
      cancelled: false,
    };
  }

  return {
    tabs: {},

    async load(tabId, force) {
      const tab = tabOf(tabId);
      const workspace = tab?.workspace;
      const state = get().tabs[tabId];
      if (!workspace || (!force && (state?.loaded || state?.loading))) return;
      const generation = (generations.get(tabId) ?? 0) + 1;
      generations.set(tabId, generation);
      update(tabId, () => ({ loading: true }));
      try {
        const roots = discoveryRoots(tabId, workspace);
        const found = await Promise.all(
          roots.map(async (root) =>
            (await backend.testsDiscover(root.root, root.request)).map((project): ProjectView => ({
              key: root.prefix + project.id,
              root: root.root,
              prefix: root.prefix,
              project,
            })),
          ),
        );
        if (generations.get(tabId) !== generation) return;
        discovered.set(tabId, found.flat());
        update(tabId, () => ({
          views: withExtras(tabId),
          loading: false,
          loaded: true,
          error: null,
        }));
        watchFiles();
      } catch (error) {
        if (generations.get(tabId) === generation)
          update(tabId, () => ({ loading: false, loaded: true, error }));
      }
    },

    async refreshAfterBuild(tabId) {
      await get().load(tabId, true);
      const workspace = tabOf(tabId)?.workspace;
      const configuration = buildConfiguration(
        configurationOf(useBuild.getState().tabs[tabId], workspace ?? null),
      );
      // One listing at a time, in the background (each one starts a test host).
      for (const view of get().tabs[tabId]?.views ?? []) {
        if (!isDotnet(view.project)) continue;
        try {
          const extra = await backend.testsList(view.root, view.project, configuration);
          if (addExtras(tabId, view.key, extra))
            update(tabId, () => ({ views: withExtras(tabId) }));
        } catch {
          // A listing that fails (no SDK, timeout) only leaves the tests of the sources.
        }
      }
    },

    async run(tabId, selections, options = {}) {
      const debug = !!options.debug;
      const coverage = !!options.coverage;
      const tab = tabOf(tabId);
      const workspace = tab?.workspace;
      if (!workspace || !selections.length) return;
      if (get().tabs[tabId]?.run) {
        notify.info(t('tests.busy'));
        return;
      }
      if (coverage) {
        if (debug) {
          notify.info(t('coverage.notWithDebug'));
          return;
        }
        // The projects without coverage are left out, and said.
        for (const { view } of selections) {
          const why = coverageBlocker(view.project);
          if (why) notify.info(t(`coverage.unavailable.${why}`, { name: view.project.name }));
        }
        selections = selections.filter((s) => !coverageBlocker(s.view.project));
        if (!selections.length || !(await acceptTerms(selections))) return;
        followDownloads();
        useCoverage.getState().begin(tabId);
      }
      if (debug) {
        // One project, under one debugger.
        selections = selections.slice(0, 1);
        const blocked = debugUnavailableText(debugBlocker(selections[0].view.project), t);
        if (blocked) {
          notify.info(blocked);
          return;
        }
        if (useDebug.getState().tabs[tabId]?.sessions.length) {
          notify.info(t('tests.debugBusy'));
          return;
        }
      }
      cancelled.delete(tabId);
      const keys = selections.map((s) => s.view.key);
      update(tabId, () => ({
        run: { projects: keys, current: null, debug, coverage },
        last: null,
      }));
      // Queued: every selected test, until its project runs.
      for (const { view, tests } of selections)
        setStates(tabId, view.key, (states) =>
          Object.fromEntries(
            (tests ?? view.project.tests).map((test) => [
              test.id,
              { ...(states[test.id] ?? { results: [] }), status: 'queued' as const },
            ]),
          ),
        );
      const restore = (selection: ProjectSelection) =>
        setStates(tabId, selection.view.key, (states) =>
          Object.fromEntries(
            Object.entries(states)
              .filter(([, state]) => isBusy(state.status))
              .map(([id, state]) => [
                id,
                state.results.length ? { ...state, status: statusOfResults(state) } : null,
              ]),
          ),
        );

      // .NET: built first (one project, or the whole solution for several).
      let noBuild = false;
      const configuration = buildConfiguration(
        configurationOf(useBuild.getState().tabs[tabId], workspace),
      );
      const dotnetProjects = [
        ...new Set(selections.filter((s) => isDotnet(s.view.project)).map((s) => s.view)),
      ];
      if (dotnetProjects.length && isBuildable(workspace)) {
        const outcome = await buildAndWait(
          tabId,
          dotnetProjects.length === 1 ? dotnetProjects[0].project.path : undefined,
        );
        if (outcome !== 'succeeded') {
          if (outcome === 'failed') notify.error(t('tests.buildFailed'));
          selections.forEach(restore);
          update(tabId, () => ({ run: null }));
          return;
        }
        noBuild = true;
      }

      const total: RunSummary = {
        passed: 0,
        failed: 0,
        skipped: 0,
        durationMs: 0,
        cancelled: false,
      };
      for (const selection of selections) {
        if (cancelled.has(tabId) || !tabOf(tabId)) {
          total.cancelled = true;
          restore(selection);
          continue;
        }
        update(tabId, (t) => ({ run: t.run && { ...t.run, current: selection.view.key } }));
        setStates(tabId, selection.view.key, (states) =>
          Object.fromEntries(
            Object.entries(states)
              .filter(([, state]) => state.status === 'queued')
              .map(([id, state]) => [id, { ...state, status: 'running' as const }]),
          ),
        );
        const summary = await runProject(tabId, selection, {
          debug,
          coverage,
          noBuild: noBuild && isDotnet(selection.view.project),
          configuration,
        });
        restore(selection);
        if (!summary) continue;
        total.passed += summary.passed;
        total.failed += summary.failed;
        total.skipped += summary.skipped;
        total.durationMs += summary.durationMs;
        if (summary.cancelled) {
          total.cancelled = true;
          cancelled.add(tabId);
        }
      }
      update(tabId, () => ({ run: null, last: total }));
      // The results come forward (the Output panel took the place during the run): the
      // coverage after a run with coverage, else the tests.
      const covered = coverage && !!useCoverage.getState().tabs[tabId]?.projects.length;
      if (!total.cancelled) useLayout.getState().show(covered ? 'coverage' : 'tests');
      // Notification centre (issue #68): the end of the run, a toast when tests failed.
      if (!total.cancelled && total.passed + total.failed + total.skipped > 0) {
        const failed = total.failed > 0;
        notify.event(
          failed ? 'error' : 'success',
          t(failed ? 'ui.notifications.events.testsFailed' : 'ui.notifications.events.testsPassed'),
          {
            detail: (['passed', 'failed', 'skipped'] as const)
              .map((k) => t(`tests.summary.${k}`, { count: total[k] }))
              .join(' · '),
            source: workspace.name,
            toast: failed,
            action: { label: t('ui.notifications.actions.tests'), panel: 'tests' },
          },
        );
      }
    },

    runAll(tabId, options) {
      const views = get().tabs[tabId]?.views ?? [];
      return get().run(
        tabId,
        views
          // With coverage: the projects that have some (the others are not said, one by one).
          .filter((view) => !options?.coverage || !coverageBlocker(view.project))
          .map((view) => ({ view, tests: null })),
        options,
      );
    },

    runFailed(tabId) {
      const tab = get().tabs[tabId];
      const selections = tab ? failedSelections(tab.views, tab.states) : [];
      if (!selections.length) {
        notify.info(t('tests.noFailed'));
        return Promise.resolve();
      }
      return get().run(tabId, selections);
    },

    async runFile(tabId, location, debug, coverage) {
      await get().load(tabId);
      const selections = fileSelections(get().tabs[tabId]?.views ?? [], location);
      if (!selections.length) {
        notify.info(t('tests.noneInFile'));
        return;
      }
      await get().run(tabId, selections, { debug, coverage });
    },

    cancel(tabId) {
      const tab = get().tabs[tabId];
      if (!tab?.run) return;
      cancelled.add(tabId);
      const view = tab.views.find((v) => v.key === tab.run?.current);
      // A JavaScript run under the debugger: the session goes, even while it starts. Karma runs
      // as a process (its page under the debugger): the process goes, then its page.
      const karma = view?.project.framework === 'karma';
      if (tab.run.debug && view && !isDotnet(view.project) && !karma) jsTestDebugger()?.stop(tabId);
      else if (tab.run.current) useOutput.getState().stop(tabId, testChannel(tab.run.current));
      else useBuild.getState().cancel(tabId);
    },

    select: (tabId, key) => update(tabId, () => ({ selected: key })),
  };
});

/** Status of a test from its last results (after a cancelled run). */
function statusOfResults(state: TestState) {
  if (state.results.some((r) => r.outcome === 'failed')) return 'failed' as const;
  if (state.results.some((r) => r.outcome === 'passed')) return 'passed' as const;
  return 'skipped' as const;
}

/** Tests state of a tab (React tip: a narrow selector, a stable empty value). */
export const useTabTests = (tabId: string) => useTests((s) => s.tabs[tabId] ?? EMPTY);

/** Discovered tests of a file (a location of the workspace), with their project. */
export function testsOfFile(tabId: string, location: string) {
  const tab = useTests.getState().tabs[tabId];
  if (!tab) return [];
  return tab.views.flatMap((view) =>
    view.project.tests
      .filter((test) => test.file && view.prefix + test.file === location)
      .map((test) => ({ view, test, state: tab.states[view.key]?.[test.id] })),
  );
}

/* ── Refreshes ─────────────────────────────────────────────────────────── */

/** A file whose change may add or remove tests. */
const TEST_FILE = /\.(cs|fs)$|\.(test|spec|e2e-spec)\.[cm]?[jt]sx?$|__tests__\//;

function scheduleRefresh(tabId: string) {
  const timer = refreshTimers.get(tabId);
  if (timer) clearTimeout(timer);
  refreshTimers.set(
    tabId,
    setTimeout(() => {
      refreshTimers.delete(tabId);
      if (useTests.getState().tabs[tabId]?.loaded) void useTests.getState().load(tabId, true);
    }, 700),
  );
}

let watching = false;
/** Changes on disk (the watcher of each tab): a changed test file refreshes the discovery. */
function watchFiles() {
  if (watching) return;
  watching = true;
  backend.onFsEvent((event) => {
    const tabId = event.tabId.split('@')[0];
    if (!useTests.getState().tabs[tabId]?.loaded) return;
    if (event.files?.some((file) => TEST_FILE.test(file))) scheduleRefresh(tabId);
  });
}

// A successful build refreshes the tests (and lists the .NET ones); the end of the MSBuild
// evaluations too (package references known: test projects found from Directory.Packages).
useBuild.subscribe((state, previous) => {
  for (const [tabId, build] of Object.entries(state.tabs)) {
    const before = previous.tabs[tabId]?.result;
    if (!build.result || build.result === before) continue;
    if (build.result.status !== 'succeeded' || build.result.action === 'clean') continue;
    if (useTests.getState().tabs[tabId]?.loaded) void useTests.getState().refreshAfterBuild(tabId);
  }
});
useDotnet.subscribe((state, previous) => {
  for (const [tabId, dotnet] of Object.entries(state.tabs))
    if (previous.tabs[tabId]?.running && !dotnet.running) scheduleRefresh(tabId);
});

// A closed tab forgets its tests (its processes are stopped by store/output.ts).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((tab) => tab.id));
  for (const tab of previous.tabs) {
    const changed = state.tabs.find((t) => t.id === tab.id)?.workspace !== tab.workspace;
    if (open.has(tab.id) && !changed) continue;
    discovered.delete(tab.id);
    extras.delete(tab.id);
    generations.delete(tab.id);
  }
  const tabs = useTests.getState().tabs;
  const kept = Object.fromEntries(
    Object.entries(tabs).filter(([id]) => {
      if (!open.has(id)) return false;
      const before = previous.tabs.find((t) => t.id === id)?.workspace;
      return state.tabs.find((t) => t.id === id)?.workspace === before;
    }),
  );
  if (Object.keys(kept).length !== Object.keys(tabs).length) useTests.setState({ tabs: kept });
});

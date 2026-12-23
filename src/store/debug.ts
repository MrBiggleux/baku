// Debugging of each main tab (issues #42, #43, ADR 0009: a tab owns its sessions, stopped with
// it).
//
// What F5 starts (remembered per workspace): the startup project, or an entry of the
// workspace's `.baku/launch.json` (store/launchConfigs.ts): a .NET project, a Node.js program,
// a browser, or a compound of several started together (an ASP.NET API, `ng serve`, Chrome),
// stopped together. A .NET project is built first (store/build.ts), its launch profile read
// (`Properties/launchSettings.json`), its program found (MSBuild's `TargetPath` through the
// workspace host, or `bin/<config>/<tfm>/…`); Node.js and the browsers run under js-debug. Each
// session gets the breakpoints of the files its adapter handles (store/breakpoints.ts). The
// program's output goes to a "Debug" channel of the Output panel (one per launched session);
// the debug console keeps the adapter's messages, the logpoints and the evaluations.
//
// A tab may hold several sessions: the roots it started, and js-debug's child sessions (a Node
// process, a page) under them. One is focused: the toolbar, the stepping commands, the
// Variables and Watch panels and the editor's current line follow it; a session that stops
// takes the focus. When it stops, the threads and the stack of the stopped thread are read, the
// top frame of the user's code is selected and shown in the editor (src/editor/debug.ts).
//
// Web projects (issue #67): a launch profile that opens the browser opens its page once the
// server answers; a legacy ASP.NET application (IIS Express) is listed but not started. Attach
// to a process: .NET processes under netcoredbg, Node.js ones under js-debug; the picker's view
// (my processes or all, sorting, widths) is saved with the choices.
//
// Issue #73: the framework of a multi-targeted startup project (built with `-f`, its program
// in that framework's folder), "Just My Code" from the settings (a change restarts the launched
// sessions: neither adapter changes it while running), exception settings per type
// (lib/debug/exceptions.ts), run to cursor (a temporary breakpoint, then continue: neither
// netcoredbg nor js-debug supports `gotoTargets`) and set next statement (DAP `goto`, offered
// only when the adapter announces `supportsGotoTargetsRequest`).
//
// The tests store debugs Vitest and Jest runs through `launchTests` (issue #47, registered
// with lib/tests/debug.ts): the runner's command as a `pwa-node` launch, its output in the
// test run's own channel rather than a "Debug" one (`ng test` too, for Vitest under Angular's
// unit-test builder); a Karma run of Angular's builders gets its page opened in Chrome through
// `launchTestPage` (issue #48), Karma's served folders mapped to the workspace.
//
// Sketches (E-M4, ADR 0019): the title bar's Debug, F5 in a workspace of sketches without a
// .NET startup project, or an `arduino` configuration compile the sketch for its board
// (`--optimize-for-debug`, store/boards.ts), then probe-rs writes it to the board through the
// probe and debugs it; the engine finds the ELF and the chip (`arduino-cli debug --info`).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { runName } from '../lib/debug/argumentSets';
import { startupArguments } from './argumentSets';
import { isEngineError, t } from '../i18n';
import { askConfirm } from '../lib/confirm';
import { decompiledLocation } from '../lib/decompiled';
import { decompileAccepted } from '../lib/decompileNotice';
import { backend } from '../lib/backend';
import {
  byFile,
  mergeRuntimes,
  runtimeOf,
  specOf,
  type Breakpoint,
  type BreakpointRuntime,
} from '../lib/debug/breakpoints';
import {
  arduinoConfig,
  compoundOf,
  handles,
  isJs,
  jsConfig,
  membersOf,
  waitsForServer,
  type LaunchKey,
} from '../lib/debug/configurations';
import {
  browserUrl,
  buildConfiguration,
  folderOf,
  frameworkOf,
  isNetFramework,
  launchConfig,
  onWindows,
  profileOf,
  programOf,
  startupBlocker,
  startupOf,
  startupProjects,
} from '../lib/debug/launch';
import { exceptionConfigFor } from '../lib/debug/exceptions';
import { DEFAULT_PROCESS_VIEW, validProcessView, type ProcessView } from '../lib/debug/processes';
import { toWorkspacePath } from '../lib/diagnostics';
import { absolutePath } from '../lib/editorActions';
import { openLocation } from '../lib/navigation';
import { joinPath } from '../lib/tasks';
import { registerJsTestDebugger } from '../lib/tests/debug';
import type {
  CompoundConfiguration,
  LaunchConfiguration,
  DapEvaluation,
  DapScope,
  DapStackFrame,
  DapThread,
  DapVariable,
  DebugConfig,
  DebugEvent,
  DebugType,
  InstallProgress,
  ProcessInfo,
  ProcessSpec,
  TestDebugPage,
  Workspace,
} from '../lib/types';
import { useBoards, type DebugTarget } from './boards';
import { breakpointsOf, useBreakpoints } from './breakpoints';
import { configurationOf, upToDate, useBuild } from './build';
import { evaluationFor, useDotnet } from './dotnet';
import { useLanguages } from './languages';
import { ensureDevCertificate } from './devCertificate';
import { useLaunchConfigs } from './launchConfigs';
import { useLayout } from './layout';
import { useOutput } from './output';
import { unloadedOf } from './projectLoad';
import { useSettings } from './settings';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export type DebugStatus =
  'building' | 'downloading' | 'starting' | 'running' | 'stopped' | 'stopping';

/** Why the program is paused. */
export interface StopInfo {
  /** `breakpoint`, `step`, `exception`, `pause`, `entry`… */
  reason: string;
  threadId: number | null;
  description?: string;
  /** Exception: its type and message. */
  text?: string;
}

export interface DebugSession {
  /** Engine id (also the id of its program output): chosen by the UI for the sessions it starts, by the engine for js-debug's children. */
  id: string;
  /** js-debug's child sessions: the session that spawned it. */
  parentId: string | null;
  type: DebugType;
  /** Launch profile, configuration, process or page name. */
  name: string;
  /** Startup project, process or configuration. */
  target: string;
  attach: boolean;
  status: DebugStatus;
  /** The engine announced it (`started`): it takes requests. */
  started: boolean;
  /** Download of the debug adapter (first use). */
  download: InstallProgress | null;
  capabilities: Record<string, unknown>;
  stop: StopInfo | null;
  threads: DapThread[];
  threadId: number | null;
  frames: DapStackFrame[];
  /** Selected frame (frame ids start at 0 with netcoredbg). */
  frameId: number | null;
  /** Incremented when the program stops or runs again: values read before are outdated. */
  generation: number;
  /** Process id of the program (the adapter's `process` event); `null` until it is known. */
  pid: number | null;
  /** Compound configuration the session belongs to (its name). */
  group: string | null;
  /** Stopping or ending one session of the group stops the others. */
  stopAll: boolean;
  /** What started it (restart); `null` for an attach to a process. */
  launch: LaunchKey | null;
}

export type ConsoleKind = 'output' | 'error' | 'input' | 'result' | 'logpoint' | 'info';

export interface ConsoleLine {
  id: number;
  kind: ConsoleKind;
  text: string;
}

interface TabDebug {
  /** Roots and child sessions, each child after its parent. */
  sessions: readonly DebugSession[];
  /** Focused session (`null`: the first stopped, else the first that runs code). */
  focus: string | null;
  console: readonly ConsoleLine[];
}

/** What F5 starts in a workspace: the startup project and its launch profile, or an entry of `launch.json`. */
export interface DebugChoice {
  project: string | null;
  profile: string | null;
  /** `startup` (or absent): the startup project. */
  launch?: LaunchKey | null;
  /** Target framework of a multi-targeted startup project (issue #73); `null`: the first. */
  framework?: string | null;
}

/** Output channel of the program being debugged (a launch configuration: `debug:<name>`). */
export const DEBUG_CHANNEL = 'debug';
/** Lines kept in the debug console. */
const MAX_CONSOLE = 5_000;

const NO_SESSIONS: readonly DebugSession[] = [];
const EMPTY: TabDebug = { sessions: NO_SESSIONS, focus: null, console: [] };
const NO_CHOICE: DebugChoice = { project: null, profile: null, launch: null };
const NO_WATCHES: readonly string[] = [];

interface DebugState {
  tabs: Record<string, TabDebug>;
  /** By workspace path (saved). */
  choices: Record<string, DebugChoice>;
  /** Watch expressions by workspace path (saved). */
  watches: Record<string, string[]>;
  /** Tab whose "attach to a process" dialog is open. */
  attachTab: string | null;
  /** What the "attach to a process" table shows (saved). */
  attachView: ProcessView;

  /** F5: starts what is chosen for the workspace, or continues the paused program. */
  start(tabId: string): Promise<void>;
  /** Starts an entry: the startup project, a launch configuration or a compound. */
  startLaunch(tabId: string, key: LaunchKey): Promise<void>;
  /** Attaches the debugger to a process. */
  attach(tabId: string, process: ProcessInfo): Promise<void>;
  /**
   * Launches a test runner's command under js-debug (Vitest, Jest: lib/tests/debug.ts). Resolves
   * with the session id, also the id of its output and exit as process events (the caller's
   * Output channel follows them); rejects when it cannot start (`cancelled` when stopped first).
   */
  launchTests(tabId: string, spec: ProcessSpec, name: string): Promise<string>;
  /**
   * Opens the page of a debugged Karma run in Chrome under js-debug (issue #48: Karma started
   * without a browser of its own); resolves with the session id, rejects as `launchTests`.
   */
  launchTestPage(
    tabId: string,
    page: TestDebugPage & { url: string },
    name: string,
  ): Promise<string>;
  /** Stops every session of the tab. */
  stop(tabId: string): void;
  /** Stops a session (its root, and the rest of its compound when it stops all). */
  stopSession(tabId: string, sessionId: string): void;
  restart(tabId: string): void;
  resume(tabId: string): void;
  pause(tabId: string): void;
  step(tabId: string, kind: 'next' | 'stepIn' | 'stepOut'): void;
  /** Focuses a session (the call stack): the panels and the commands follow it. */
  focus(tabId: string, sessionId: string): void;
  selectThread(tabId: string, threadId: number): Promise<void>;
  selectFrame(tabId: string, frameId: number, reveal?: boolean, sessionId?: string): void;
  /** Evaluates an expression in the selected frame (`context`: `watch`, `hover`, `repl`). */
  evaluate(tabId: string, expression: string, context: string): Promise<DapEvaluation>;
  /** Scopes of the selected frame (Locals…). */
  scopes(tabId: string): Promise<DapScope[]>;
  /** Children of a value (`variablesReference`). */
  variables(tabId: string, ref: number): Promise<DapVariable[]>;
  /** Debug console: evaluates what the user typed. */
  consoleEvaluate(tabId: string, expression: string): Promise<void>;
  clearConsole(tabId: string): void;
  setChoice(workspace: string, choice: Partial<DebugChoice>): void;
  setWatches(workspace: string, watches: string[]): void;
  showAttach(tabId: string | null): void;
  setAttachView(change: Partial<ProcessView>): void;
  /** Sends the breakpoints changed since the last time to the sessions of a tab. */
  sync(tabId: string): void;
  /**
   * Runs to a line (issue #73): a temporary breakpoint there, removed at the next stop, then
   * continue; without a session, debugging starts with it.
   */
  runToCursor(tabId: string, path: string, line: number): Promise<void>;
  /** Moves the paused thread's next statement to a line (DAP `goto`), when the adapter can. */
  setNextStatement(tabId: string, path: string, line: number): Promise<void>;
  /** "Just My Code" on or off; the launched sessions restart to apply it. */
  setJustMyCode(tabId: string, on: boolean): void;
}

let nextLine = 1;
let nextRequest = 1;
let nextSession = 1;
/** Breakpoints last sent to each session, by session id: files (JSON by location), others. */
const sent = new Map<
  string,
  { files: Map<string, string>; functions: string; exceptions: string }
>();
/** What each session says about the breakpoints, by session id (merged into the store). */
const runtimes = new Map<string, Record<string, BreakpointRuntime>>();
/** Tabs whose sessions must start again once they have all ended (restart), and what. */
const restarting = new Map<string, LaunchKey>();
/** Sessions stopped before the engine started them. */
const cancelled = new Set<string>();
/** Run to cursor: the temporary breakpoint of each tab, until its sessions stop. */
const runTo = new Map<string, { path: string; line: number }>();
/** Id of the temporary breakpoint of "run to cursor". */
const RUN_TO_ID = 'run-to-cursor';

/**
 * Why "set next statement" is not offered for a session (`null`: it is): netcoredbg 3.2 and
 * js-debug 1.140 do not support `gotoTargets` (their `initialize` answers, issue #73).
 */
export function setNextBlocker(session: DebugSession | null): 'notPaused' | 'unsupported' | null {
  if (!session?.started || session.status !== 'stopped') return 'notPaused';
  return session.capabilities.supportsGotoTargetsRequest ? null : 'unsupported';
}
let listening = false;

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** A DAP request to a session. */
function dap<T>(sessionId: string, command: string, args: unknown = {}): Promise<T> {
  return backend.debugRequest(sessionId, command, args, nextRequest++) as Promise<T>;
}

/** A .NET frame without source the assembly explorer can decompile (ADR 0015). */
export const canDecompile = (session: DebugSession, frame: DapStackFrame) =>
  session.type === 'dotnet' && !frame.source?.path && frame.moduleId !== undefined;

/**
 * Location of a frame in the workspace of a tab (`null`: outside, or no source); a source of
 * generated symbols (ADR 0015) is a read-only `decompiled:` document.
 */
export function frameLocation(workspace: Workspace | null | undefined, frame: DapStackFrame) {
  const path = frame.source?.path;
  if (!workspace || !path) return null;
  if (frame.source?.origin === 'decompiled') return decompiledLocation(path);
  return toWorkspacePath(workspace.root, workspace.root, path, workspace.attached);
}

const hasChildren = (sessions: readonly DebugSession[], id: string) =>
  sessions.some((s) => s.parentId === id);

/** The first session under `session` that runs code itself (js-debug's launcher does not). */
function leafOf(sessions: readonly DebugSession[], session: DebugSession): DebugSession {
  let current = session;
  for (;;) {
    const child = sessions.find((s) => s.parentId === current.id);
    if (!child) return current;
    current = child;
  }
}

/** The focused session of a tab: the chosen one, else the first stopped, else the first that runs code. */
export function focusedOf(tab: TabDebug | undefined): DebugSession | null {
  const sessions = tab?.sessions ?? NO_SESSIONS;
  if (!sessions.length) return null;
  const chosen = tab?.focus ? sessions.find((s) => s.id === tab.focus) : undefined;
  if (chosen) return leafOf(sessions, chosen);
  return (
    sessions.find((s) => s.status === 'stopped') ??
    sessions.find((s) => !hasChildren(sessions, s.id) && s.started) ??
    sessions[0]
  );
}

/** Depth of a session in the tree of its tab (0: a root). */
export function depthOf(sessions: readonly DebugSession[], session: DebugSession): number {
  let depth = 0;
  let parent = session.parentId;
  while (parent) {
    depth++;
    parent = sessions.find((s) => s.id === parent)?.parentId ?? null;
  }
  return depth;
}

/** The root of a session. */
function rootOf(sessions: readonly DebugSession[], session: DebugSession): DebugSession {
  let current = session;
  while (current.parentId) {
    const parent = sessions.find((s) => s.id === current.parentId);
    if (!parent) break;
    current = parent;
  }
  return current;
}

/** A session and everything under it. */
function subtree(sessions: readonly DebugSession[], id: string): Set<string> {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of sessions)
      if (s.parentId && ids.has(s.parentId) && !ids.has(s.id)) {
        ids.add(s.id);
        grew = true;
      }
  }
  return ids;
}

/** The sessions with a child inserted after its parent's last descendant. */
function withChild(sessions: readonly DebugSession[], child: DebugSession): DebugSession[] {
  const family = subtree(sessions, child.parentId!);
  let at = -1;
  sessions.forEach((s, i) => {
    if (family.has(s.id)) at = i;
  });
  const out = [...sessions];
  out.splice(at + 1, 0, child);
  return out;
}

/** Publishes the breakpoints' state merged across every session. */
function publishRuntime() {
  useBreakpoints.getState().replaceRuntime(mergeRuntimes([...runtimes.values()]));
}

/**
 * Waits for the end of the build of a project of a tab (`framework`: of a multi-targeted one);
 * its result (`null`: it did not run).
 */
export async function buildAndWait(
  tabId: string,
  project: string,
  framework?: string | null,
): Promise<'succeeded' | 'failed' | null> {
  // Nothing changed since the last successful build: no `dotnet build` at all.
  if (await upToDate(tabId, project, framework)) return 'succeeded';
  if (!(await freeOutputs(tabId))) return null;
  return runBuild(tabId, project, framework);
}

/** Longest wait for the programs stopped before a build to end. */
const STOP_WAIT_MS = 15_000;

/**
 * The programs of a tab that run (debugged or run without debugging) lock their files: a build
 * would fail on them. As Visual Studio does, the user is asked to stop them first; false when
 * they keep running (the start is given up).
 */
async function freeOutputs(tabId: string): Promise<boolean> {
  const { useRun } = await import('./run');
  const sessions = () =>
    (useDebug.getState().tabs[tabId]?.sessions ?? []).filter(
      (s) => !s.parentId && !s.attach && s.type === 'dotnet' && s.status !== 'building',
    );
  const runs = () => (useRun.getState().tabs[tabId] ?? []).filter((r) => r.status === 'running');
  if (!sessions().length && !runs().length) return true;
  const names = [...sessions().map((s) => s.target || s.name), ...runs().map((r) => r.name)];
  const stop = await askConfirm({
    title: t('debug.locked.title'),
    message: t('debug.locked.message', { names: [...new Set(names)].join(', ') }),
    confirmLabel: t('debug.locked.stop'),
  });
  if (!stop) return false;
  for (const session of sessions()) useDebug.getState().stopSession(tabId, session.id);
  if (runs().length) useRun.getState().stop(tabId);
  const deadline = Date.now() + STOP_WAIT_MS;
  while ((sessions().length || runs().length) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 200));
  return true;
}

/** Runs the build of a project and waits for its end. */
function runBuild(
  tabId: string,
  project: string,
  framework?: string | null,
): Promise<'succeeded' | 'failed' | null> {
  const before = useBuild.getState().tabs[tabId]?.result ?? null;
  return new Promise((resolve) => {
    void useBuild
      .getState()
      .build(tabId, 'build', project, framework ? { framework } : undefined)
      .then(() => {
        const check = () => {
          const build = useBuild.getState().tabs[tabId];
          if (build?.running) return false;
          unsubscribe();
          const result = build?.result ?? null;
          if (!result || result === before || result.status === 'cancelled') resolve(null);
          else resolve(result.status === 'succeeded' ? 'succeeded' : 'failed');
          return true;
        };
        const unsubscribe = useBuild.subscribe(() => void check());
        check();
      });
  });
}

/** The enabled breakpoints by file, with the temporary one of "run to cursor" of a tab. */
function filesOf(breakpoints: readonly Breakpoint[], tabId?: string): Map<string, Breakpoint[]> {
  const files = byFile(breakpoints);
  const target = tabId ? runTo.get(tabId) : undefined;
  if (target) {
    const list = files.get(target.path) ?? [];
    if (!list.some((b) => b.line === target.line))
      files.set(
        target.path,
        [...list, { id: RUN_TO_ID, ...target, enabled: true }].sort((a, b) => a.line - b.line),
      );
  }
  return files;
}

/** "Just My Code" of the settings (issue #73). */
const justMyCode = () => useSettings.getState().justMyCode;

/** Breakpoints, function breakpoints and exception filters of a workspace for an adapter. */
function breakpointsConfig(workspace: Workspace, type: DebugType, tabId?: string) {
  const { breakpoints, functions, exceptions } = breakpointsOf(workspace.path);
  const { filters, options } = exceptionConfigFor(exceptions, type);
  return {
    breakpoints: [...filesOf(breakpoints, tabId)]
      .filter(([path]) => handles(type, path))
      .map(([path, list]) => ({
        path: absolutePath(workspace.root, path),
        breakpoints: list.map(specOf),
      })),
    functionBreakpoints: isJs(type)
      ? []
      : functions
          .filter((f) => f.enabled)
          .map((f) => ({ name: f.name, ...(f.condition ? { condition: f.condition } : {}) })),
    exceptionFilters: filters,
    ...(options.length ? { exceptionFilterOptions: options } : {}),
  };
}

/**
 * What the engine launches for a .NET project of a workspace (relative path) and one of its
 * launch profiles (the first when `profileName` is absent or gone); `framework`: the one of a
 * multi-targeted project. Also what "Run without debugging" starts (store/run.ts).
 */
export async function dotnetConfig(
  tabId: string,
  workspace: Workspace,
  projectPath: string,
  profileName: string | null | undefined,
  framework?: string | null,
): Promise<{ config: DebugConfig; cwd: string; browser: string | null }> {
  const projectFile = joinPath(workspace.root, projectPath);
  const solutionConfiguration = configurationOf(useBuild.getState().tabs[tabId], workspace);
  const configuration = buildConfiguration(solutionConfiguration);
  // Evaluated with the configuration chosen (else `bin/<another configuration>/app.exe`); why
  // it failed (workspace host missing, MSBuild error) is the reason shown when the program
  // cannot be found, rather than a bare "not found".
  const { evaluation, failure } = await evaluationFor(
    tabId,
    workspace,
    projectPath,
    solutionConfiguration,
  );
  const program = programOf(
    projectFile,
    configuration,
    evaluation,
    frameworkOf(evaluation, framework),
  );
  const name = projectPath
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/i, '');
  if (!program) throw failure ?? { code: 'not-found', subject: `${name} (TargetPath)` };
  const profile = profileOf(await backend.launchProfiles(projectFile), profileName);
  const base = launchConfig(projectFile, program, profile);
  await ensureDevCertificate(tabId, folderOf(projectFile), base.env ?? {});
  return {
    config: {
      ...base,
      type: 'dotnet',
      justMyCode: justMyCode(),
      ...breakpointsConfig(workspace, 'dotnet', tabId),
    },
    cwd: base.cwd ?? folderOf(projectFile),
    browser: browserUrl(profile),
  };
}

export const useDebug = create<DebugState>()(
  persist(
    (set, get) => {
      const update = (tabId: string, change: (t: TabDebug) => Partial<TabDebug>) =>
        set((s) => {
          // A closed tab is not brought back by a late event.
          if (!tabOf(tabId)) return s;
          const current = s.tabs[tabId] ?? EMPTY;
          return { tabs: { ...s.tabs, [tabId]: { ...current, ...change(current) } } };
        });
      const sessionsOf = (tabId: string) => get().tabs[tabId]?.sessions ?? NO_SESSIONS;
      const sessionIn = (tabId: string, id: string) =>
        sessionsOf(tabId).find((s) => s.id === id) ?? null;
      const focused = (tabId: string) => focusedOf(get().tabs[tabId]);
      const patch = (
        tabId: string,
        id: string,
        change: (s: DebugSession) => Partial<DebugSession>,
      ) =>
        update(tabId, (t) =>
          t.sessions.some((s) => s.id === id)
            ? { sessions: t.sessions.map((s) => (s.id === id ? { ...s, ...change(s) } : s)) }
            : {},
        );
      /** Forgets a session and its children (ended, or never started). */
      const remove = (tabId: string, id: string) => {
        const gone = subtree(sessionsOf(tabId), id);
        for (const sessionId of gone) {
          sent.delete(sessionId);
          runtimes.delete(sessionId);
        }
        publishRuntime();
        update(tabId, (t) => ({
          sessions: t.sessions.filter((s) => !gone.has(s.id)),
          focus: t.focus && gone.has(t.focus) ? null : t.focus,
        }));
      };
      const print = (tabId: string, kind: ConsoleKind, text: string) =>
        update(tabId, (t) => {
          const console = [...t.console, { id: nextLine++, kind, text }];
          return { console: console.length > MAX_CONSOLE ? console.slice(-MAX_CONSOLE) : console };
        });

      /** Sends the breakpoints that changed since the last time to a session; resolves once answered. */
      function syncSession(tabId: string, session: DebugSession, workspace: Workspace) {
        const { id, type } = session;
        const { breakpoints, functions, exceptions } = breakpointsOf(workspace.path);
        const previous = sent.get(id) ?? { files: new Map(), functions: '', exceptions: '' };
        const files = new Map(
          [...filesOf(breakpoints, tabId)].filter(([path]) => handles(type, path)),
        );
        const pending: Promise<unknown>[] = [];
        const next = new Map<string, string>();
        // js-debug's launcher only passes the breakpoints on to its children: its answers are
        // always "pending".
        const counts = !(isJs(type) && !session.parentId);
        const send = (path: string, list: Breakpoint[]) =>
          backend
            .debugSetBreakpoints(id, absolutePath(workspace.root, path), list.map(specOf))
            .then((answer) => {
              if (!counts || !sessionIn(tabId, id)) return;
              runtimes.set(id, {
                ...runtimes.get(id),
                ...runtimeOf(list, answer.breakpoints ?? []),
              });
              publishRuntime();
            })
            .catch(() => {});
        for (const [path, list] of files) {
          const json = JSON.stringify(list.map(specOf));
          next.set(path, json);
          if (previous.files.get(path) !== json) pending.push(send(path, list));
        }
        for (const path of previous.files.keys())
          if (!files.has(path)) pending.push(send(path, []));
        const enabled = functions
          .filter((f) => f.enabled)
          .map((f) => ({ name: f.name, ...(f.condition ? { condition: f.condition } : {}) }));
        const functionsJson = JSON.stringify(enabled);
        if (
          functionsJson !== previous.functions &&
          session.capabilities.supportsFunctionBreakpoints
        )
          void dap(id, 'setFunctionBreakpoints', { breakpoints: enabled }).catch(() => {});
        const { filters, options } = exceptionConfigFor(exceptions, type);
        const exceptionsJson = JSON.stringify([filters, options]);
        if (exceptionsJson !== previous.exceptions)
          void dap(id, 'setExceptionBreakpoints', {
            filters,
            ...(options.length ? { filterOptions: options } : {}),
          }).catch(() => {});
        sent.set(id, { files: next, functions: functionsJson, exceptions: exceptionsJson });
        return Promise.all(pending).then(() => {});
      }

      /** Sends the breakpoints that changed to every running session of a tab. */
      function syncBreakpoints(tabId: string) {
        const workspace = tabOf(tabId)?.workspace;
        if (!workspace) return Promise.resolve();
        const pending: Promise<void>[] = [];
        for (const session of sessionsOf(tabId))
          if (session.started && session.status !== 'stopping')
            pending.push(syncSession(tabId, session, workspace));
        return Promise.all(pending).then(() => {});
      }

      /**
       * Shows the selected frame of the focused session in the editor: in the workspace, or a
       * .NET frame without source decompiled (ADR 0015) when the user chose it (`asked`), or at
       * a stop once decompiling was accepted (no notice popping up at a pause).
       */
      function reveal(tabId: string, asked = false) {
        const session = focused(tabId);
        const frame = session?.frames.find((f) => f.id === session.frameId);
        const location = frame && frameLocation(tabOf(tabId)?.workspace, frame);
        if (frame && location) openLocation(tabId, location, frame.line, Math.max(1, frame.column));
        else if (session && frame && canDecompile(session, frame))
          if (asked || useLanguages.getState().decompileNoticeAccepted)
            void revealDecompiled(tabId, session, frame);
      }

      /** The frame's method decompiled from its module (netcoredbg's `module` events). */
      async function revealDecompiled(tabId: string, session: DebugSession, frame: DapStackFrame) {
        if (!(await decompileAccepted('debug.stack.notice'))) return;
        const generation = session.generation;
        try {
          const path = await backend.debugModulePath(session.id, String(frame.moduleId));
          if (!path) throw { code: 'not-found', subject: frame.name };
          const document = await backend.assemblyFrame(path, frame.name);
          // Still the frame shown (another stop or frame chosen meanwhile: nothing opens).
          const now = sessionIn(tabId, session.id);
          if (now?.generation !== generation || now.frameId !== frame.id) return;
          openLocation(tabId, decompiledLocation(document.path), document.line ?? 1, 1);
        } catch (error) {
          notify.error(t('debug.stack.decompileFailed'), error);
        }
      }

      async function loadFrames(tabId: string, sessionId: string, threadId: number) {
        const generation = sessionIn(tabId, sessionId)?.generation;
        const answer = await dap<{ stackFrames?: DapStackFrame[] }>(sessionId, 'stackTrace', {
          threadId,
          startFrame: 0,
          levels: 200,
        });
        const session = sessionIn(tabId, sessionId);
        if (!session || session.generation !== generation) return false;
        const frames = answer.stackFrames ?? [];
        const workspace = tabOf(tabId)?.workspace;
        // The first frame of the user's code (an exception thrown in the framework).
        const top = frames.find((f) => frameLocation(workspace, f)) ?? frames[0];
        patch(tabId, sessionId, () => ({ frames, threadId, frameId: top?.id ?? null }));
        return true;
      }

      async function onStopped(tabId: string, event: Extract<DebugEvent, { kind: 'stopped' }>) {
        const id = event.sessionId;
        // Run to cursor: its temporary breakpoint goes at the first stop, wherever it is.
        if (runTo.delete(tabId)) void syncBreakpoints(tabId);
        patch(tabId, id, (s) => ({
          status: 'stopped',
          stop: {
            reason: event.reason,
            threadId: event.threadId ?? null,
            description: event.description,
            text: event.text,
          },
          generation: s.generation + 1,
          frames: [],
          frameId: null,
        }));
        // As Visual Studio: the session that stops comes forward.
        update(tabId, () => ({ focus: id }));
        const generation = sessionIn(tabId, id)?.generation;
        try {
          const { threads = [] } = await dap<{ threads?: DapThread[] }>(id, 'threads');
          if (sessionIn(tabId, id)?.generation !== generation) return;
          patch(tabId, id, () => ({ threads }));
          const threadId = event.threadId ?? threads[0]?.id;
          if (threadId === undefined || !(await loadFrames(tabId, id, threadId))) return;
          if (focused(tabId)?.id === id) reveal(tabId);
          if (event.reason === 'exception') {
            const info = await dap<{ exceptionId?: string; description?: string }>(
              id,
              'exceptionInfo',
              { threadId },
            ).catch(() => null);
            const text = [info?.exceptionId, info?.description].filter(Boolean).join(': ');
            if (text) {
              patch(tabId, id, (s) => ({ stop: s.stop && { ...s.stop, text } }));
              print(tabId, 'error', text);
            }
          }
        } catch {
          // The program ran again meanwhile, or the session ended.
        }
        // As Visual Studio: the debugging windows come forward when the program stops.
        const layout = useLayout.getState();
        layout.show('variables');
        layout.show('callStack');
      }

      function onEnded(tabId: string, event: Extract<DebugEvent, { kind: 'ended' }>) {
        const session = sessionIn(tabId, event.sessionId);
        if (!session) return;
        remove(tabId, session.id);
        if (!session.parentId) {
          const ended =
            event.exitCode === undefined
              ? t('debug.console.ended', { name: session.name })
              : t('debug.console.exited', { name: session.name, code: event.exitCode });
          print(tabId, 'info', ended);
          if (event.error) notify.error(t('debug.failed'), event.error);
          // Notification centre (issue #68): the end of a debug session.
          else
            notify.event('info', ended, {
              action: { label: t('ui.notifications.actions.debugConsole'), panel: 'debugConsole' },
            });
          // The rest of its compound goes with it.
          if (session.group && session.stopAll)
            for (const other of sessionsOf(tabId))
              if (!other.parentId && other.group === session.group) stopRoot(tabId, other);
        }
        if (!sessionsOf(tabId).length) {
          update(tabId, () => ({ focus: null }));
          const again = restarting.get(tabId);
          restarting.delete(tabId);
          if (again) void get().startLaunch(tabId, again);
        }
      }

      function onEvent(event: DebugEvent) {
        const { tabId } = event;
        const session = sessionIn(tabId, event.sessionId);
        if (event.kind === 'download') {
          if (session && !session.started)
            patch(tabId, session.id, () => ({
              status: 'downloading',
              download: event.progress ?? null,
            }));
          return;
        }
        if (event.kind === 'started') {
          if (session)
            patch(tabId, session.id, () => ({
              started: true,
              status: 'running',
              download: null,
              capabilities: event.capabilities,
            }));
          else {
            // A child session of js-debug: a Node process, a page.
            const parent = event.parentId ? sessionIn(tabId, event.parentId) : null;
            if (!parent) return;
            const child: DebugSession = {
              ...newSession({
                id: event.sessionId,
                type: event.type,
                name: event.name,
                target: event.name,
                attach: parent.attach,
                group: parent.group,
                stopAll: parent.stopAll,
                launch: null,
              }),
              parentId: parent.id,
              started: true,
              status: 'running',
              capabilities: event.capabilities,
            };
            update(tabId, (t) => ({
              sessions: withChild(t.sessions, child),
              // The launcher shows nothing: its child takes the focus it had.
              focus: t.focus === parent.id ? child.id : t.focus,
            }));
          }
          // Its answers say which breakpoints are verified (the start sent them already).
          sent.delete(event.sessionId);
          const workspace = tabOf(tabId)?.workspace;
          const current = sessionIn(tabId, event.sessionId);
          if (workspace && current) void syncSession(tabId, current, workspace);
          return;
        }
        if (!session) return;
        switch (event.kind) {
          case 'stopped':
            void onStopped(tabId, event);
            break;
          case 'continued':
            patch(tabId, session.id, (s) => ({
              status: s.status === 'stopping' ? s.status : 'running',
              stop: null,
              frames: [],
              frameId: null,
              generation: s.generation + 1,
            }));
            break;
          case 'output':
            print(tabId, event.category === 'logpoint' ? 'logpoint' : 'output', event.output);
            break;
          case 'breakpoint': {
            const own = runtimes.get(session.id);
            const adapterId = event.breakpoint.id;
            const key =
              own && adapterId !== undefined
                ? Object.keys(own).find((k) => own[k].adapterId === adapterId)
                : undefined;
            if (own && key) {
              runtimes.set(session.id, {
                ...own,
                [key]: {
                  ...own[key],
                  verified: event.breakpoint.verified,
                  ...(event.breakpoint.line ? { line: event.breakpoint.line } : {}),
                },
              });
              publishRuntime();
            }
            break;
          }
          case 'thread':
            patch(tabId, session.id, (s) =>
              event.reason === 'exited'
                ? { threads: s.threads.filter((th) => th.id !== event.threadId) }
                : s.threads.some((th) => th.id === event.threadId)
                  ? {}
                  : { threads: [...s.threads, { id: event.threadId, name: `#${event.threadId}` }] },
            );
            break;
          case 'process':
            patch(tabId, session.id, () => ({ pid: event.pid }));
            break;
          case 'ended':
            onEnded(tabId, event);
            break;
        }
      }

      function listen() {
        if (listening) return;
        listening = true;
        backend.onDebugEvent(onEvent);
      }

      /** Starts a root session in the engine, its program output in its own "Debug" channel. */
      async function launch(
        tabId: string,
        sessionId: string,
        config: DebugConfig,
        target: string,
        cwd: string,
        channel: string,
      ) {
        if (!sessionIn(tabId, sessionId)) return;
        patch(tabId, sessionId, (s) => ({
          status: s.status === 'building' ? 'starting' : s.status,
        }));
        let started = false;
        const begin = async () => {
          const id = await backend.debugStart(tabId, sessionId, config);
          started = true;
          if (cancelled.delete(sessionId)) {
            void backend.debugStop(id).catch(() => {});
            throw { code: 'cancelled', subject: config.name };
          }
          return id;
        };
        // An attach to a .NET process has no output of its own.
        const error =
          config.request === 'attach' && config.type === 'dotnet'
            ? await begin().then(
                () => null,
                (e: unknown) => e,
              )
            : await useOutput.getState().run({
                tabId,
                key: channel,
                kind: 'debug',
                label: t('debug.channel', { name: target }),
                cwd,
                start: begin,
                stop: () => get().stopSession(tabId, sessionId),
                restart: async () => get().restart(tabId),
              });
        if (error) {
          cancelled.delete(sessionId);
          // Not started: nothing else will end it.
          if (!started) remove(tabId, sessionId);
          const code = (error as { code?: string }).code;
          if (code !== 'cancelled') notify.error(t('debug.startFailed'), error);
        }
      }

      const newSession = (fields: {
        id: string;
        type: DebugType;
        name: string;
        target: string;
        attach: boolean;
        group: string | null;
        stopAll: boolean;
        launch: LaunchKey | null;
        status?: DebugStatus;
        pid?: number | null;
      }): DebugSession => ({
        parentId: null,
        status: 'building',
        started: false,
        download: null,
        capabilities: {},
        stop: null,
        threads: [],
        threadId: null,
        frames: [],
        frameId: null,
        generation: 0,
        pid: null,
        ...fields,
      });

      const newId = (tabId: string) => `${tabId}:s${nextSession++}`;

      const threadOf = (session: DebugSession) =>
        session.threadId ?? session.stop?.threadId ?? session.threads[0]?.id ?? 0;

      /** Stops a root session (and, in the engine, its children). */
      function stopRoot(tabId: string, session: DebugSession) {
        if (session.status === 'stopping') return;
        if (!session.started) {
          // Not started yet: the build is cancelled, the download or the start abandoned.
          if (session.status === 'building') useBuild.getState().cancel(tabId);
          else {
            cancelled.add(session.id);
            void backend.debugCancelStart(tabId).catch(() => {});
          }
          remove(tabId, session.id);
          if (!sessionsOf(tabId).length) {
            const again = restarting.get(tabId);
            restarting.delete(tabId);
            if (again) void get().startLaunch(tabId, again);
          }
          return;
        }
        patch(tabId, session.id, () => ({ status: 'stopping' }));
        void backend.debugStop(session.id).catch(() => {});
      }

      /**
       * The page of a launch profile (`launchBrowser`), opened in the system's browser once the
       * server answers, while its session still runs.
       */
      function openWhenServing(tabId: string, sessionId: string, url: string) {
        void backend
          .debugWaitServer(url)
          .then(() => {
            const session = sessionIn(tabId, sessionId);
            if (session && session.status !== 'stopping') return backend.openUrl(url);
          })
          .catch(() => {});
      }

      /** The startup project of the tab, built first. */
      async function startStartup(tabId: string) {
        const tab = tabOf(tabId);
        const workspace = tab?.workspace;
        const projects = startupProjects(
          workspace,
          useDotnet.getState().tabs[tabId]?.projects,
          unloadedOf(workspace?.root),
        );
        const choice = (workspace && get().choices[workspace.path]) || NO_CHOICE;
        const project = startupOf(projects, choice.project);
        if (!workspace || !project) {
          // A workspace of sketches: the title bar's sketch on its board (E-M4).
          if (workspace && useBoards.getState().tabs[tabId]?.sketches.length) {
            await startSketch(tabId);
            return;
          }
          notify.info(t('debug.noProject'));
          return;
        }
        const blocker = startupBlocker(project, onWindows());
        if (blocker) {
          notify.info(t('debug.blocked', { name: project.name }), t(`debug.blockers.${blocker}`));
          return;
        }
        // A .NET Framework program: netcoredbg would start it in a console of its own and
        // fail (it debugs the CoreCLR only). It runs without debugger, its output in Baku.
        const startEvaluation = useDotnet.getState().tabs[tabId]?.projects[project.path];
        if (isNetFramework(startEvaluation, frameworkOf(startEvaluation, choice.framework))) {
          notify.info(t('debug.netfx.title', { name: project.name }), t('debug.netfx.detail'));
          const { useRun } = await import('./run');
          await useRun.getState().run(tabId);
          return;
        }
        const id = newId(tabId);
        update(tabId, () => ({
          sessions: [
            newSession({
              id,
              type: 'dotnet',
              name: project.name,
              target: project.name,
              attach: false,
              group: null,
              stopAll: false,
              launch: 'startup',
            }),
          ],
          focus: id,
        }));
        const evaluation = useDotnet.getState().tabs[tabId]?.projects[project.path];
        const framework = frameworkOf(evaluation, choice.framework);
        const outcome = await buildAndWait(tabId, project.path, framework);
        if (sessionIn(tabId, id)?.status !== 'building') return;
        if (outcome !== 'succeeded') {
          const go =
            outcome === 'failed' &&
            (await askConfirm({
              title: t('debug.buildFailed.title'),
              message: t('debug.buildFailed.message'),
              confirmLabel: t('debug.buildFailed.confirm'),
            }));
          if (!go) {
            remove(tabId, id);
            return;
          }
        }
        try {
          const found = await dotnetConfig(
            tabId,
            workspace,
            project.path,
            choice.profile,
            framework,
          );
          const { cwd, browser } = found;
          // The chosen argument set replaces the profile's arguments (store/argumentSets.ts).
          const { args, set: chosen } = startupArguments(workspace.path, project.path);
          const config = args ? { ...found.config, args } : found.config;
          patch(tabId, id, () => ({
            name: chosen ? runName(config.name, chosen) : config.name,
          }));
          if (browser) openWhenServing(tabId, id, browser);
          await launch(tabId, id, config, project.name, cwd, DEBUG_CHANNEL);
        } catch (error) {
          remove(tabId, id);
          notify.error(t('debug.startFailed'), error);
        }
      }

      /** A configuration or a compound of `.baku/launch.json`: its .NET projects built first, then every member at once. */
      async function startEntry(tabId: string, key: LaunchKey) {
        const workspace = tabOf(tabId)?.workspace;
        if (!workspace) return;
        const file = await useLaunchConfigs.getState().load(workspace.root);
        const members = membersOf(file, key);
        if (!members.length) {
          notify.info(t('debug.launch.missing'));
          return;
        }
        await startMembers(tabId, key, members, compoundOf(file, key));
      }

      /** The title bar's sketch on its board (E-M4): F5 without a .NET startup project. */
      async function startSketch(tabId: string) {
        const target = await useBoards.getState().sketchTarget(tabId);
        if (!target || sessionsOf(tabId).length) return;
        await startMembers(
          tabId,
          'sketch',
          [{ name: target.name, type: 'arduino' }],
          null,
          new Map([[target.name, target]]),
        );
      }

      /**
       * Starts configurations as the roots of a tab: the .NET projects built and the sketches
       * compiled first (`sketches`: those already resolved, by configuration name).
       */
      async function startMembers(
        tabId: string,
        key: LaunchKey,
        members: readonly LaunchConfiguration[],
        compound: CompoundConfiguration | null,
        sketches = new Map<string, DebugTarget>(),
      ) {
        const workspace = tabOf(tabId)?.workspace;
        if (!workspace) return;
        const roots = members.map((member) =>
          newSession({
            id: newId(tabId),
            type: member.type,
            name: member.name,
            target: member.name,
            attach: (member.request ?? 'launch') === 'attach',
            group: compound?.name ?? null,
            stopAll: compound ? compound.stopAll !== false : false,
            launch: key,
            status:
              member.type === 'dotnet' ||
              (member.type === 'arduino' && (member.request ?? 'launch') === 'launch')
                ? 'building'
                : 'starting',
          }),
        );
        update(tabId, () => ({ sessions: roots, focus: roots[0].id }));
        const alive = () => roots.some((r) => sessionIn(tabId, r.id));
        const giveUp = () => {
          for (const root of roots) remove(tabId, root.id);
        };
        // Sketches: their board, then a build for debugging (an attach debugs what runs).
        for (const member of members) {
          if (member.type !== 'arduino') continue;
          const target =
            sketches.get(member.name) ??
            (await useBoards.getState().sketchTarget(tabId, member.sketch, member.fqbn));
          if (!alive()) return;
          if (!target) return giveUp();
          if ((member.request ?? 'launch') === 'launch' && !member.program) {
            const compiled = await useBoards.getState().compileForDebug(tabId, target);
            if (!alive()) return;
            if (!compiled) return giveUp();
          }
          sketches.set(member.name, target);
        }
        const projects = [
          ...new Set(members.flatMap((m) => (m.type === 'dotnet' && m.project ? [m.project] : []))),
        ];
        let asked = false;
        for (const project of projects) {
          const outcome = await buildAndWait(tabId, project);
          if (!alive()) return;
          if (outcome !== 'succeeded' && !asked) {
            asked = true;
            const go =
              outcome === 'failed' &&
              (await askConfirm({
                title: t('debug.buildFailed.title'),
                message: t('debug.buildFailed.message'),
                confirmLabel: t('debug.buildFailed.confirm'),
              }));
            if (!go) {
              for (const root of roots) remove(tabId, root.id);
              return;
            }
          }
        }
        members.forEach((member, index) => {
          const root = roots[index];
          const channel = `${DEBUG_CHANNEL}:${member.name}`;
          void (async () => {
            if (!sessionIn(tabId, root.id)) return;
            try {
              if (member.type === 'dotnet') {
                const { config, cwd } = await dotnetConfig(
                  tabId,
                  workspace,
                  member.project ?? '',
                  member.profile,
                );
                const own: DebugConfig = {
                  ...config,
                  name: member.name,
                  ...(member.args?.length ? { args: member.args } : {}),
                  env: { ...config.env, ...member.env },
                  stopAtEntry: !!member.stopAtEntry,
                };
                await launch(tabId, root.id, own, member.name, cwd, channel);
              } else if (member.type === 'arduino') {
                const config: DebugConfig = {
                  ...arduinoConfig(member, workspace.root, sketches.get(member.name)!),
                  ...breakpointsConfig(workspace, 'arduino', tabId),
                };
                await launch(
                  tabId,
                  root.id,
                  config,
                  member.name,
                  config.cwd ?? workspace.root,
                  channel,
                );
              } else {
                const config: DebugConfig = {
                  ...jsConfig(member, workspace.root, waitsForServer(member, members)),
                  justMyCode: justMyCode(),
                  ...breakpointsConfig(workspace, member.type, tabId),
                };
                await launch(
                  tabId,
                  root.id,
                  config,
                  member.name,
                  config.cwd ?? workspace.root,
                  channel,
                );
              }
            } catch (error) {
              remove(tabId, root.id);
              // A board probe-rs does not know: `arduino-cli debug` in a terminal (E-M4b).
              const sketch = member.type === 'arduino' && sketches.get(member.name);
              if (sketch && isEngineError(error) && error.code === 'chip-unknown') {
                notify.event('error', t('debug.startFailed'), {
                  error,
                  toast: true,
                  action: { label: t('boards.debugInTerminal'), command: 'boards.debugTerminal' },
                });
              } else notify.error(t('debug.startFailed'), error);
            }
          })();
        });
      }

      /** A root session of the tests store (no "Debug" channel): its id once started. */
      async function launchForTests(
        tabId: string,
        name: string,
        type: DebugType,
        configOf: (workspace: Workspace) => DebugConfig,
      ): Promise<string> {
        listen();
        const workspace = tabOf(tabId)?.workspace;
        if (!workspace) throw { code: 'cancelled', subject: name };
        if (sessionsOf(tabId).length)
          throw { code: 'debug-failed', subject: name, detail: t('tests.debugBusy') };
        const id = newId(tabId);
        update(tabId, () => ({
          sessions: [
            newSession({
              id,
              type,
              name,
              target: name,
              attach: false,
              group: null,
              stopAll: false,
              launch: null,
              status: 'starting',
            }),
          ],
          focus: id,
        }));
        const config = configOf(workspace);
        let started = false;
        try {
          const engineId = await backend.debugStart(tabId, id, config);
          started = true;
          if (cancelled.delete(id)) {
            void backend.debugStop(engineId).catch(() => {});
            throw { code: 'cancelled', subject: name };
          }
          return engineId;
        } catch (error) {
          cancelled.delete(id);
          // Not started: nothing else will end it.
          if (!started) remove(tabId, id);
          throw error;
        }
      }

      return {
        tabs: {},
        choices: {},
        watches: {},
        attachTab: null,
        attachView: DEFAULT_PROCESS_VIEW,

        async start(tabId) {
          listen();
          const tab = get().tabs[tabId];
          if (tab?.sessions.length) {
            const current = focusedOf(tab);
            if (current?.status === 'stopped') get().resume(tabId);
            else {
              const paused = tab.sessions.find((s) => s.status === 'stopped');
              if (paused) {
                get().focus(tabId, paused.id);
                get().resume(tabId);
              }
            }
            return;
          }
          const workspace = tabOf(tabId)?.workspace;
          const choice = (workspace && get().choices[workspace.path]) || NO_CHOICE;
          await get().startLaunch(tabId, choice.launch ?? 'startup');
        },

        async startLaunch(tabId, key) {
          listen();
          if (sessionsOf(tabId).length) return;
          if (key === 'startup') await startStartup(tabId);
          else if (key === 'sketch') await startSketch(tabId);
          else await startEntry(tabId, key);
        },

        async attach(tabId, process) {
          listen();
          const workspace = tabOf(tabId)?.workspace;
          if (!workspace || sessionsOf(tabId).length) return;
          // Node.js under js-debug (its inspector opened by the pid), anything else netcoredbg.
          const type: DebugType = process.kind === 'node' ? 'node' : 'dotnet';
          const id = newId(tabId);
          update(tabId, () => ({
            sessions: [
              newSession({
                id,
                type,
                name: process.name,
                target: `${process.name} (${process.pid})`,
                attach: true,
                pid: process.pid,
                group: null,
                stopAll: false,
                launch: null,
                status: 'starting',
              }),
            ],
            focus: id,
          }));
          await launch(
            tabId,
            id,
            {
              name: process.name,
              type,
              request: 'attach',
              processId: process.pid,
              justMyCode: justMyCode(),
              ...(type === 'node' ? { cwd: workspace.root, workspaceFolder: workspace.root } : {}),
              ...breakpointsConfig(workspace, type, tabId),
            },
            process.name,
            workspace.root,
            DEBUG_CHANNEL,
          );
        },

        launchTests(tabId, spec, name) {
          // The runner as `npm run` scripts are launched: js-debug starts the program, attaches
          // to it and to its workers (child sessions), source maps resolved from the workspace.
          return launchForTests(tabId, name, 'node', (workspace) => ({
            name,
            type: 'node',
            request: 'launch',
            runtimeExecutable: spec.program,
            args: spec.args,
            cwd: spec.cwd,
            env: spec.env ?? {},
            workspaceFolder: workspace.root,
            justMyCode: justMyCode(),
            ...breakpointsConfig(workspace, 'node', tabId),
          }));
        },

        launchTestPage(tabId, page, name) {
          // Karma's page in a Chrome of js-debug's (issue #48): the specs run in it from the
          // start, its bundles' source maps resolved through Karma's served folders.
          return launchForTests(tabId, name, 'chrome', (workspace) => ({
            name,
            type: 'chrome',
            request: 'launch',
            url: page.url,
            webRoot: page.webRoot,
            pathMapping: page.pathMapping,
            cwd: page.webRoot,
            workspaceFolder: workspace.root,
            justMyCode: justMyCode(),
            ...breakpointsConfig(workspace, 'chrome', tabId),
          }));
        },

        stop(tabId) {
          for (const session of sessionsOf(tabId)) if (!session.parentId) stopRoot(tabId, session);
        },

        stopSession(tabId, id) {
          const sessions = sessionsOf(tabId);
          const session = sessions.find((s) => s.id === id);
          if (!session) return;
          const root = rootOf(sessions, session);
          if (root.group && root.stopAll) {
            for (const other of sessions)
              if (!other.parentId && other.group === root.group) stopRoot(tabId, other);
          } else stopRoot(tabId, root);
        },

        restart(tabId) {
          const roots = sessionsOf(tabId).filter((s) => !s.parentId);
          if (!roots.length) {
            void get().start(tabId);
            return;
          }
          const key = roots.find((r) => r.launch)?.launch;
          if (!key) return;
          restarting.set(tabId, key);
          get().stop(tabId);
        },

        resume(tabId) {
          const session = focused(tabId);
          if (!session?.started || session.status !== 'stopped') return;
          const threadId = threadOf(session);
          patch(tabId, session.id, () => ({
            status: 'running',
            stop: null,
            frames: [],
            frameId: null,
          }));
          void dap(session.id, 'continue', { threadId }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        pause(tabId) {
          const session = focused(tabId);
          if (!session?.started || session.status !== 'running') return;
          void dap(session.id, 'pause', { threadId: threadOf(session) }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        step(tabId, kind) {
          const session = focused(tabId);
          if (!session?.started || session.status !== 'stopped') return;
          const threadId = threadOf(session);
          patch(tabId, session.id, () => ({ status: 'running', stop: null }));
          void dap(session.id, kind, { threadId }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        focus(tabId, id) {
          if (!sessionIn(tabId, id) || get().tabs[tabId]?.focus === id) return;
          update(tabId, () => ({ focus: id }));
          reveal(tabId);
        },

        async selectThread(tabId, threadId) {
          const session = focused(tabId);
          if (!session?.started || session.status !== 'stopped') return;
          patch(tabId, session.id, () => ({ threadId }));
          if (await loadFrames(tabId, session.id, threadId).catch(() => false)) reveal(tabId);
        },

        selectFrame(tabId, frameId, show = true, id) {
          const target = id ? sessionIn(tabId, id) : focused(tabId);
          if (!target) return;
          update(tabId, (t) => ({
            focus: target.id,
            sessions: t.sessions.map((s) => (s.id === target.id ? { ...s, frameId } : s)),
          }));
          if (show) reveal(tabId, true);
        },

        async evaluate(tabId, expression, context) {
          const session = focused(tabId);
          if (!session?.started) throw { code: 'debug-failed', detail: t('debug.notRunning') };
          return dap<DapEvaluation>(session.id, 'evaluate', {
            expression,
            context,
            ...(session.frameId !== null ? { frameId: session.frameId } : {}),
          });
        },

        async scopes(tabId) {
          const session = focused(tabId);
          if (!session?.started || session.frameId === null) return [];
          const answer = await dap<{ scopes?: DapScope[] }>(session.id, 'scopes', {
            frameId: session.frameId,
          });
          return answer.scopes ?? [];
        },

        async variables(tabId, ref) {
          const session = focused(tabId);
          if (!session?.started) return [];
          const answer = await dap<{ variables?: DapVariable[] }>(session.id, 'variables', {
            variablesReference: ref,
          });
          return answer.variables ?? [];
        },

        async consoleEvaluate(tabId, expression) {
          const text = expression.trim();
          if (!text) return;
          print(tabId, 'input', text);
          try {
            const result = await get().evaluate(tabId, text, 'repl');
            print(
              tabId,
              'result',
              result.type ? `${result.result}  (${result.type})` : result.result,
            );
          } catch (error) {
            const detail = (error as { detail?: string }).detail;
            print(tabId, 'error', detail ?? t('debug.requestFailed'));
          }
        },

        clearConsole: (tabId) => update(tabId, () => ({ console: [] })),
        setChoice: (workspace, choice) =>
          set((s) => ({
            choices: {
              ...s.choices,
              [workspace]: { ...(s.choices[workspace] ?? NO_CHOICE), ...choice },
            },
          })),
        setWatches: (workspace, watches) =>
          set((s) => ({ watches: { ...s.watches, [workspace]: watches } })),
        showAttach: (attachTab) => set({ attachTab }),
        setAttachView: (change) =>
          set((s) => ({ attachView: validProcessView({ ...s.attachView, ...change }) })),
        sync: (tabId) => void syncBreakpoints(tabId),

        async runToCursor(tabId, path, line) {
          const workspace = tabOf(tabId)?.workspace;
          if (!workspace) return;
          runTo.set(tabId, { path, line });
          const sessions = sessionsOf(tabId);
          if (!sessions.length) {
            await get().start(tabId);
            // Nothing started (no startup project, a build declined): no breakpoint left behind.
            if (!sessionsOf(tabId).length) runTo.delete(tabId);
            return;
          }
          await syncBreakpoints(tabId);
          // The paused session that handles the file, else the first paused one.
          const paused =
            sessions.find((s) => s.status === 'stopped' && handles(s.type, path)) ??
            sessions.find((s) => s.status === 'stopped');
          if (paused) {
            get().focus(tabId, paused.id);
            get().resume(tabId);
          }
        },

        async setNextStatement(tabId, path, line) {
          const session = focused(tabId);
          const workspace = tabOf(tabId)?.workspace;
          if (!workspace) return;
          const blocker = setNextBlocker(session);
          if (blocker || !session) {
            notify.info(t('debug.setNext.title'), t(`debug.setNext.${blocker ?? 'notPaused'}`));
            return;
          }
          try {
            const { targets = [] } = await dap<{ targets?: { id: number }[] }>(
              session.id,
              'gotoTargets',
              { source: { path: absolutePath(workspace.root, path) }, line },
            );
            if (!targets[0]) {
              notify.info(t('debug.setNext.title'), t('debug.setNext.noTarget'));
              return;
            }
            // The adapter answers with a `stopped` event (reason `goto`): the stack is read again.
            await dap(session.id, 'goto', { threadId: threadOf(session), targetId: targets[0].id });
          } catch (e) {
            notify.error(t('debug.requestFailed'), e);
          }
        },

        setJustMyCode(tabId, on) {
          useSettings.getState().set({ justMyCode: on });
          const roots = sessionsOf(tabId).filter((s) => !s.parentId);
          if (!roots.length) return;
          // Neither adapter changes it while running: a launched program starts again.
          if (roots.some((r) => r.launch)) get().restart(tabId);
          else notify.info(t('debug.justMyCode.nextTime'));
        },
      };
    },
    {
      name: 'baku.debug',
      version: 1,
      partialize: (s) => ({ choices: s.choices, watches: s.watches, attachView: s.attachView }),
      merge: (saved, current) => {
        const own = (saved ?? {}) as Partial<DebugState>;
        return { ...current, ...own, attachView: validProcessView(own.attachView) };
      },
    },
  ),
);

// Vitest and Jest runs of the tests store are debugged here (issue #47), and the page of a
// Karma run of Angular's builders (issue #48).
registerJsTestDebugger({
  start: (tabId, spec, name) => useDebug.getState().launchTests(tabId, spec, name),
  openPage: (tabId, page, name) => useDebug.getState().launchTestPage(tabId, page, name),
  stop: (tabId) => useDebug.getState().stop(tabId),
});

/** Focused session of a tab (React tip: a narrow selector, `null` when there is none). */
export const useDebugSession = (tabId: string) => useDebug((s) => focusedOf(s.tabs[tabId]));

/** Every session of a tab: roots, and js-debug's children after their parent. */
export const useDebugSessions = (tabId: string) =>
  useDebug((s) => s.tabs[tabId]?.sessions ?? NO_SESSIONS);

/** Debug console of a tab. */
export const useDebugConsole = (tabId: string) =>
  useDebug((s) => s.tabs[tabId]?.console ?? EMPTY.console);

/** Startup choice of a workspace. */
export const useDebugChoice = (workspace: string | null | undefined) =>
  useDebug((s) => (workspace && s.choices[workspace]) || NO_CHOICE);

export const useWatches = (workspace: string | null | undefined) =>
  useDebug((s) => (workspace && s.watches[workspace]) || NO_WATCHES);

/** The active tab's focused session, for the commands. */
export const activeSession = () => {
  const { activeId } = useWorkspace.getState();
  return focusedOf(useDebug.getState().tabs[activeId]);
};

/** The sessions of the active tab (started or starting). */
export const activeSessions = () => {
  const { activeId } = useWorkspace.getState();
  return useDebug.getState().tabs[activeId]?.sessions ?? NO_SESSIONS;
};

// Breakpoints changed while sessions run: the changes are sent to them.
useBreakpoints.subscribe((state, previous) => {
  if (state.workspaces === previous.workspaces) return;
  const { tabs } = useDebug.getState();
  for (const [tabId, tab] of Object.entries(tabs)) {
    const path = tabOf(tabId)?.workspace?.path;
    if (!tab.sessions.some((s) => s.started) || !path) continue;
    if (state.workspaces[path] === previous.workspaces[path]) continue;
    syncLater(tabId);
  }
});

/** Edits in a row (typing a condition) are sent once, after 150 ms of quiet. */
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function syncLater(tabId: string) {
  clearTimeout(timers.get(tabId));
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      useDebug.getState().sync(tabId);
    }, 150),
  );
}

// A closed main tab stops its sessions (the engine knows them by tab, even those starting).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((tab) => tab.id));
  const closed = previous.tabs.filter((tab) => !open.has(tab.id)).map((tab) => tab.id);
  if (!closed.length) return;
  const { tabs } = useDebug.getState();
  for (const tabId of closed) {
    restarting.delete(tabId);
    for (const session of tabs[tabId]?.sessions ?? []) {
      sent.delete(session.id);
      runtimes.delete(session.id);
    }
    void backend.debugStopTab(tabId).catch(() => {});
  }
  publishRuntime();
  if (closed.some((id) => tabs[id]))
    useDebug.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});

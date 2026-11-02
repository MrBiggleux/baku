// Debugging of each main tab (issue #42, ADR 0009: a tab owns its session, stopped with it).
//
// Start (F5): the startup project of the tab is built first (store/build.ts: its output and
// errors as any build), its launch profile read (`Properties/launchSettings.json`), its program
// found (MSBuild's `TargetPath` through the workspace host, or `bin/<config>/<tfm>/…`), then the
// engine starts netcoredbg (downloaded on first use) with the breakpoints of the workspace
// (store/breakpoints.ts). The program's output goes to a "Debug" channel of the Output panel;
// the debug console keeps the adapter's messages, the logpoints and the evaluations.
//
// When the program stops, the threads and the stack of the stopped thread are read, the top
// frame of the user's code is selected and shown in the editor (src/editor/debug.ts draws the
// current line); the Variables and Watch panels read their values for the selected frame.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { askConfirm } from '../lib/confirm';
import { backend } from '../lib/backend';
import {
  byFile,
  exceptionFilters,
  runtimeOf,
  specOf,
  type Breakpoint,
} from '../lib/debug/breakpoints';
import {
  buildConfiguration,
  folderOf,
  launchable,
  launchConfig,
  programOf,
  startupOf,
  startupProjects,
} from '../lib/debug/launch';
import { toWorkspacePath } from '../lib/diagnostics';
import { absolutePath } from '../lib/editorActions';
import { openLocation } from '../lib/navigation';
import { joinPath } from '../lib/tasks';
import type {
  DapEvaluation,
  DapScope,
  DapStackFrame,
  DapThread,
  DapVariable,
  DebugConfig,
  DebugEvent,
  InstallProgress,
  ProcessInfo,
  Workspace,
} from '../lib/types';
import { breakpointsOf, useBreakpoints } from './breakpoints';
import { configurationOf, useBuild } from './build';
import { useDotnet } from './dotnet';
import { useLayout } from './layout';
import { useOutput } from './output';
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
  /** Engine id (also the id of its program output); `null` until the engine started it. */
  id: string | null;
  /** Launch profile or process name. */
  name: string;
  /** Startup project or process. */
  target: string;
  attach: boolean;
  status: DebugStatus;
  /** Download of the debug adapter (first use). */
  download: InstallProgress | null;
  capabilities: Record<string, unknown>;
  stop: StopInfo | null;
  threads: DapThread[];
  threadId: number | null;
  frames: DapStackFrame[];
  /** Selected frame (frame ids start at 0). */
  frameId: number | null;
  /** Incremented when the program stops or runs again: values read before are outdated. */
  generation: number;
}

export type ConsoleKind = 'output' | 'error' | 'input' | 'result' | 'logpoint' | 'info';

export interface ConsoleLine {
  id: number;
  kind: ConsoleKind;
  text: string;
}

interface TabDebug {
  session: DebugSession | null;
  console: readonly ConsoleLine[];
}

/** Startup project and launch profile of a workspace. */
export interface DebugChoice {
  project: string | null;
  profile: string | null;
}

/** Output channel of the program being debugged. */
export const DEBUG_CHANNEL = 'debug';
/** Lines kept in the debug console. */
const MAX_CONSOLE = 5_000;

const EMPTY: TabDebug = { session: null, console: [] };
const NO_CHOICE: DebugChoice = { project: null, profile: null };
const NO_WATCHES: readonly string[] = [];

interface DebugState {
  tabs: Record<string, TabDebug>;
  /** By workspace path (saved). */
  choices: Record<string, DebugChoice>;
  /** Watch expressions by workspace path (saved). */
  watches: Record<string, string[]>;
  /** Tab whose "attach to a process" dialog is open. */
  attachTab: string | null;

  /** F5: starts debugging the startup project, or continues a paused program. */
  start(tabId: string): Promise<void>;
  /** Attaches the debugger to a process. */
  attach(tabId: string, process: ProcessInfo): Promise<void>;
  stop(tabId: string): void;
  restart(tabId: string): void;
  resume(tabId: string): void;
  pause(tabId: string): void;
  step(tabId: string, kind: 'next' | 'stepIn' | 'stepOut'): void;
  selectThread(tabId: string, threadId: number): Promise<void>;
  selectFrame(tabId: string, frameId: number, reveal?: boolean): void;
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
  /** Sends the breakpoints changed since the last time to the session of a tab. */
  sync(tabId: string): void;
}

let nextLine = 1;
let nextRequest = 1;
/** Breakpoints last sent to each session, by session id: files (JSON by location), others. */
const sent = new Map<
  string,
  { files: Map<string, string>; functions: string; exceptions: string }
>();
/** Tabs whose session must start again once it has ended (restart). */
const restarting = new Set<string>();
/** Tabs whose start was cancelled before the engine gave the session id. */
const cancelled = new Set<string>();
let listening = false;

const tabOf = (tabId: string) => useWorkspace.getState().tabs.find((tab) => tab.id === tabId);

/** A DAP request to a session. */
function dap<T>(sessionId: string, command: string, args: unknown = {}): Promise<T> {
  return backend.debugRequest(sessionId, command, args, nextRequest++) as Promise<T>;
}

/** Location of a frame in the workspace of a tab (`null`: outside, or no source). */
export function frameLocation(workspace: Workspace | null | undefined, frame: DapStackFrame) {
  const path = frame.source?.path;
  if (!workspace || !path) return null;
  return toWorkspacePath(workspace.root, workspace.root, path, workspace.attached);
}

/** Waits for the end of the build of a tab; its result (`null`: it did not run). */
function buildAndWait(tabId: string, project: string): Promise<'succeeded' | 'failed' | null> {
  const before = useBuild.getState().tabs[tabId]?.result ?? null;
  return new Promise((resolve) => {
    void useBuild
      .getState()
      .build(tabId, 'build', project)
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
      const patchSession = (tabId: string, change: (s: DebugSession) => Partial<DebugSession>) =>
        update(tabId, (t) =>
          t.session ? { session: { ...t.session, ...change(t.session) } } : {},
        );
      const sessionOf = (tabId: string) => get().tabs[tabId]?.session ?? null;
      const print = (tabId: string, kind: ConsoleKind, text: string) =>
        update(tabId, (t) => {
          const console = [...t.console, { id: nextLine++, kind, text }];
          return { console: console.length > MAX_CONSOLE ? console.slice(-MAX_CONSOLE) : console };
        });

      /** Sends the breakpoints that changed since the last time to the session of a tab. */
      function syncBreakpoints(tabId: string) {
        const session = sessionOf(tabId);
        const workspace = tabOf(tabId)?.workspace;
        if (!session?.id || !workspace || session.status === 'stopping') return;
        const id = session.id;
        const { breakpoints, functions, exceptions } = breakpointsOf(workspace.path);
        const previous = sent.get(id) ?? { files: new Map(), functions: '', exceptions: '' };
        const files = byFile(breakpoints);
        const next = new Map<string, string>();
        const send = (path: string, list: Breakpoint[]) =>
          backend
            .debugSetBreakpoints(id, absolutePath(workspace.root, path), list.map(specOf))
            .then((answer) =>
              useBreakpoints.getState().setRuntime(runtimeOf(list, answer.breakpoints ?? [])),
            )
            .catch(() => {});
        for (const [path, list] of files) {
          const json = JSON.stringify(list.map(specOf));
          next.set(path, json);
          if (previous.files.get(path) !== json) void send(path, list);
        }
        for (const path of previous.files.keys()) if (!files.has(path)) void send(path, []);
        const enabled = functions
          .filter((f) => f.enabled)
          .map((f) => ({ name: f.name, ...(f.condition ? { condition: f.condition } : {}) }));
        const functionsJson = JSON.stringify(enabled);
        if (
          functionsJson !== previous.functions &&
          session.capabilities.supportsFunctionBreakpoints
        )
          void dap(id, 'setFunctionBreakpoints', { breakpoints: enabled }).catch(() => {});
        const filters = exceptionFilters(exceptions);
        const exceptionsJson = JSON.stringify(filters);
        if (exceptionsJson !== previous.exceptions)
          void dap(id, 'setExceptionBreakpoints', { filters }).catch(() => {});
        sent.set(id, { files: next, functions: functionsJson, exceptions: exceptionsJson });
      }

      /** Shows the selected frame in the editor (when it is in the workspace). */
      function reveal(tabId: string) {
        const session = sessionOf(tabId);
        const frame = session?.frames.find((f) => f.id === session.frameId);
        const location = frame && frameLocation(tabOf(tabId)?.workspace, frame);
        if (frame && location) openLocation(tabId, location, frame.line, Math.max(1, frame.column));
      }

      async function loadFrames(tabId: string, sessionId: string, threadId: number) {
        const generation = sessionOf(tabId)?.generation;
        const answer = await dap<{ stackFrames?: DapStackFrame[] }>(sessionId, 'stackTrace', {
          threadId,
          startFrame: 0,
          levels: 200,
        });
        const session = sessionOf(tabId);
        if (session?.id !== sessionId || session.generation !== generation) return false;
        const frames = answer.stackFrames ?? [];
        const workspace = tabOf(tabId)?.workspace;
        // The first frame of the user's code (an exception thrown in the framework).
        const top = frames.find((f) => frameLocation(workspace, f)) ?? frames[0];
        patchSession(tabId, () => ({ frames, threadId, frameId: top?.id ?? null }));
        return true;
      }

      async function onStopped(tabId: string, event: Extract<DebugEvent, { kind: 'stopped' }>) {
        const before = sessionOf(tabId);
        if (!before?.id) return;
        const id = before.id;
        patchSession(tabId, (s) => ({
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
        const generation = sessionOf(tabId)?.generation;
        try {
          const { threads = [] } = await dap<{ threads?: DapThread[] }>(id, 'threads');
          if (sessionOf(tabId)?.generation !== generation) return;
          patchSession(tabId, () => ({ threads }));
          const threadId = event.threadId ?? threads[0]?.id;
          if (threadId === undefined || !(await loadFrames(tabId, id, threadId))) return;
          reveal(tabId);
          if (event.reason === 'exception') {
            const info = await dap<{ exceptionId?: string; description?: string }>(
              id,
              'exceptionInfo',
              { threadId },
            ).catch(() => null);
            const text = [info?.exceptionId, info?.description].filter(Boolean).join(': ');
            if (text) {
              patchSession(tabId, (s) => ({ stop: s.stop && { ...s.stop, text } }));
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

      function onEvent(event: DebugEvent) {
        const { tabId } = event;
        const session = sessionOf(tabId);
        if (event.kind === 'download') {
          if (session && !session.id)
            patchSession(tabId, () => ({
              status: 'downloading',
              download: event.progress ?? null,
            }));
          return;
        }
        // Another session of the tab (an old one ending), or none.
        if (!session || (session.id !== null && session.id !== event.sessionId)) return;
        switch (event.kind) {
          case 'started':
            patchSession(tabId, () => ({
              id: event.sessionId,
              status: 'running',
              download: null,
              capabilities: event.capabilities,
            }));
            // Its answers say which breakpoints are verified (the start sent them already).
            sent.delete(event.sessionId);
            syncBreakpoints(tabId);
            break;
          case 'stopped':
            void onStopped(tabId, event);
            break;
          case 'continued':
            patchSession(tabId, (s) => ({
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
          case 'breakpoint':
            if (event.breakpoint.id !== undefined)
              useBreakpoints.getState().patchRuntime(event.breakpoint.id, {
                verified: event.breakpoint.verified,
                ...(event.breakpoint.line ? { line: event.breakpoint.line } : {}),
              });
            break;
          case 'thread':
            patchSession(tabId, (s) =>
              event.reason === 'exited'
                ? { threads: s.threads.filter((th) => th.id !== event.threadId) }
                : s.threads.some((th) => th.id === event.threadId)
                  ? {}
                  : { threads: [...s.threads, { id: event.threadId, name: `#${event.threadId}` }] },
            );
            break;
          case 'ended': {
            sent.delete(event.sessionId);
            useBreakpoints.getState().clearRuntime();
            update(tabId, () => ({ session: null }));
            print(
              tabId,
              'info',
              event.exitCode === undefined
                ? t('debug.console.ended', { name: session.name })
                : t('debug.console.exited', { name: session.name, code: event.exitCode }),
            );
            if (event.error) notify.error(t('debug.failed'), event.error);
            if (restarting.delete(tabId)) void get().start(tabId);
            break;
          }
        }
      }

      function listen() {
        if (listening) return;
        listening = true;
        backend.onDebugEvent(onEvent);
      }

      /** Starts a session in the engine, its program output in the "Debug" channel. */
      async function launch(tabId: string, config: DebugConfig, target: string, cwd: string) {
        const workspace = tabOf(tabId)?.workspace;
        if (!workspace) return;
        patchSession(tabId, () => ({ status: 'starting' }));
        let started: string | null = null;
        const begin = async () => {
          const id = await backend.debugStart(tabId, config);
          started = id;
          if (cancelled.delete(tabId)) {
            void backend.debugStop(id).catch(() => {});
            throw { code: 'cancelled', subject: config.name };
          }
          if (sessionOf(tabId) && !sessionOf(tabId)!.id) patchSession(tabId, () => ({ id }));
          return id;
        };
        const error =
          config.request === 'attach'
            ? await begin().then(
                () => null,
                (e: unknown) => e,
              )
            : await useOutput.getState().run({
                tabId,
                key: DEBUG_CHANNEL,
                kind: 'debug',
                label: t('debug.channel', { name: target }),
                cwd,
                start: begin,
                stop: () => get().stop(tabId),
                restart: async () => get().restart(tabId),
              });
        if (error) {
          cancelled.delete(tabId);
          // Not started: nothing else will end it.
          if (!started) update(tabId, () => ({ session: null }));
          const code = (error as { code?: string }).code;
          if (code !== 'cancelled') notify.error(t('debug.startFailed'), error);
        }
      }

      /** Breakpoints, function breakpoints and exception filters of a workspace, for a start. */
      function breakpointsConfig(workspace: Workspace) {
        const { breakpoints, functions, exceptions } = breakpointsOf(workspace.path);
        return {
          breakpoints: [...byFile(breakpoints)].map(([path, list]) => ({
            path: absolutePath(workspace.root, path),
            breakpoints: list.map(specOf),
          })),
          functionBreakpoints: functions
            .filter((f) => f.enabled)
            .map((f) => ({ name: f.name, ...(f.condition ? { condition: f.condition } : {}) })),
          exceptionFilters: exceptionFilters(exceptions),
        };
      }

      const newSession = (name: string, target: string, attach: boolean): DebugSession => ({
        id: null,
        name,
        target,
        attach,
        status: 'building',
        download: null,
        capabilities: {},
        stop: null,
        threads: [],
        threadId: null,
        frames: [],
        frameId: null,
        generation: 0,
      });

      const threadOf = (session: DebugSession) =>
        session.threadId ?? session.stop?.threadId ?? session.threads[0]?.id ?? 0;

      return {
        tabs: {},
        choices: {},
        watches: {},
        attachTab: null,

        async start(tabId) {
          listen();
          const current = sessionOf(tabId);
          if (current) {
            if (current.status === 'stopped') get().resume(tabId);
            return;
          }
          const tab = tabOf(tabId);
          const workspace = tab?.workspace;
          const projects = startupProjects(workspace, useDotnet.getState().tabs[tabId]?.projects);
          const choice = (workspace && get().choices[workspace.path]) || NO_CHOICE;
          const project = startupOf(projects, choice.project);
          if (!workspace || !project) {
            notify.info(t('debug.noProject'));
            return;
          }
          cancelled.delete(tabId);
          update(tabId, () => ({ session: newSession(project.name, project.name, false) }));
          const outcome = await buildAndWait(tabId, project.path);
          if (!sessionOf(tabId) || sessionOf(tabId)?.status !== 'building') return;
          if (outcome !== 'succeeded') {
            const go =
              outcome === 'failed' &&
              (await askConfirm({
                title: t('debug.buildFailed.title'),
                message: t('debug.buildFailed.message'),
                confirmLabel: t('debug.buildFailed.confirm'),
              }));
            if (!go) {
              update(tabId, () => ({ session: null }));
              return;
            }
          }
          const projectFile = joinPath(workspace.root, project.path);
          const configuration = buildConfiguration(
            configurationOf(useBuild.getState().tabs[tabId], workspace),
          );
          try {
            let evaluation = useDotnet.getState().tabs[tabId]?.projects[project.path];
            // Why the evaluation failed (workspace host missing, MSBuild error): the reason
            // shown when the program cannot be found, rather than a bare "not found".
            let failure: unknown = evaluation?.error ? new Error(evaluation.error) : null;
            if (!evaluation?.targetPath && workspace.kind !== 'folder')
              evaluation =
                (
                  await backend
                    .evaluateProjects(tabId, workspace.path, [project.path], configuration)
                    .catch((error: unknown) => {
                      failure = error;
                      return null;
                    })
                )?.projects[0] ?? evaluation;
            if (evaluation?.error) failure = new Error(evaluation.error);
            const program = programOf(projectFile, configuration, evaluation);
            if (!program)
              throw failure ?? { code: 'not-found', subject: `${project.name} (TargetPath)` };
            const profiles = (await backend.launchProfiles(projectFile)).filter(launchable);
            const profile = profiles.find((p) => p.name === choice.profile) ?? profiles[0] ?? null;
            const base = launchConfig(projectFile, program, profile);
            patchSession(tabId, () => ({ name: base.name }));
            await launch(
              tabId,
              { ...base, justMyCode: true, ...breakpointsConfig(workspace) },
              project.name,
              base.cwd ?? folderOf(projectFile),
            );
          } catch (error) {
            update(tabId, () => ({ session: null }));
            notify.error(t('debug.startFailed'), error);
          }
        },

        async attach(tabId, process) {
          listen();
          const workspace = tabOf(tabId)?.workspace;
          if (!workspace || sessionOf(tabId)) return;
          cancelled.delete(tabId);
          update(tabId, () => ({
            session: { ...newSession(process.name, `${process.name} (${process.pid})`, true) },
          }));
          await launch(
            tabId,
            {
              name: process.name,
              request: 'attach',
              processId: process.pid,
              justMyCode: true,
              ...breakpointsConfig(workspace),
            },
            process.name,
            workspace.root,
          );
        },

        stop(tabId) {
          const session = sessionOf(tabId);
          if (!session) return;
          if (!session.id) {
            // Not started yet: the build is cancelled, the download or the start abandoned.
            if (session.status === 'building') useBuild.getState().cancel(tabId);
            else {
              cancelled.add(tabId);
              void backend.debugCancelStart(tabId).catch(() => {});
            }
            update(tabId, () => ({ session: null }));
            return;
          }
          patchSession(tabId, () => ({ status: 'stopping' }));
          void backend.debugStop(session.id).catch(() => {});
        },

        restart(tabId) {
          const session = sessionOf(tabId);
          if (!session) {
            void get().start(tabId);
            return;
          }
          if (session.attach) return;
          restarting.add(tabId);
          get().stop(tabId);
          // Not started yet: nothing will end it, start again at once.
          if (!session.id && restarting.delete(tabId)) void get().start(tabId);
        },

        resume(tabId) {
          const session = sessionOf(tabId);
          if (!session?.id || session.status !== 'stopped') return;
          const threadId = threadOf(session);
          patchSession(tabId, () => ({ status: 'running', stop: null, frames: [], frameId: null }));
          void dap(session.id, 'continue', { threadId }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        pause(tabId) {
          const session = sessionOf(tabId);
          if (!session?.id || session.status !== 'running') return;
          void dap(session.id, 'pause', { threadId: threadOf(session) }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        step(tabId, kind) {
          const session = sessionOf(tabId);
          if (!session?.id || session.status !== 'stopped') return;
          const threadId = threadOf(session);
          patchSession(tabId, () => ({ status: 'running', stop: null }));
          void dap(session.id, kind, { threadId }).catch((e: unknown) =>
            notify.error(t('debug.requestFailed'), e),
          );
        },

        async selectThread(tabId, threadId) {
          const session = sessionOf(tabId);
          if (!session?.id || session.status !== 'stopped') return;
          patchSession(tabId, () => ({ threadId }));
          if (await loadFrames(tabId, session.id, threadId).catch(() => false)) reveal(tabId);
        },

        selectFrame(tabId, frameId, show = true) {
          patchSession(tabId, () => ({ frameId }));
          if (show) reveal(tabId);
        },

        async evaluate(tabId, expression, context) {
          const session = sessionOf(tabId);
          if (!session?.id) throw { code: 'debug-failed', detail: t('debug.notRunning') };
          return dap<DapEvaluation>(session.id, 'evaluate', {
            expression,
            context,
            ...(session.frameId !== null ? { frameId: session.frameId } : {}),
          });
        },

        async scopes(tabId) {
          const session = sessionOf(tabId);
          if (!session?.id || session.frameId === null) return [];
          const answer = await dap<{ scopes?: DapScope[] }>(session.id, 'scopes', {
            frameId: session.frameId,
          });
          return answer.scopes ?? [];
        },

        async variables(tabId, ref) {
          const session = sessionOf(tabId);
          if (!session?.id) return [];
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
        sync: syncBreakpoints,
      };
    },
    {
      name: 'baku.debug',
      version: 1,
      partialize: (s) => ({ choices: s.choices, watches: s.watches }),
    },
  ),
);

/** Session of a tab (React tip: a narrow selector, `null` when there is none). */
export const useDebugSession = (tabId: string) => useDebug((s) => s.tabs[tabId]?.session ?? null);

/** Debug console of a tab. */
export const useDebugConsole = (tabId: string) =>
  useDebug((s) => s.tabs[tabId]?.console ?? EMPTY.console);

/** Startup choice of a workspace. */
export const useDebugChoice = (workspace: string | null | undefined) =>
  useDebug((s) => (workspace && s.choices[workspace]) || NO_CHOICE);

export const useWatches = (workspace: string | null | undefined) =>
  useDebug((s) => (workspace && s.watches[workspace]) || NO_WATCHES);

/** The active tab's session, for the commands. */
export const activeSession = () => {
  const { activeId } = useWorkspace.getState();
  return useDebug.getState().tabs[activeId]?.session ?? null;
};

// Breakpoints changed while sessions run: the changes are sent to them.
useBreakpoints.subscribe((state, previous) => {
  if (state.workspaces === previous.workspaces) return;
  const { tabs } = useDebug.getState();
  for (const [tabId, tab] of Object.entries(tabs)) {
    const path = tabOf(tabId)?.workspace?.path;
    if (!tab.session?.id || !path || state.workspaces[path] === previous.workspaces[path]) continue;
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
  for (const tabId of closed) {
    restarting.delete(tabId);
    void backend.debugStopTab(tabId).catch(() => {});
  }
  const { tabs } = useDebug.getState();
  if (closed.some((id) => tabs[id]))
    useDebug.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});

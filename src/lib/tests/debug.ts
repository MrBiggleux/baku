// Debugging a test (issues #45, #47).
//
// - .NET: the run waits for a debugger (`VSTEST_HOST_DEBUG=1`, or the testing platform's
//   `TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER=1`, set by the engine for a debug run) and prints the
//   process id of the test host; store/tests.ts reads it with `debuggeePid` and attaches
//   netcoredbg through the debugger's own attach flow (store/debug.ts, issue #42).
// - Vitest and Jest: the runner's command line (one worker, no test timeouts for a debug run)
//   is launched by js-debug as a `pwa-node` launch (store/debug.ts registers the launcher with
//   `registerJsTestDebugger`); its output and its end come back as a process's, so the Output
//   channel and the JSON report work as for a normal run.
// - Karma and Playwright Test are listed, not debugged (`debugBlocker`).
import type { ProcessSpec, TestProject } from '../types';

/** `Process Id: 7655, Name: dotnet` (VSTest), `… Process Id: 11953, Name: X3Tests` (MTP). */
export function debuggeePid(text: string): number | null {
  const match = /Process Id: (\d+)/.exec(text);
  return match ? Number(match[1]) : null;
}

/** Starts and stops a JavaScript test runner under the debugger. */
export interface JsTestDebugger {
  /**
   * Starts the runner's command (`spec`: program, arguments, folder, environment as the engine
   * built them for a debug run) under js-debug, as `name` in the call stack. Resolves with the
   * id whose output and exit come through `onProcessEvent`, as a process's: the program's
   * `stdout` / `stderr` (DAP `output` events of every child session), then its end (`exited` /
   * `terminated`, `killed` when it was stopped). Rejects when the session could not start.
   */
  start(tabId: string, spec: ProcessSpec, name: string): Promise<string>;
  /** Stops the tab's test session, started or still starting (js-debug's download), with the runner's process tree. */
  stop(tabId: string): void;
}

let jsDebugger: JsTestDebugger | null = null;

/** Called by the JavaScript debugger (store/debug.ts). */
export function registerJsTestDebugger(launcher: JsTestDebugger | null) {
  jsDebugger = launcher;
}

export const jsTestDebugger = () => jsDebugger;

/**
 * Why the tests of a project cannot be debugged (`null`: they can).
 *
 * - `karma`: Karma starts its own browser and runs every spec as soon as the browser connects;
 *   attaching to its debugging port races the run (the first specs ran before the breakpoints
 *   bind), and making js-debug's browser the one Karma captures depends on the Angular
 *   builder's options and served paths (see docs/ARCHITECTURE.md, "Unit tests").
 * - `playwright`: listed, not debugged.
 * - `unavailable`: the JavaScript debugger is not registered.
 */
export function debugBlocker(
  project: Pick<TestProject, 'framework'>,
): 'karma' | 'playwright' | 'unavailable' | null {
  switch (project.framework) {
    case 'playwright':
      return 'playwright';
    case 'karma':
      return 'karma';
    case 'vitest':
    case 'jest':
      return jsDebugger ? null : 'unavailable';
    default:
      return null;
  }
}

/** A project whose tests can be debugged now. */
export const canDebug = (project: Pick<TestProject, 'framework'>) => debugBlocker(project) === null;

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
//   Vitest under Angular's `@angular/build:unit-test` builder (issue #48) goes the same way:
//   `ng test` is the runtime, the builder gets a runner config of Baku's (one worker, no
//   timeouts).
// - Karma run by Angular's builders (issue #48): `ng test` runs as a normal process without a
//   browser of its own (`--no-browsers`, a Karma config without inactivity timeouts); once
//   Karma prints its address (`karmaServerUrl`), js-debug opens that page in Chrome
//   (`openPage`), so the specs run in a browser it debugs from the start and breakpoints bind
//   before they run. The Chrome session is stopped when Karma ends.
// - Playwright Test, and Karma without Angular's builders, are listed, not debugged
//   (`debugBlocker`).
import type { ProcessSpec, TestDebugPage, TestProject } from '../types';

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
  /**
   * Opens the page of a debugged Karma run (`url`, printed by Karma) in Chrome under js-debug,
   * as `name`; resolves with the session id once it started.
   */
  openPage(tabId: string, page: TestDebugPage & { url: string }, name: string): Promise<string>;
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
 * - `karma`: Karma without Angular's builders (Karma alone, or another builder): it starts its
 *   own browser and runs every spec as soon as the browser connects, and Baku cannot hand it a
 *   configuration without one. Angular's builders are debugged through Karma's page (see
 *   docs/ARCHITECTURE.md, "Unit tests").
 * - `playwright`: listed, not debugged.
 * - `netfx`: a legacy .NET Framework project; its test host runs on the .NET Framework, which
 *   netcoredbg cannot debug (CoreCLR only).
 * - `unavailable`: the JavaScript debugger is not registered.
 */
export function debugBlocker(
  project: Pick<TestProject, 'framework' | 'angular' | 'legacy'>,
): DebugBlocker | null {
  if (project.legacy) return 'netfx';
  switch (project.framework) {
    case 'playwright':
      return 'playwright';
    case 'karma':
      if (!project.angular) return 'karma';
      return jsDebugger ? null : 'unavailable';
    case 'vitest':
    case 'jest':
      return jsDebugger ? null : 'unavailable';
    default:
      return null;
  }
}

export type DebugBlocker = 'karma' | 'playwright' | 'netfx' | 'unavailable';

/** A project whose tests can be debugged now. */
export const canDebug = (project: Pick<TestProject, 'framework' | 'angular' | 'legacy'>) =>
  debugBlocker(project) === null;

/** Address of Karma's page, from its start line (`… server started at http://localhost:9876/`). */
export function karmaServerUrl(text: string): string | null {
  const match = /server started at (https?:\/\/\S+)/.exec(text);
  return match ? match[1] : null;
}

// Debugging a test (issue #45).
//
// - .NET: the run waits for a debugger (`VSTEST_HOST_DEBUG=1`, or the testing platform's
//   `TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER=1`, set by the engine for a debug run) and prints the
//   process id of the test host; store/tests.ts reads it with `debuggeePid` and attaches
//   netcoredbg through the debugger's own attach flow (store/debug.ts, issue #42).
// - JavaScript: the runner's command line goes to the JavaScript debugger (js-debug, issue #43)
//   through `registerJsTestDebugger`. TODO(#43): register the js-debug launcher here once it
//   is merged; until then "Debug" stays disabled for JavaScript tests.
import type { ProcessSpec, TestProject } from '../types';

/** `Process Id: 7655, Name: dotnet` (VSTest), `… Process Id: 11953, Name: X3Tests` (MTP). */
export function debuggeePid(text: string): number | null {
  const match = /Process Id: (\d+)/.exec(text);
  return match ? Number(match[1]) : null;
}

/**
 * Starts a JavaScript test runner under the debugger: `spec` is the runner's command
 * (program, arguments, folder, environment) as the engine built it for a normal run; resolves
 * with the id of the process whose output and exit come through `onProcessEvent` (the Output
 * channel and the report then work as for a normal run).
 */
export type JsTestDebugger = (tabId: string, spec: ProcessSpec) => Promise<string>;

let jsDebugger: JsTestDebugger | null = null;

/** Called by the JavaScript debugger integration (issue #43). */
export function registerJsTestDebugger(launcher: JsTestDebugger | null) {
  jsDebugger = launcher;
}

export const jsTestDebugger = () => jsDebugger;

/** A project whose tests can be debugged now. Playwright Test is listed, not debugged. */
export function canDebug(project: Pick<TestProject, 'framework'>): boolean {
  switch (project.framework) {
    case 'playwright':
      return false;
    case 'vitest':
    case 'jest':
    case 'karma':
      return jsDebugger !== null;
    default:
      return true;
  }
}

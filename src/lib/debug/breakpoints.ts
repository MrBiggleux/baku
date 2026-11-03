// Breakpoints of a workspace (issue #42): line breakpoints (conditional, hit count, logpoint,
// disabled), function breakpoints and exception settings, as the breakpoints store keeps them,
// and what the engine receives. Pure functions, tested in breakpoints.test.ts.
import type { DapBreakpoint, SourceBreakpointSpec } from '../types';

/** A line breakpoint; `path` is a location of the workspace (lib/locations.ts). */
export interface Breakpoint {
  id: string;
  path: string;
  /** 1-based. */
  line: number;
  enabled: boolean;
  condition?: string;
  /** `5`, `>= 5`, `% 5`. */
  hitCondition?: string;
  /** Logpoint: printed in the debug console instead of stopping. */
  logMessage?: string;
}

export interface FunctionBreakpoint {
  id: string;
  /** `Contoso.Shop.Api.Controllers.OrdersController.Create`. */
  name: string;
  enabled: boolean;
  condition?: string;
}

/** Where the program stops on an exception. */
export interface ExceptionSettings {
  /** Every exception, when thrown (netcoredbg filter `all`). */
  thrown: boolean;
  /** Exceptions not handled by the user's code (`user-unhandled`). */
  userUnhandled: boolean;
}

export const DEFAULT_EXCEPTIONS: ExceptionSettings = { thrown: false, userUnhandled: true };

/** What a running session says about a breakpoint. */
export interface BreakpointRuntime {
  /** Adapter id, to follow its `breakpoint` events. */
  adapterId?: number;
  verified: boolean;
  /** Line where the adapter put it (a line with code). */
  line?: number;
  message?: string;
}

/** Look of a breakpoint in the gutter and the panel. */
export type BreakpointLook = 'breakpoint' | 'conditional' | 'logpoint' | 'disabled' | 'unverified';

let counter = 0;
export const newBreakpointId = () => `bp${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Look of a breakpoint (unverified while a session runs and the adapter has not placed it). */
export function lookOf(breakpoint: Breakpoint, runtime?: BreakpointRuntime): BreakpointLook {
  if (!breakpoint.enabled) return 'disabled';
  if (runtime && !runtime.verified) return 'unverified';
  if (breakpoint.logMessage) return 'logpoint';
  if (breakpoint.condition || breakpoint.hitCondition) return 'conditional';
  return 'breakpoint';
}

/** Breakpoints after a click in the gutter: removed when one is on the line, else added. */
export function toggleAt(list: readonly Breakpoint[], path: string, line: number): Breakpoint[] {
  const existing = list.filter((b) => b.path === path && b.line === line);
  if (existing.length) return list.filter((b) => !existing.includes(b));
  return [...list, { id: newBreakpointId(), path, line, enabled: true }];
}

/** Breakpoint on a line of a file, if any. */
export const breakpointAt = (list: readonly Breakpoint[], path: string, line: number) =>
  list.find((b) => b.path === path && b.line === line);

/** The engine's form of a breakpoint (empty texts left out). */
export function specOf(breakpoint: Breakpoint): SourceBreakpointSpec {
  const spec: SourceBreakpointSpec = { line: breakpoint.line };
  if (breakpoint.condition?.trim()) spec.condition = breakpoint.condition.trim();
  if (breakpoint.hitCondition?.trim()) spec.hitCondition = breakpoint.hitCondition.trim();
  if (breakpoint.logMessage) spec.logMessage = breakpoint.logMessage;
  return spec;
}

/** Enabled breakpoints by file location, in line order (the order sent to the engine). */
export function byFile(list: readonly Breakpoint[]): Map<string, Breakpoint[]> {
  const files = new Map<string, Breakpoint[]>();
  for (const breakpoint of list) {
    if (!breakpoint.enabled) continue;
    const file = files.get(breakpoint.path) ?? [];
    file.push(breakpoint);
    files.set(breakpoint.path, file);
  }
  for (const file of files.values()) file.sort((a, b) => a.line - b.line);
  return files;
}

/** Exception filters of netcoredbg for the settings. */
export function exceptionFilters(settings: ExceptionSettings): string[] {
  return [
    ...(settings.thrown ? ['all'] : []),
    ...(settings.userUnhandled ? ['user-unhandled'] : []),
  ];
}

/** Runtime state of the breakpoints of a file from the adapter's answer (same order). */
export function runtimeOf(
  sent: readonly Breakpoint[],
  answer: readonly DapBreakpoint[],
): Record<string, BreakpointRuntime> {
  const out: Record<string, BreakpointRuntime> = {};
  sent.forEach((breakpoint, index) => {
    const result = answer[index];
    if (!result) return;
    out[breakpoint.id] = {
      adapterId: result.id,
      verified: result.verified,
      line: result.line,
      message: result.message,
    };
  });
  return out;
}

/**
 * Breakpoints of a file after its lines moved in the editor (`lines`: new line by id, from the
 * editor's decorations); two breakpoints on one line keep only the first.
 */
export function moveLines(
  list: readonly Breakpoint[],
  lines: ReadonlyMap<string, number>,
): Breakpoint[] {
  let changed = false;
  const seen = new Set<string>();
  const out: Breakpoint[] = [];
  for (const breakpoint of list) {
    const line = lines.get(breakpoint.id) ?? breakpoint.line;
    const key = `${breakpoint.path}\n${line}`;
    if (seen.has(key)) {
      changed = true;
      continue;
    }
    seen.add(key);
    if (line !== breakpoint.line) changed = true;
    out.push(line === breakpoint.line ? breakpoint : { ...breakpoint, line });
  }
  return changed ? out : (list as Breakpoint[]);
}

/** Location and line, for people: `OrdersController.cs:45`. */
export const breakpointLabel = (breakpoint: Breakpoint) =>
  `${breakpoint.path.split('/').pop()}:${breakpoint.line}`;

/**
 * What the sessions of a tab say about each breakpoint, merged (a compound session: the API's
 * netcoredbg and the browser's js-debug each answer for their files; a TypeScript breakpoint is
 * bound when one session bound it). Later sessions win among equals.
 */
export function mergeRuntimes(
  sessions: readonly Record<string, BreakpointRuntime>[],
): Record<string, BreakpointRuntime> {
  const out: Record<string, BreakpointRuntime> = {};
  for (const entries of sessions)
    for (const [id, runtime] of Object.entries(entries))
      if (!out[id] || runtime.verified || !out[id].verified) out[id] = runtime;
  return out;
}

// Diagnostics of a build (issue #23) for the Error List and the explorer badges, and the
// locations of the output lines (`file:line[:col]`) brought back to the workspace. Pure
// functions, tested in diagnostics.test.ts.
import { inAttached } from './locations';
import type { AttachedFolder, OutputEntry } from './types';

export type Severity = 'error' | 'warning' | 'message';

export interface Diagnostic {
  /** Identity (severity, location, code, message, project): MSBuild repeats each one in its summary. */
  key: string;
  severity: Severity;
  code: string;
  message: string;
  /** Project file relative to the workspace root (or absolute when outside), `null` if unknown. */
  project: string | null;
  /** Its name, without folder and extension. */
  projectName: string;
  /**
   * File as a location of the workspace (relative to its root, `@<id>/…` in an attached
   * folder), `null` when it is outside (or not given).
   */
  file: string | null;
  /** The file as printed, for display when it is outside the workspace. */
  printedFile: string | null;
  line: number;
  column: number;
}

const isWindowsPath = (path: string) => /^[a-z]:[\\/]/i.test(path) || path.startsWith('\\\\');
const isAbsolute = (path: string) => path.startsWith('/') || isWindowsPath(path);

/** `a/./b/../c` → `a/c`; `/` separators. */
function normalise(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '.' || (part === '' && out.length)) continue;
    if (part === '..' && out.length && out[out.length - 1] !== '..' && out[out.length - 1] !== '')
      out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** `full` relative to the folder `root` (both normalised), `null` when outside it. */
function inside(root: string, full: string): string | null {
  const base = normalise(root).replace(/\/$/, '');
  const windows = isWindowsPath(base);
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!same(full.slice(0, base.length), base) || full[base.length] !== '/') return null;
  const relative = full.slice(base.length + 1);
  return relative && !relative.startsWith('../') ? relative : null;
}

/**
 * Location of a path printed by a tool in the workspace `root` and its `attached` folders
 * (issue #38, `@<id>/…`): an absolute path inside one of them, or a path relative to the folder
 * `cwd` of the process. The deepest root wins (a folder attached inside the workspace folder).
 * `null` when the file is outside the workspace. Windows paths compare without case.
 */
export function toWorkspacePath(
  root: string,
  cwd: string,
  printed: string,
  attached: readonly AttachedFolder[] = [],
): string | null {
  const full = normalise(isAbsolute(printed) ? printed : `${cwd}/${printed}`);
  const deepest = [...attached].sort((a, b) => b.path.length - a.path.length);
  for (const folder of deepest) {
    const relative = inside(folder.path, full);
    if (relative !== null) return inAttached(folder.id, relative);
  }
  return inside(root, full);
}

const SEVERITY: Record<string, Severity> = {
  ERROR: 'error',
  FATAL: 'error',
  WARN: 'warning',
};

/** `/src/App/App.csproj` → `App`. */
export const projectName = (path: string) =>
  path
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/i, '');

/**
 * Diagnostic of an output line: a line with a code (`CS1002`, `TS2322`, `NG8113`…) and a
 * location or a level; `null` for any other line (progress, summary counts).
 */
export function toDiagnostic(
  entry: OutputEntry,
  root: string,
  cwd: string,
  attached: readonly AttachedFolder[] = [],
): Diagnostic | null {
  if (!entry.code) return null;
  const severity = (entry.level && SEVERITY[entry.level]) || 'message';
  const file = entry.file ? toWorkspacePath(root, cwd, entry.file, attached) : null;
  // NuGet reports on the project file itself (`App.csproj : warning NU1902: …`): its project.
  const projectPath =
    entry.project ?? (entry.file && /\.\w+proj$/i.test(entry.file) ? entry.file : undefined);
  const project = projectPath
    ? (toWorkspacePath(root, cwd, projectPath) ?? projectPath.replace(/\\/g, '/'))
    : null;
  const message = entry.message ?? entry.text;
  const line = entry.line ?? 0;
  const column = entry.column ?? 0;
  return {
    key: [severity, entry.file ?? '', line, column, entry.code, message, project ?? ''].join('\n'),
    severity,
    code: entry.code,
    message,
    project,
    projectName: project ? projectName(project) : '',
    file,
    printedFile: entry.file ?? null,
    line,
    column,
  };
}

/** Errors and warnings by project path (explorer badges). */
export function countsByProject(
  diagnostics: readonly Diagnostic[],
): Map<string, { errors: number; warnings: number }> {
  const counts = new Map<string, { errors: number; warnings: number }>();
  for (const d of diagnostics) {
    if (!d.project || d.severity === 'message') continue;
    const count = counts.get(d.project) ?? { errors: 0, warnings: 0 };
    if (d.severity === 'error') count.errors++;
    else count.warnings++;
    counts.set(d.project, count);
  }
  return counts;
}

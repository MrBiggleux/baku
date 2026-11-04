// References added from the explorer (issue #65): which projects of the solution a project can
// reference (never itself, never a cycle, only with compatible target frameworks, each refusal
// with its reason), and the paths written relative to the project. Pure functions, tested
// (references.test.ts); the workspace host writes the project file.
import { baseName, dirOf, joinPath } from './explorerTree';
import { parseFramework } from './retarget/preview';
import type { EvaluatedProject } from './types';

/** Evaluated projects of a tab, by path relative to the workspace root. */
export type Evaluations = Readonly<Record<string, EvaluatedProject>>;

/** Name of a project from its path (`src/A/A.csproj` → `A`). */
export const projectName = (path: string) => baseName(path).replace(/\.[^.]+$/, '');

/** `Newtonsoft.Json, Version=13.0.0.0, Culture=neutral` → `Newtonsoft.Json`. */
export const assemblyName = (include: string) => include.split(',')[0].trim();

/** Path of `to` relative to the directory `from`, `/` separators (both relative to the root). */
export function relativePath(from: string, to: string): string {
  const a = from ? from.split('/') : [];
  const b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => '..'), ...b.slice(same)].join('/');
}

/** Lowest .NET Framework version implementing each .NET Standard version (both × 100). */
const NETFX_FOR_STANDARD: [standard: number, netfx: number][] = [
  [110, 450],
  [120, 451],
  [130, 460],
  [200, 461],
];

/** A parsed version as an integer (4.61 → 461), safe to compare. */
const v = (version: number) => Math.round(version * 100);

/** Operating system of a platform suffix (`-windows10.0.19041` → `windows`). */
const osOf = (platform: string) => platform.replace(/^-/, '').replace(/[\d.]+$/, '');

/**
 * Whether a project targeting `source` can reference a project built for `target`, as NuGet's
 * nearest-framework rule decides it for the usual families: .NET (Core), .NET Standard and .NET
 * Framework. Unknown frameworks are never refused.
 */
export function frameworkAccepts(source: string, target: string): boolean {
  const s = parseFramework(source);
  const t = parseFramework(target);
  if (s.family === 'other' || t.family === 'other') return true;
  switch (t.family) {
    case 'net':
      return (
        s.family === 'net' &&
        v(t.version) <= v(s.version) &&
        (!t.platform || osOf(t.platform) === osOf(s.platform))
      );
    case 'netfx':
      return s.family === 'netfx' && v(t.version) <= v(s.version);
    case 'netstandard':
      if (s.family === 'netstandard') return v(t.version) <= v(s.version);
      if (s.family === 'net')
        return v(t.version) <= (s.version >= 3 ? 210 : s.version >= 2 ? 200 : 160);
      // .NET Framework: the first version implementing that .NET Standard, or newer.
      return NETFX_FOR_STANDARD.some(
        ([standard, netfx]) => v(t.version) <= standard && v(s.version) >= netfx,
      );
  }
}

/**
 * The first framework of the referencing project that none of the referenced project's
 * frameworks can serve, or null when they are compatible (or not evaluated yet).
 */
export function unservedFramework(source: string[], target: string[]): string | null {
  if (!source.length || !target.length) return null;
  return source.find((s) => !target.some((t) => frameworkAccepts(s, t))) ?? null;
}

/** Projects a project references, relative to the root (from its evaluation). */
export function referencesOf(path: string, evaluated: Evaluations): string[] {
  const project = evaluated[path];
  if (!project || project.error) return [];
  return project.projectReferences.map((r) => joinPath(dirOf(path), r));
}

/**
 * The chain of references that `source → target` would close into a cycle (`target`, …,
 * `source`), or null. Only evaluated projects are followed.
 */
export function cycleThrough(
  source: string,
  target: string,
  evaluated: Evaluations,
): string[] | null {
  const lower = (p: string) => p.toLowerCase();
  const previous = new Map<string, string | null>([[lower(target), null]]);
  const queue = [target];
  while (queue.length) {
    const current = queue.shift()!;
    if (lower(current) === lower(source)) {
      const chain: string[] = [];
      for (let at: string | null = current; at !== null;) {
        chain.unshift(at);
        const back: string | null | undefined = previous.get(lower(at));
        at = back ?? null;
      }
      return chain;
    }
    for (const next of referencesOf(current, evaluated))
      if (!previous.has(lower(next))) {
        previous.set(lower(next), current);
        queue.push(next);
      }
  }
  return null;
}

/** Why a project cannot be chosen (or `referenced`: it already is). */
export type CandidateState = 'ok' | 'referenced' | 'cycle' | 'framework';

export interface ReferenceCandidate {
  path: string;
  name: string;
  state: CandidateState;
  /** `cycle`: the chain of project names; `framework`: the framework left without a match. */
  detail?: string;
  /** Target frameworks of the candidate, when evaluated. */
  frameworks: string[];
}

/** Every other project of the solution, with whether `source` can reference it, and why not. */
export function referenceCandidates(
  source: string,
  projects: readonly string[],
  evaluated: Evaluations,
): ReferenceCandidate[] {
  const existing = new Set(referencesOf(source, evaluated).map((p) => p.toLowerCase()));
  const sourceFrameworks = evaluated[source]?.targetFrameworks ?? [];
  return projects
    .filter((path) => path.toLowerCase() !== source.toLowerCase())
    .map((path): ReferenceCandidate => {
      const name = projectName(path);
      const frameworks = evaluated[path]?.error ? [] : (evaluated[path]?.targetFrameworks ?? []);
      if (existing.has(path.toLowerCase())) return { path, name, state: 'referenced', frameworks };
      const cycle = cycleThrough(source, path, evaluated);
      if (cycle)
        return {
          path,
          name,
          state: 'cycle',
          detail: [projectName(source), ...cycle.map(projectName)].join(' → '),
          frameworks,
        };
      const unserved = unservedFramework(sourceFrameworks, frameworks);
      if (unserved) return { path, name, state: 'framework', detail: unserved, frameworks };
      return { path, name, state: 'ok', frameworks };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

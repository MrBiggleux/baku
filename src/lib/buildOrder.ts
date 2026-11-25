// Project Dependencies and Build Order of a solution, as Visual Studio's dialog: the projects
// each one is built after are its project references (from MSBuild, fixed here) and the
// dependencies the solution sets (`ProjectDependencies` of a `.sln`, `BuildDependency` of a
// `.slnx`, editable). The build order is a topological order of that graph, in solution order
// among the projects free to build. Pure and tested (buildOrder.test.ts).

/** A project of the graph: paths relative to the solution directory, `/` separators. */
export interface OrderedProject {
  path: string;
  name: string;
  /** Set in the solution (editable). */
  dependencies: string[];
  /** Its project references (MSBuild evaluation), always built first. */
  references: string[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Everything a project is built after, directly. */
export function directDependencies(project: OrderedProject): string[] {
  const out: string[] = [];
  for (const path of [...project.references, ...project.dependencies])
    if (!out.some((p) => same(p, path))) out.push(path);
  return out;
}

/** `from` depends on `to`, directly or not. */
export function dependsOn(projects: readonly OrderedProject[], from: string, to: string): boolean {
  const byPath = new Map(projects.map((p) => [p.path.toLowerCase(), p]));
  const seen = new Set<string>();
  const queue = [from.toLowerCase()];
  while (queue.length) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of directDependencies(byPath.get(current) ?? emptyProject(current))) {
      if (same(next, to)) return true;
      queue.push(next.toLowerCase());
    }
  }
  return false;
}

const emptyProject = (path: string): OrderedProject => ({
  path,
  name: path,
  dependencies: [],
  references: [],
});

/** `project` may be set to depend on `on`: not itself, and no cycle (`on` does not depend on it). */
export const canDependOn = (projects: readonly OrderedProject[], project: string, on: string) =>
  !same(project, on) && !dependsOn(projects, on, project);

/**
 * The build order: each project after those it depends on, the solution order otherwise;
 * `cycle` lists the projects left out by a circular dependency (an edit outside Baku).
 */
export function buildOrder(projects: readonly OrderedProject[]): {
  order: OrderedProject[];
  cycle: OrderedProject[];
} {
  const known = (path: string) => projects.some((p) => same(p.path, path));
  const remaining = projects.map((p) => ({
    project: p,
    waits: new Set(
      directDependencies(p)
        .filter(known)
        .map((d) => d.toLowerCase()),
    ),
  }));
  const order: OrderedProject[] = [];
  while (remaining.length) {
    const index = remaining.findIndex((r) => r.waits.size === 0);
    if (index < 0) break;
    const [{ project }] = remaining.splice(index, 1);
    order.push(project);
    for (const r of remaining) r.waits.delete(project.path.toLowerCase());
  }
  return { order, cycle: remaining.map((r) => r.project) };
}

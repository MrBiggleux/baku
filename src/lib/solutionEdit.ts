// Solution helpers of the .NET commands: the projects of a solution, the project the
// "properties" command is about (issue #33). Pure functions, tested.
import type { SolutionNode } from './types';

/** Projects of the solution, in file order. */
export function allProjects(
  nodes: SolutionNode[],
  out: Extract<SolutionNode, { type: 'project' }>[] = [],
) {
  for (const node of nodes)
    if (node.type === 'folder') allProjects(node.children, out);
    else if (node.type === 'project') out.push(node);
  return out;
}

/**
 * Project the "properties" command is about: the project selected in the explorer (`p:` row
 * key), else the one holding the active file (deepest folder), else the first C#, F# or VB one.
 */
export function currentProject(
  nodes: SolutionNode[],
  selected: string | null | undefined,
  activeFile: string | null | undefined,
): string | undefined {
  const projects = allProjects(nodes).filter((p) => p.kind !== 'other');
  const chosen = selected?.startsWith('p:') ? selected.slice(2) : undefined;
  if (chosen && projects.some((p) => p.path === chosen)) return chosen;
  if (activeFile) {
    let best: string | undefined;
    let depth = -1;
    for (const p of projects) {
      const dir = p.path.split('/').slice(0, -1).join('/');
      const inside = dir === '' || activeFile.startsWith(`${dir}/`);
      const d = dir ? dir.split('/').length : 0;
      if (inside && d > depth) {
        best = p.path;
        depth = d;
      }
    }
    if (best) return best;
  }
  return projects[0]?.path;
}

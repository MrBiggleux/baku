// Project dependency diagram (issue #54): the projects of the solution and their references, read
// from the project files by the engine (`diagramProjects`, fast stage), refined by the MSBuild
// evaluations of the workspace host when they are there (target frameworks, references after
// conditions and imports). Optionally the NuGet packages, the attached folders and their npm
// packages. Cycles flagged; filtered by solution folder (the projects outside it that a shown
// project references stay, faded).
import type {
  AttachedFolder,
  ProjectKind,
  EvaluatedProject,
  ProjectFacts,
  SolutionNode,
  Workspace,
} from '../types';
import { markCycles } from './graph';
import type { DiagramEdge, DiagramGraph, DiagramGroup, DiagramNode } from './model';
import { isEvaluable } from '../explorerTree';

/** The `package.json` of the workspace root or of an attached folder. */
export interface NpmManifest {
  /** `null`: the workspace root. */
  folder: AttachedFolder | null;
  name?: string;
  /** `[name, version]`: dependencies, then dev dependencies. */
  dependencies: [string, string][];
}

export interface ProjectGraphOptions {
  /** NuGet packages (and npm packages of the folders). */
  packages: boolean;
  /** Attached folders (issue #38) as nodes. */
  folders: boolean;
  /** Only the projects of this solution folder (`src`, `src/api`), or all. */
  folder: string | null;
}

export interface ProjectGraphInput {
  workspace: Workspace;
  facts: readonly ProjectFacts[];
  evaluations: Readonly<Record<string, EvaluatedProject>>;
  npm: readonly NpmManifest[];
  options: ProjectGraphOptions;
}

/** `src/Api/Api.csproj` + `../Domain/Domain.csproj` → `src/Domain/Domain.csproj`. */
export function resolveReference(project: string, reference: string): string {
  const parts = project.split('/').slice(0, -1);
  for (const part of reference.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && parts.length && parts[parts.length - 1] !== '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

const fileName = (path: string) =>
  (path.split('/').pop() ?? path).replace(/\.(cs|fs|vb)proj$/i, '');

/** Projects of the solution with their innermost solution folder (`src/api`, '' at the top). */
export function solutionProjects(
  nodes: readonly SolutionNode[],
  folder = '',
  out: { path: string; name: string; folder: string; kind: ProjectKind }[] = [],
) {
  for (const node of nodes)
    if (node.type === 'folder')
      solutionProjects(node.children, folder ? `${folder}/${node.name}` : node.name, out);
    else if (node.type === 'project')
      out.push({ path: node.path, name: node.name, folder, kind: node.kind });
  return out;
}

/** Solution folders, outermost first (for the filter). */
export function solutionFolders(nodes: readonly SolutionNode[], parent = ''): string[] {
  return nodes.flatMap((node) => {
    if (node.type !== 'folder') return [];
    const path = parent ? `${parent}/${node.name}` : node.name;
    return [path, ...solutionFolders(node.children, path)];
  });
}

const inFolder = (folder: string, filter: string) =>
  folder === filter || folder.startsWith(`${filter}/`);

/** Short target framework list: `net8.0 · net9.0`. */
const frameworks = (list: readonly string[]) => list.join(' · ');

/** Builds the dependency graph of the projects (pure). */
export function buildProjectGraph(input: ProjectGraphInput): DiagramGraph {
  const { workspace, facts, evaluations, npm, options } = input;
  const projects = solutionProjects(workspace.solution.nodes);
  const facts_ = new Map(facts.map((f) => [f.path, f]));
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const groups = new Map<string, DiagramGroup>();
  let partial = false;

  const groupOf = (folder: string) => {
    if (!folder) return undefined;
    const parts = folder.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const id = `sf:${parts.slice(0, i).join('/')}`;
      if (!groups.has(id))
        groups.set(id, {
          id,
          label: parts[i - 1],
          kind: 'solution-folder',
          parent: i > 1 ? `sf:${parts.slice(0, i - 1).join('/')}` : undefined,
        });
    }
    return `sf:${folder}`;
  };

  const shown = options.folder
    ? projects.filter((p) => inFolder(p.folder, options.folder!))
    : projects;
  const byPath = new Map(projects.map((p) => [p.path, p]));

  const projectNode = (path: string, context: boolean): DiagramNode => {
    const project = byPath.get(path);
    const fact = facts_.get(path);
    const evaluated = evaluations[path];
    const targets = evaluated?.targetFrameworks.length
      ? evaluated.targetFrameworks
      : evaluated?.targetFramework
        ? [evaluated.targetFramework]
        : (fact?.targetFrameworks ?? []);
    const sdk = evaluated?.sdk ?? fact?.sdk ?? undefined;
    // A project MSBuild does not evaluate (`.esproj`, `.sqlproj`…): its file may hold no
    // reference, not an error.
    const failed = !!(
      evaluated?.error ||
      (fact?.error && project !== undefined && isEvaluable(project.kind))
    );
    const output = evaluated?.outputType ?? fact?.outputType ?? undefined;
    const badges = [
      output && /exe/i.test(output) ? 'Exe' : null,
      sdk && /\.Web$/.test(sdk) ? 'Web' : null,
      failed ? '!' : null,
    ].filter((b): b is string => !!b);
    if (failed) partial = true;
    return {
      id: path,
      label: project?.name ?? fileName(path),
      kind: project ? 'project' : 'external-project',
      detail: targets.length ? frameworks(targets) : undefined,
      badges: badges.length ? badges : undefined,
      group: project ? groupOf(project.folder) : undefined,
      place: { path, line: 1, column: 1 },
      context: context || undefined,
    };
  };

  for (const project of shown) nodes.set(project.path, projectNode(project.path, false));
  for (const project of shown) {
    const evaluated = evaluations[project.path];
    const fact = facts_.get(project.path);
    // The evaluation knows the conditions and the imported references; the file, at once.
    const references = evaluated
      ? evaluated.projectReferences.map((r) => resolveReference(project.path, r))
      : (fact?.references ?? []);
    for (const reference of new Set(references)) {
      if (!nodes.has(reference)) nodes.set(reference, projectNode(reference, true));
      edges.push({
        id: `reference:${project.path}->${reference}`,
        from: project.path,
        to: reference,
        kind: 'reference',
        places: [{ path: project.path, line: 1, column: 1 }],
      });
    }
    if (options.packages) {
      const packages = evaluated
        ? evaluated.packageReferences
            .filter((p) => !p.implicit)
            .map((p) => [p.name, p.version] as const)
        : (fact?.packages ?? []).map((p) => [p.name, p.version ?? undefined] as const);
      for (const [name, version] of packages) {
        const id = `nuget:${name}`;
        if (!nodes.has(id))
          nodes.set(id, { id, label: name, kind: 'nuget', group: 'packages:nuget' });
        edges.push({
          id: `package:${project.path}->${id}`,
          from: project.path,
          to: id,
          kind: 'package',
          label: version,
        });
      }
    }
  }

  if (options.folders && !options.folder) {
    for (const manifest of npm) {
      const id = manifest.folder ? `@${manifest.folder.id}` : 'npm-root';
      const label = manifest.folder?.name ?? manifest.name ?? workspace.name;
      nodes.set(id, {
        id,
        label,
        kind: 'folder',
        detail: manifest.name && manifest.name !== label ? manifest.name : 'package.json',
        place: {
          path: manifest.folder ? `@${manifest.folder.id}/package.json` : 'package.json',
          line: 1,
          column: 1,
        },
      });
      if (!options.packages) continue;
      for (const [name, version] of manifest.dependencies) {
        const target = `npm:${name}`;
        if (!nodes.has(target))
          nodes.set(target, { id: target, label: name, kind: 'npm', group: 'packages:npm' });
        edges.push({
          id: `package:${id}->${target}`,
          from: id,
          to: target,
          kind: 'package',
          label: version,
        });
      }
    }
    // Attached folders without a package.json are still part of the workspace.
    for (const folder of workspace.attached ?? [])
      if (!nodes.has(`@${folder.id}`))
        nodes.set(`@${folder.id}`, {
          id: `@${folder.id}`,
          label: folder.name,
          kind: 'folder',
          place: { path: `@${folder.id}`, line: 1, column: 1 },
        });
  }
  if ([...nodes.values()].some((n) => n.kind === 'nuget'))
    groups.set('packages:nuget', { id: 'packages:nuget', label: 'NuGet', kind: 'packages' });
  if ([...nodes.values()].some((n) => n.kind === 'npm'))
    groups.set('packages:npm', { id: 'packages:npm', label: 'npm', kind: 'packages' });

  // Groups that only lead to context nodes or nothing are dropped.
  const used = new Set<string>();
  for (const node of nodes.values())
    for (let g = node.group; g; g = groups.get(g)?.parent) used.add(g);

  return markCycles({
    kind: 'projects',
    title: workspace.name,
    nodes: [...nodes.values()],
    edges,
    groups: [...groups.values()].filter((g) => used.has(g.id)),
    partial,
  });
}

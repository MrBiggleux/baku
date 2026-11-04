// Where the diagrams (issue #54) read their data: the workspace and its stores (solution model,
// MSBuild evaluations), the engine (project files, file listings, texts) and the language
// servers through the editor's port. Loaded with the diagram window only.
import { backend } from '../backend';
import { onDisk, relocate } from '../locations';
import type { Workspace } from '../types';
import { useDotnet } from '../../store/dotnet';
import type { ClassScopeRequest } from '../../store/diagrams';
import { buildClassGraph, type ClassScope } from './classes';
import type { LspPort } from './lspPort';
import type { DiagramGraph } from './model';
import {
  buildProjectGraph,
  solutionProjects,
  type NpmManifest,
  type ProjectGraphOptions,
} from './projects';
import type { ProjectOf } from './usages';

/** Source files a class diagram reads. */
const SOURCE = /\.(cs|ts|tsx|mts|cts|js|jsx)$/i;
const NOT_SOURCE = /\.d\.ts$|\.(spec|test)\.[jt]sx?$|\.g\.cs$|\.designer\.cs$/i;
const SKIPPED = ['bin', 'obj', 'node_modules', 'dist', '.angular', '.git', '.vs'];

/** Source files under a folder (location), breadth first, at most `max`. */
export async function sourceFiles(root: string, dir: string, max = 400): Promise<string[]> {
  const out: string[] = [];
  const queue = [dir];
  while (queue.length && out.length < max) {
    const current = queue.shift()!;
    const [diskRoot, relative] = onDisk(root, current);
    let entries;
    try {
      entries = await backend.listFiles(diskRoot, relative, SKIPPED, false);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const location = relocate(current, entry.path);
      if (entry.isDir) queue.push(location);
      else if (SOURCE.test(entry.name) && !NOT_SOURCE.test(entry.name)) out.push(location);
    }
  }
  return out.slice(0, max);
}

/** Project (or attached folder) of each file: the deepest project folder containing it. */
export function projectResolver(workspace: Workspace): ProjectOf {
  const projects = solutionProjects(workspace.solution.nodes)
    .map((p) => ({ dir: p.path.split('/').slice(0, -1).join('/'), id: p.path, label: p.name }))
    .sort((a, b) => b.dir.length - a.dir.length);
  return (path) => {
    if (path.startsWith('@')) {
      const id = path.slice(1).split('/')[0];
      const folder = workspace.attached.find((f) => f.id === id);
      return folder ? { id: `@${id}`, label: folder.name } : null;
    }
    const found = projects.find((p) => !p.dir || path.startsWith(`${p.dir}/`));
    return found ? { id: found.id, label: found.label } : null;
  };
}

async function npmManifest(root: string, location: string, folder: NpmManifest['folder']) {
  try {
    const { text } = await backend.readFile(...onDisk(root, location));
    const json = JSON.parse(text) as {
      name?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return {
      folder,
      name: json.name,
      dependencies: [
        ...Object.entries(json.dependencies ?? {}),
        ...Object.entries(json.devDependencies ?? {}),
      ],
    } satisfies NpmManifest;
  } catch {
    return null;
  }
}

/** The project dependency graph of a tab's workspace. */
export async function loadProjects(
  tabId: string,
  workspace: Workspace,
  options: ProjectGraphOptions,
): Promise<DiagramGraph> {
  const projects = solutionProjects(workspace.solution.nodes).map((p) => p.path);
  const facts = projects.length ? await backend.diagramProjects(workspace.root, projects) : [];
  const evaluations = useDotnet.getState().tabs[tabId]?.projects ?? {};
  const npm: NpmManifest[] = [];
  if (options.folders)
    for (const folder of workspace.attached ?? []) {
      const manifest = await npmManifest(workspace.root, `@${folder.id}/package.json`, folder);
      if (manifest) npm.push(manifest);
    }
  return buildProjectGraph({ workspace, facts, evaluations, npm, options });
}

const fileName = (path: string) => path.split('/').pop() ?? path;

/** The class diagram of a scope asked from a menu. */
export async function loadClasses(
  port: LspPort,
  root: string,
  workspace: Workspace,
  request: ClassScopeRequest,
  signal?: AbortSignal,
): Promise<DiagramGraph> {
  let scope: ClassScope;
  switch (request.kind) {
    case 'file':
      scope = { kind: 'files', title: fileName(request.path), paths: [request.path] };
      break;
    case 'folder': {
      const title = request.project
        ? (solutionProjects(workspace.solution.nodes).find((p) => p.path === request.project)
            ?.name ?? fileName(request.path))
        : request.path || workspace.name;
      scope = { kind: 'files', title, paths: await sourceFiles(root, request.path) };
      break;
    }
    case 'namespace': {
      const project = projectResolver(workspace)(request.path);
      const dir =
        project && !project.id.startsWith('@')
          ? project.id.split('/').slice(0, -1).join('/')
          : request.path.split('/').slice(0, -1).join('/');
      const candidates = (await sourceFiles(root, dir)).filter((p) => /\.cs$/i.test(p));
      const declares = new RegExp(
        `\\bnamespace\\s+${request.namespace.replace(/\./g, '\\.')}\\s*[;{]`,
      );
      const paths: string[] = [];
      for (const path of candidates) {
        const text = await port.text(path);
        if (text && declares.test(text)) paths.push(path);
      }
      scope = { kind: 'files', title: request.namespace, paths };
      break;
    }
    case 'files':
      scope = { kind: 'files', title: request.title, paths: request.paths };
      break;
    case 'type':
      scope = {
        kind: 'types',
        title: fileName(request.path),
        types: [{ path: request.path, at: request.at }],
      };
      break;
  }
  const graph = await buildClassGraph(port, scope, { hierarchy: true }, signal);
  // A single type: the diagram is named after it.
  const roots = graph.nodes.filter((n) => n.root);
  return roots.length === 1 && request.kind === 'type'
    ? { ...graph, title: roots[0].label }
    : graph;
}

/** Namespace declared by a C# text (`namespace A.B;` or `namespace A.B {`). */
export const namespaceOf = (text: string) =>
  /^\s*namespace\s+([\w.]+)\s*[;{]/m.exec(text)?.[1] ?? null;

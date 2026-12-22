// Solution editing (issue #34): solution folder paths as the workspace host names them
// (`/src/Shared/`), where an item may be dragged, names of new folders and projects. Pure
// functions, tested; the operations are written by the host (lib/solutionActions.ts).
import type { FolderScan, SolutionNode, SolutionOperation, Workspace } from './types';
import { isEvaluable } from './explorerTree';

/** The workspace is a `.sln` or a `.slnx` (a project or a folder opened alone has no solution). */
export const hasSolutionFile = (workspace: Workspace | null | undefined) =>
  workspace?.kind === 'sln' || workspace?.kind === 'slnx';

/** Path of a solution folder from its names: `['src', 'Shared']` → `/src/Shared/`; root: ''. */
export const folderPath = (names: readonly string[]) =>
  names.length ? `/${names.join('/')}/` : '';

/** Names of a solution folder path: `/src/Shared/` → `['src', 'Shared']`. */
export const folderNames = (path: string) => path.split('/').filter(Boolean);

/** Path of a child folder: `/src/` + `Shared` → `/src/Shared/`. */
export const childFolder = (parent: string, name: string) =>
  folderPath([...folderNames(parent), name.trim()]);

/** Parent of a folder path ('' = the root). */
export const parentFolder = (path: string) => folderPath(folderNames(path).slice(0, -1));

/** The folder node at a path, or `undefined`. */
export function findFolder(
  nodes: SolutionNode[],
  path: string,
): Extract<SolutionNode, { type: 'folder' }> | undefined {
  let list = nodes;
  let found: Extract<SolutionNode, { type: 'folder' }> | undefined;
  for (const name of folderNames(path)) {
    found = list.find(
      (n): n is Extract<SolutionNode, { type: 'folder' }> => n.type === 'folder' && n.name === name,
    );
    if (!found) return undefined;
    list = found.children;
  }
  return found;
}

/** Every solution folder, depth first, with its depth (pickers of the dialogs). */
export function allFolders(
  nodes: SolutionNode[],
  parent: string[] = [],
  out: { path: string; name: string; depth: number }[] = [],
) {
  for (const node of nodes)
    if (node.type === 'folder') {
      const names = [...parent, node.name];
      out.push({ path: folderPath(names), name: node.name, depth: parent.length });
      allFolders(node.children, names, out);
    }
  return out;
}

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

/** What is dragged in the Solution view: a project (its path) or a solution folder. */
export type SolutionItemRef = { type: 'project'; path: string } | { type: 'folder'; path: string };

/** Folder holding an item ('' = root), `undefined` when the item is not in the solution. */
export function containerOf(nodes: SolutionNode[], item: SolutionItemRef): string | undefined {
  if (item.type === 'folder') return parentFolder(item.path);
  const visit = (list: SolutionNode[], names: string[]): string | undefined => {
    for (const node of list) {
      if (node.type === 'project' && node.path === item.path) return folderPath(names);
      if (node.type === 'folder') {
        const found = visit(node.children, [...names, node.name]);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return visit(nodes, []);
}

/**
 * Whether an item can be dropped into a folder ('' = the root): not where it already is, and a
 * folder never into itself or one of its sub-folders.
 */
export function canMove(nodes: SolutionNode[], item: SolutionItemRef, target: string): boolean {
  const from = containerOf(nodes, item);
  if (from === undefined || from === target) return false;
  if (item.type === 'folder' && (target === item.path || target.startsWith(item.path)))
    return false;
  return target === '' || !!findFolder(nodes, target);
}

/** Why a solution folder name is refused, or `null`: empty, forbidden characters, taken. */
export function folderNameError(
  name: string,
  siblings: readonly string[],
  current?: string,
): 'empty' | 'chars' | 'exists' | null {
  const trimmed = name.trim();
  if (!trimmed) return 'empty';
  if (/[/\\:*?"<>|]/.test(trimmed)) return 'chars';
  if (
    siblings.some(
      (s) =>
        s.toLowerCase() === trimmed.toLowerCase() && s.toLowerCase() !== current?.toLowerCase(),
    )
  )
    return 'exists';
  return null;
}

/** Names of the folders directly in a folder ('' = the root). */
export function subfolderNames(nodes: SolutionNode[], parent: string): string[] {
  const list = parent ? (findFolder(nodes, parent)?.children ?? []) : nodes;
  return list.flatMap((n) => (n.type === 'folder' ? [n.name] : []));
}

/** Why a project name is refused (a valid file and namespace name), or `null`. */
export function projectNameError(
  name: string,
  taken: readonly string[],
): 'empty' | 'chars' | 'exists' | null {
  const trimmed = name.trim();
  if (!trimmed) return 'empty';
  if (!/^[A-Za-z_][\w.-]*$/.test(trimmed) || trimmed.endsWith('.')) return 'chars';
  if (taken.some((t) => t.toLowerCase() === trimmed.toLowerCase())) return 'exists';
  return null;
}

/**
 * Folder of a new project, relative to the workspace root: next to the projects of its solution
 * folder when they share one (`src/Contoso.Shop.Api` → `src/<name>`), else under the folder's
 * names, else at the root.
 */
export function defaultProjectDir(nodes: SolutionNode[], folder: string, name: string): string {
  const list = folder ? (findFolder(nodes, folder)?.children ?? []) : nodes;
  const parents = list.flatMap((n) =>
    n.type === 'project' ? [n.path.split('/').slice(0, -2).join('/')] : [],
  );
  const base =
    parents.length && parents.every((p) => p === parents[0])
      ? parents[0]
      : folderNames(folder).join('/');
  return base ? `${base}/${name}` : name;
}

/** Language option of `dotnet new` for a template language (`C#` → `C#`, none for the default). */
export const languageOption = (languages: readonly string[], chosen: string) =>
  chosen && chosen !== languages[0] ? chosen : undefined;

/**
 * Solution folder that takes the files added at the root, where neither solution format has a
 * place for them: the one the solution has under the name Visual Studio gives it (English or
 * French), else a new `Solution Items`.
 */
export function itemsFolder(nodes: SolutionNode[]): string {
  const existing = nodes.find(
    (n) => n.type === 'folder' && /^(solution items|éléments de solution)$/i.test(n.name),
  );
  return folderPath([existing?.type === 'folder' ? existing.name : 'Solution Items']);
}

/** What the window "Add an existing folder" adds: paths relative to the scanned folder. */
export interface FolderChoice {
  projects: readonly string[];
  files: readonly string[];
}

/**
 * Operations that add a folder of the disk to the solution folder `into` ('' = the root): its
 * sub-folders become solution folders, each project goes in the one that holds its directory
 * (`tools/Seeder/Seeder.csproj` in `/tools/`), each loose file in the one of its directory. A
 * folder that directly holds a project is that project's: no solution folder is made for it.
 */
export function folderOperations(
  nodes: SolutionNode[],
  scan: FolderScan,
  into: string,
  choice: FolderChoice,
): SolutionOperation[] {
  const parents = folderNames(into);
  const own =
    // The workspace's own folder is the solution's root; a folder added to the solution folder
    // of its name fills it.
    scan.base === '' ||
    parents.at(-1) === scan.name ||
    scan.projects.some((project) => !project.includes('/'))
      ? []
      : [scan.name];
  const directories = (path: string) => path.split('/').slice(0, -1);
  const absolute = (path: string) => (scan.base ? `${scan.base}/${path}` : path);
  return [
    ...choice.projects.map((project): SolutionOperation => {
      const to = folderPath([...parents, ...own, ...directories(project).slice(0, -1)]);
      return { op: 'addProject', project: absolute(project), ...(to ? { to } : {}) };
    }),
    ...choice.files.map((file): SolutionOperation => {
      const folder = folderPath([...parents, ...own, ...directories(file)]);
      return { op: 'addFile', folder: folder || itemsFolder(nodes), file: absolute(file) };
    }),
  ];
}

/** The C#, F# or VB project whose directory holds a file (the deepest one), if any. */
export function projectOfFile(nodes: SolutionNode[], file: string): string | undefined {
  let best: string | undefined;
  let depth = -1;
  for (const p of allProjects(nodes)) {
    if (!isEvaluable(p.kind)) continue;
    const dir = p.path.split('/').slice(0, -1).join('/');
    const inside = dir === '' || file.startsWith(`${dir}/`);
    const d = dir ? dir.split('/').length : 0;
    if (inside && d > depth) {
      best = p.path;
      depth = d;
    }
  }
  return best;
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
  const projects = allProjects(nodes).filter((p) => isEvaluable(p.kind));
  const chosen = selected?.startsWith('p:') ? selected.slice(2) : undefined;
  if (chosen && projects.some((p) => p.path === chosen)) return chosen;
  return (activeFile && projectOfFile(nodes, activeFile)) || projects[0]?.path;
}

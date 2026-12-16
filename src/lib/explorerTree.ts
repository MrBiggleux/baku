// Rows of the explorer tree (Solution and Files views), computed from the workspace, the
// expanded nodes, the directory listings loaded so far and the MSBuild evaluations received
// (Dependencies node of the projects). Pure functions, tested; the panel
// (components/explorer/) renders the rows in a virtualised list.
import { attachedRoot } from './locations';
import type { NestFolder } from './nesting';
import type { EvaluatedProject, FileEntry, ProjectKind, SolutionNode, Workspace } from './types';

export type ExplorerView = 'solution' | 'files';

/**
 * Listing of a directory (location: relative path, '' for the root, `@<id>` and `@<id>/…` in an
 * attached folder, src/lib/locations.ts): entries, or loading.
 */
export type DirListings = Record<string, FileEntry[] | 'loading'>;

export type RowKind =
  | 'solution'
  | 'solution-folder'
  | 'project'
  // Root of the Files view when folders are attached (issue #38): the workspace folder…
  | 'root'
  // …and an attached folder: a root of both views, after the solution or the workspace folder
  // (issue #66, as Rider's "Attach Existing Folder").
  | 'attached'
  | 'folder'
  | 'file'
  | 'loading'
  // Dependencies of a project (MSBuild evaluation): the node, its groups, their items, and a
  // note when the evaluation failed or is unavailable.
  | 'dependencies'
  | 'dep-group'
  | 'dep-framework'
  | 'dep-package'
  | 'dep-project'
  // Assembly or COM reference (`Reference`, `COMReference` items, issue #65).
  | 'dep-assembly'
  | 'dep-note';

/** Groups of the Dependencies node, in display order. */
export type DependencyGroup = 'frameworks' | 'packages' | 'projects' | 'assemblies';

export interface ExplorerRow {
  /**
   * Unique and stable key: `sln:`, `sf:<path of names>`, `p:<project path>`, `d:` / `f:<path>`,
   * `root:` (the workspace folder of the Files view), `d:@<id>` (an attached folder).
   */
  key: string;
  kind: RowKind;
  label: string;
  depth: number;
  expandable: boolean;
  expanded: boolean;
  /** File or folder path relative to the workspace root, `/` separators (folders, files, projects). */
  path?: string;
  projectKind?: ProjectKind;
  /** Excluded by `.gitignore`, or a package added by the SDK (shown dimmed). */
  ignored?: boolean;
  /** Discreet text after the label: target frameworks of a project, package version, count. */
  detail?: string;
  /** Group of a `dep-group` row. */
  group?: DependencyGroup;
  /** Project of a row of its Dependencies node (relative to the root): what its menu edits. */
  project?: string;
  /** `dep-assembly`: the reference as written (`include`), what removes it. */
  include?: string;
  /** `dep-assembly`: written in an imported file, not in the project (not removable here). */
  imported?: boolean;
  /** Absolute path of a `root` or `attached` row (its tooltip). */
  absolute?: string;
  /** File nested under another one (issue #61): the path of its parent file. */
  nestedIn?: string;
  /**
   * Solution view (issue #34): the solution folder path of a `solution-folder` row
   * (`/src/Shared/`), or the folder holding a project or a solution item ('' = the root).
   */
  solutionFolder?: string;
}

/** Second stage of the explorer: MSBuild evaluations received so far for a workspace. */
export interface DependencyInfo {
  /** Evaluated projects, by project path (relative to the workspace root). */
  projects: Readonly<Record<string, EvaluatedProject>>;
  /** For a project not evaluated yet: in progress, or not possible (no .NET SDK…). */
  pending: 'loading' | 'unavailable';
  /** Translated labels of the rows (`explorer.dependencies` locale zone). */
  labels: Readonly<Record<'dependencies' | DependencyGroup | 'unavailable', string>>;
}

/** Projects that MSBuild evaluates (C#, F#, Visual Basic); others have no Dependencies node. */
export const isEvaluable = (kind: ProjectKind) => kind !== 'other' && kind !== 'web-site';

/** Directory of a relative file path (`src/A/A.csproj` → `src/A`, `a.sln` → ''). */
/** Folder of a web site project (`Site/` → `Site`). */
export const siteFolder = (path: string) => path.replace(/\/+$/, '');

/** A web site on IIS known by its address only (`http://server/Site`). */
const isAddress = (path: string) => path.includes('://');

export const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');

/**
 * Last segment of a path, `/` or `\` separated: an absolute path from the engine keeps the
 * separators of its system (`C:\src\Shop.sln` on Windows).
 */
export const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** `dir` + relative `path`, `.` and `..` resolved (`src/A` + `../B/B.csproj` → `src/B/B.csproj`). */
export function joinPath(dir: string, path: string): string {
  const parts = dir ? dir.split('/') : [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** Target frameworks shown after a project name (`net9.0`, `net8.0, netstandard2.0`). */
export const frameworksText = (project: EvaluatedProject | undefined) =>
  project && !project.error && project.targetFrameworks.length
    ? project.targetFrameworks.join(', ')
    : undefined;

/** Rows of the Dependencies node of an expanded project (the node itself first). */
function dependencyRows(
  path: string,
  depth: number,
  deps: DependencyInfo,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
) {
  const key = `dp:${path}`;
  const open = expanded.has(key);
  out.push({
    key,
    kind: 'dependencies',
    label: deps.labels.dependencies,
    depth,
    expandable: true,
    expanded: open,
    project: path,
  });
  if (!open) return;
  const project = deps.projects[path];
  const note = (label: string) =>
    out.push({
      key: `dn:${path}`,
      kind: 'dep-note',
      label,
      depth: depth + 1,
      expandable: false,
      expanded: false,
      ignored: true,
    });
  if (!project) {
    if (deps.pending === 'loading')
      out.push({
        key: `l:${key}`,
        kind: 'loading',
        label: '',
        depth: depth + 1,
        expandable: false,
        expanded: false,
      });
    else note(deps.labels.unavailable);
    return;
  }
  if (project.error) {
    note(project.error);
    return;
  }
  const dir = dirOf(path);
  const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  const groups: [DependencyGroup, ExplorerRow[]][] = [
    [
      'frameworks',
      project.targetFrameworks.map((framework) => ({
        key: `df:${path}|${framework}`,
        kind: 'dep-framework',
        label: framework,
        depth: depth + 2,
        expandable: false,
        expanded: false,
        project: path,
      })),
    ],
    [
      'packages',
      [...project.packageReferences]
        .sort((a, b) => byName(a.name, b.name))
        .map((p) => ({
          key: `dk:${path}|${p.name}`,
          kind: 'dep-package',
          label: p.name,
          depth: depth + 2,
          expandable: false,
          expanded: false,
          detail: p.version,
          ignored: p.implicit || undefined,
          project: path,
        })),
    ],
    [
      'projects',
      [...project.projectReferences]
        .sort((a, b) => byName(baseName(a), baseName(b)))
        .map((reference) => {
          const target = joinPath(dir, reference);
          return {
            key: `dr:${path}|${target}`,
            kind: 'dep-project',
            label: baseName(target).replace(/\.[^.]+$/, ''),
            depth: depth + 2,
            expandable: false,
            expanded: false,
            path: target,
            project: path,
          };
        }),
    ],
    [
      'assemblies',
      [...(project.assemblyReferences ?? [])]
        .sort((a, b) => byName(a.include, b.include))
        .map((reference) => ({
          key: `da:${path}|${reference.include}`,
          kind: 'dep-assembly',
          // The simple name (`Newtonsoft.Json, Version=…` → `Newtonsoft.Json`).
          label: reference.include.split(',')[0].trim(),
          depth: depth + 2,
          expandable: false,
          expanded: false,
          // The file of its HintPath, relative to the root (the tooltip).
          path: reference.hintPath ? joinPath(dir, reference.hintPath) : undefined,
          detail: reference.com ? 'COM' : undefined,
          project: path,
          include: reference.include,
          imported: !reference.inProject || undefined,
        })),
    ],
  ];
  for (const [group, items] of groups) {
    if (!items.length) continue;
    const groupKey = `dg:${path}|${group}`;
    const groupOpen = expanded.has(groupKey);
    out.push({
      key: groupKey,
      kind: 'dep-group',
      label: deps.labels[group],
      depth: depth + 1,
      expandable: true,
      expanded: groupOpen,
      detail: String(items.length),
      group,
      project: path,
    });
    if (groupOpen) out.push(...items);
  }
}

/**
 * Rows of the files of a directory (and of its expanded sub-directories), depth first. With
 * `nest` (issue #61), a file with nested files is expandable (`f:<path>`), its children follow
 * it one level deeper, in the order of the listing, and are not listed at their own place.
 */
function fileRows(
  dir: string,
  depth: number,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
  nest?: NestFolder | null,
) {
  const listing = dirs[dir];
  if (listing === undefined) return;
  if (listing === 'loading') {
    out.push({
      key: `l:${dir}`,
      kind: 'loading',
      label: '',
      depth,
      expandable: false,
      expanded: false,
    });
    return;
  }
  const nesting = nest?.(dir, listing) ?? null;
  const byPath = nesting ? new Map(listing.map((e) => [e.path, e])) : null;
  const push = (entry: FileEntry, level: number, parent?: string) => {
    const key = `${entry.isDir ? 'd' : 'f'}:${entry.path}`;
    const children = nesting?.children.get(entry.path);
    const expandable = entry.isDir || !!children;
    const open = expandable && expanded.has(key);
    out.push({
      key,
      kind: entry.isDir ? 'folder' : 'file',
      label: entry.name,
      depth: level,
      expandable,
      expanded: open,
      path: entry.path,
      ignored: entry.ignored,
      nestedIn: parent,
    });
    if (!open) return;
    if (entry.isDir) fileRows(entry.path, level + 1, dirs, expanded, out, nest);
    else
      for (const child of children ?? []) {
        const childEntry = byPath?.get(child);
        if (childEntry) push(childEntry, level + 1, entry.path);
      }
  };
  for (const entry of listing) if (!nesting?.parents.has(entry.path)) push(entry, depth);
}

function solutionRows(
  nodes: SolutionNode[],
  depth: number,
  parent: string,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
  deps: DependencyInfo | undefined,
  nest: NestFolder | null | undefined,
) {
  for (const node of nodes) {
    if (node.type === 'folder') {
      const key = `sf:${parent}/${node.name}`;
      const open = expanded.has(key);
      out.push({
        key,
        kind: 'solution-folder',
        label: node.name,
        depth,
        expandable: node.children.length > 0,
        expanded: open,
        solutionFolder: `${parent}/${node.name}/`,
      });
      if (open)
        solutionRows(
          node.children,
          depth + 1,
          `${parent}/${node.name}`,
          dirs,
          expanded,
          out,
          deps,
          nest,
        );
    } else if (node.type === 'project') {
      const key = `p:${node.path}`;
      const open = expanded.has(key);
      out.push({
        key,
        kind: 'project',
        label: node.name,
        depth,
        expandable: true,
        expanded: open,
        path: node.path,
        projectKind: node.kind,
        detail: frameworksText(deps?.projects[node.path]),
        solutionFolder: parent ? `${parent}/` : '',
      });
      // The content of a project: its dependencies (MSBuild evaluation), then the files of its
      // directory, except the project file itself.
      if (open) {
        if (deps && isEvaluable(node.kind))
          dependencyRows(node.path, depth + 1, deps, expanded, out);
        if (node.kind === 'web-site') {
          // A web site is its folder: its files (`web.config`, `*.svc`, `App_Code/`…); an IIS
          // address without a folder in the solution has nothing to list.
          if (!isAddress(node.path))
            fileRows(siteFolder(node.path), depth + 1, dirs, expanded, out, nest);
        } else {
          const before = out.length;
          fileRows(dirOf(node.path), depth + 1, dirs, expanded, out, nest);
          const own = out.findIndex((r, i) => i >= before && r.path === node.path);
          if (own >= 0) out.splice(own, 1);
        }
      }
    } else {
      out.push({
        key: `f:${node.path}`,
        kind: 'file',
        label: baseName(node.path),
        depth,
        expandable: false,
        expanded: false,
        path: node.path,
        solutionFolder: parent ? `${parent}/` : '',
      });
    }
  }
}

/**
 * Visible rows of the explorer. Solution view: the solution, its folders and projects (whose
 * content is their Dependencies node when `deps` is given, then the files of their directory);
 * a folder workspace has no solution, so it always uses the Files view.
 */
/** Order of the Solution view: by name (as Rider and Visual Studio), or as in the solution file. */
export type SolutionSort = 'name' | 'file';

// Natural, case-insensitive comparison: `Project2` before `Project10`, accents ignored.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Name a node is sorted by: folder or project name, file name of a solution item. */
const sortName = (node: SolutionNode) => (node.type === 'file' ? baseName(node.path) : node.name);

/** Rank of a node kind: solution folders first, then projects, then solution items. */
const KIND_RANK: Record<SolutionNode['type'], number> = { folder: 0, project: 1, file: 2 };

// Sorted trees, cached by the original array: the workspace object only changes when it is
// reloaded, so sorting runs once per workspace, not on every render.
const sortedCache = new WeakMap<SolutionNode[], SolutionNode[]>();

/** Solution tree sorted at every level: folders, then projects, then items, each by name. */
export function sortSolutionNodes(nodes: SolutionNode[]): SolutionNode[] {
  const cached = sortedCache.get(nodes);
  if (cached) return cached;
  const sorted = nodes
    .map((node) =>
      node.type === 'folder' ? { ...node, children: sortSolutionNodes(node.children) } : node,
    )
    .sort(
      (a, b) => KIND_RANK[a.type] - KIND_RANK[b.type] || collator.compare(sortName(a), sortName(b)),
    );
  sortedCache.set(nodes, sorted);
  return sorted;
}

export function explorerRows(
  workspace: Workspace,
  view: ExplorerView,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  deps?: DependencyInfo,
  sort: SolutionSort = 'name',
  nest?: NestFolder | null,
): ExplorerRow[] {
  const out: ExplorerRow[] = [];
  const attached = workspace.attached ?? [];
  if (view === 'files' || workspace.kind === 'folder') {
    if (!attached.length) {
      fileRows('', 0, dirs, expanded, out, nest);
      return out;
    }
    // One root per folder, the workspace folder first (as VS Code's multi-root workspaces).
    const open = expanded.has('root:');
    out.push({
      key: 'root:',
      kind: 'root',
      label: baseName(workspace.root.replace(/\\/g, '/').replace(/\/+$/, '')) || workspace.name,
      depth: 0,
      expandable: true,
      expanded: open,
      path: '',
      absolute: workspace.root,
    });
    if (open) fileRows('', 1, dirs, expanded, out, nest);
    attachedRows(workspace, 0, dirs, expanded, out, nest);
    return out;
  }
  const open = expanded.has('sln:');
  out.push({
    key: 'sln:',
    kind: 'solution',
    label: workspace.name,
    depth: 0,
    expandable: true,
    expanded: open,
    path: baseName(workspace.path),
  });
  if (open) {
    const nodes =
      sort === 'name' ? sortSolutionNodes(workspace.solution.nodes) : workspace.solution.nodes;
    solutionRows(nodes, 1, '', dirs, expanded, out, deps, nest);
  }
  // Attached folders are roots next to the solution, as in Rider (issue #66).
  attachedRows(workspace, 0, dirs, expanded, out, nest);
  return out;
}

/** Rows of the attached folders (in their order) and of their expanded content. */
function attachedRows(
  workspace: Workspace,
  depth: number,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
  nest: NestFolder | null | undefined,
) {
  for (const folder of workspace.attached ?? []) {
    const path = attachedRoot(folder.id);
    const key = `d:${path}`;
    const open = expanded.has(key);
    out.push({
      key,
      kind: 'attached',
      label: folder.name,
      depth,
      expandable: true,
      expanded: open,
      path,
      absolute: folder.path,
    });
    if (open) fileRows(path, depth + 1, dirs, expanded, out, nest);
  }
}

/** Directories whose listing the visible rows need (expanded projects and folders). */
export function neededDirs(rows: ExplorerRow[], view: ExplorerView, isFolder: boolean): string[] {
  // With attached folders, the Files view has a root row: its listing follows it.
  const rooted = rows[0]?.kind === 'root';
  const dirs = (view === 'files' || isFolder) && !rooted ? [''] : [];
  for (const row of rows)
    if (row.expanded) {
      if (row.kind === 'project' && row.path) {
        if (row.projectKind !== 'web-site') dirs.push(dirOf(row.path));
        else if (!isAddress(row.path)) dirs.push(siteFolder(row.path));
      } else if (row.kind === 'root') dirs.push('');
      else if ((row.kind === 'folder' || row.kind === 'attached') && row.path) dirs.push(row.path);
    }
  return dirs;
}

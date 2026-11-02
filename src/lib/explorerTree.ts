// Rows of the explorer tree (Solution and Files views), computed from the workspace, the
// expanded nodes and the directory listings loaded so far. Pure functions, tested; the panel
// (components/explorer/) renders the rows in a virtualised list.
import type { FileEntry, ProjectKind, SolutionNode, Workspace } from './types';

export type ExplorerView = 'solution' | 'files';

/** Listing of a directory (relative path, '' for the root): entries, or loading. */
export type DirListings = Record<string, FileEntry[] | 'loading'>;

export type RowKind = 'solution' | 'solution-folder' | 'project' | 'folder' | 'file' | 'loading';

export interface ExplorerRow {
  /** Unique and stable key: `sln:`, `sf:<path of names>`, `p:<project path>`, `d:` / `f:<path>`. */
  key: string;
  kind: RowKind;
  label: string;
  depth: number;
  expandable: boolean;
  expanded: boolean;
  /** File or folder path relative to the workspace root, `/` separators (folders, files, projects). */
  path?: string;
  projectKind?: ProjectKind;
  /** Excluded by `.gitignore` (shown dimmed). */
  ignored?: boolean;
}

/** Directory of a relative file path (`src/A/A.csproj` → `src/A`, `a.sln` → ''). */
export const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** Last segment of a path. */
export const baseName = (path: string) => path.split('/').pop() ?? path;

/** Rows of the files of a directory (and of its expanded sub-directories), depth first. */
function fileRows(
  dir: string,
  depth: number,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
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
  for (const entry of listing) {
    const key = `${entry.isDir ? 'd' : 'f'}:${entry.path}`;
    const open = entry.isDir && expanded.has(key);
    out.push({
      key,
      kind: entry.isDir ? 'folder' : 'file',
      label: entry.name,
      depth,
      expandable: entry.isDir,
      expanded: open,
      path: entry.path,
      ignored: entry.ignored,
    });
    if (open) fileRows(entry.path, depth + 1, dirs, expanded, out);
  }
}

function solutionRows(
  nodes: SolutionNode[],
  depth: number,
  parent: string,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
  out: ExplorerRow[],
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
      });
      if (open)
        solutionRows(node.children, depth + 1, `${parent}/${node.name}`, dirs, expanded, out);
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
      });
      // The content of a project: the files of its directory, except the project file itself.
      if (open) {
        const before = out.length;
        fileRows(dirOf(node.path), depth + 1, dirs, expanded, out);
        const own = out.findIndex((r, i) => i >= before && r.path === node.path);
        if (own >= 0) out.splice(own, 1);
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
      });
    }
  }
}

/**
 * Visible rows of the explorer. Solution view: the solution, its folders and projects (whose
 * content is the files of their directory); a folder workspace has no solution, so it always
 * uses the Files view.
 */
export function explorerRows(
  workspace: Workspace,
  view: ExplorerView,
  dirs: DirListings,
  expanded: ReadonlySet<string>,
): ExplorerRow[] {
  const out: ExplorerRow[] = [];
  if (view === 'files' || workspace.kind === 'folder') {
    fileRows('', 0, dirs, expanded, out);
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
  if (open) solutionRows(workspace.solution.nodes, 1, '', dirs, expanded, out);
  return out;
}

/** Directories whose listing the visible rows need (expanded projects and folders). */
export function neededDirs(rows: ExplorerRow[], view: ExplorerView, isFolder: boolean): string[] {
  const dirs = view === 'files' || isFolder ? [''] : [];
  for (const row of rows)
    if (row.expanded) {
      if (row.kind === 'project' && row.path) dirs.push(dirOf(row.path));
      else if (row.kind === 'folder' && row.path) dirs.push(row.path);
    }
  return dirs;
}

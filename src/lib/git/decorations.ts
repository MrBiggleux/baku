// Git state of the explorer rows (issue #75): the status entries of a workspace as lookups by
// path, folders aggregating what they hold, untracked folders covering their content. Built
// once per batch of changes (never per row or per render), read in O(depth) by each visible row.
import type { ExplorerRow } from '../explorerTree';
import type { FileState, GitStatus, GitStatusEntry } from './types';

export interface GitDecorations {
  /** State of each changed file (and of each untracked folder). */
  files: ReadonlyMap<string, FileState>;
  /** State of each folder holding changes: the most telling of its content. */
  dirs: ReadonlyMap<string, FileState>;
  /** Untracked folders, not expanded by the engine: everything in them is untracked. */
  untracked: ReadonlySet<string>;
  /** Number of changed paths. */
  count: number;
}

/** Weight of a state for a folder: a conflict first, then a change, an addition, the rest. */
const WEIGHT: Record<FileState, number> = {
  conflicted: 5,
  modified: 4,
  deleted: 4,
  renamed: 4,
  added: 3,
  untracked: 2,
};

/** State a folder shows for a state of its content. */
const FOLDER: Record<FileState, FileState> = {
  conflicted: 'conflicted',
  modified: 'modified',
  deleted: 'modified',
  renamed: 'modified',
  added: 'added',
  untracked: 'untracked',
};

export const EMPTY_DECORATIONS: GitDecorations = {
  files: new Map(),
  dirs: new Map(),
  untracked: new Set(),
  count: 0,
};

export function buildDecorations(entries: Iterable<GitStatusEntry>): GitDecorations {
  const files = new Map<string, FileState>();
  const dirs = new Map<string, FileState>();
  const untracked = new Set<string>();
  let count = 0;
  for (const entry of entries) {
    count++;
    files.set(entry.path, entry.state);
    if (entry.directory) untracked.add(entry.path);
    const shown = FOLDER[entry.state];
    // Every parent folder, up to the root ('').
    let at = entry.path.lastIndexOf('/');
    let dir = at < 0 ? '' : entry.path.slice(0, at);
    for (;;) {
      const current = dirs.get(dir);
      if (current && WEIGHT[current] >= WEIGHT[shown]) break;
      dirs.set(dir, shown);
      if (dir === '') break;
      at = dir.lastIndexOf('/');
      dir = at < 0 ? '' : dir.slice(0, at);
    }
  }
  return { files, dirs, untracked, count };
}

/** State of a path of the explorer (`dir`: a folder row), `undefined` when unchanged. */
export function gitStateOf(
  deco: GitDecorations,
  path: string,
  dir: boolean,
): FileState | undefined {
  const own = deco.files.get(path) ?? (dir ? deco.dirs.get(path) : undefined);
  if (own) return own;
  if (!deco.untracked.size) return undefined;
  // Inside an untracked folder.
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1))
    if (deco.untracked.has(path.slice(0, at))) return 'untracked';
  return undefined;
}

/**
 * Status entries after a batch: the entries of `paths` (and below them, a path may be a
 * folder) replaced by those of `update`; `paths` null: `update` is the whole status.
 */
export function mergeStatus(
  entries: ReadonlyMap<string, GitStatusEntry>,
  paths: readonly string[] | null,
  update: GitStatus,
): Map<string, GitStatusEntry> {
  if (paths === null) return new Map(update.entries.map((e) => [e.path, e]));
  const next = new Map(entries);
  const touched = new Set(paths);
  // The path itself or one of its folders was in the batch: O(depth) per entry.
  const covered = (path: string) => {
    if (touched.has(path)) return true;
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1))
      if (touched.has(path.slice(0, at))) return true;
    return false;
  };
  for (const path of [...next.keys()]) if (covered(path)) next.delete(path);
  for (const entry of update.entries) next.set(entry.path, entry);
  return next;
}

/** Git state of a row of the explorer (files, folders, projects, the root, the solution). */
export function rowGitState(
  deco: GitDecorations,
  row: Pick<ExplorerRow, 'kind' | 'path' | 'ignored'>,
): FileState | undefined {
  const path = row.path;
  if (path === undefined || path.startsWith('@') || row.ignored) return undefined;
  switch (row.kind) {
    case 'file':
    case 'solution':
      return gitStateOf(deco, path, false);
    case 'folder':
    case 'root':
      return gitStateOf(deco, path, true);
    case 'project': {
      const at = path.lastIndexOf('/');
      return gitStateOf(deco, at < 0 ? '' : path.slice(0, at), true);
    }
    default:
      return undefined;
  }
}

/** Letter of a state (the badge of the explorer, readable without colours). */
export const GIT_LETTERS: Record<FileState, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: 'C',
};

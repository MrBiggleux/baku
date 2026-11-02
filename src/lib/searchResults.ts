// Results of find in files (issue #19): merging the batches of the engine, and the rows of the
// virtualised results tree (files → matches). Pure functions, tested; the panel is
// components/search/SearchPanel.tsx.
import { displayPath } from './locations';
import type { FileMatches, LineMatch } from './types';

/**
 * Adds a batch to the files received so far, kept sorted by path (both lists are sorted: a
 * linear merge, no full sort at every batch). Returns a new array; file objects are kept.
 */
export function mergeFiles(files: readonly FileMatches[], batch: FileMatches[]): FileMatches[] {
  if (!batch.length) return files as FileMatches[];
  const added = [...batch].sort((a, b) => compare(a.path, b.path));
  const out: FileMatches[] = [];
  let i = 0;
  let j = 0;
  while (i < files.length || j < added.length) {
    if (j >= added.length || (i < files.length && compare(files[i].path, added[j].path) <= 0))
      out.push(files[i++]);
    else out.push(added[j++]);
  }
  return out;
}

/**
 * Code-unit order of the paths: fast, and the same on every system. Files of attached folders
 * (`@<id>/…`, issue #38) come after those of the workspace root, grouped by folder.
 */
const compare = (a: string, b: string) => {
  const rank = Number(a.startsWith('@')) - Number(b.startsWith('@'));
  return rank || (a < b ? -1 : a > b ? 1 : 0);
};

/** Globs typed in a field, separated by commas (`*.cs, src/**`). */
export const splitGlobs = (text: string) =>
  text
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);

export type SearchRow =
  | {
      kind: 'file';
      /** `f:<path>`. */
      key: string;
      path: string;
      name: string;
      /** Folder of the file ('' at the root). */
      dir: string;
      count: number;
      expanded: boolean;
    }
  | {
      kind: 'match';
      /** `m:<path>:<index>`. */
      key: string;
      path: string;
      match: LineMatch;
    };

interface FileRows {
  open: SearchRow;
  closed: SearchRow;
  matches: SearchRow[];
}

// React tip: rows are cached per file object (a file never changes once received), so the
// memoised row components keep the same props while results stream in, and only new rows render.
const cache = new WeakMap<FileMatches, FileRows>();

function rowsOf(file: FileMatches): FileRows {
  let rows = cache.get(file);
  if (!rows) {
    const slash = file.path.lastIndexOf('/');
    const header = {
      kind: 'file' as const,
      key: `f:${file.path}`,
      path: file.path,
      name: file.path.slice(slash + 1),
      // In an attached folder, its label first (`contoso-ui/src/app`).
      dir: slash < 0 ? '' : displayPath(file.path.slice(0, slash)),
      count: file.matches.length,
    };
    rows = {
      open: { ...header, expanded: true },
      closed: { ...header, expanded: false },
      matches: file.matches.map((match, i) => ({
        kind: 'match' as const,
        key: `m:${file.path}:${i}`,
        path: file.path,
        match,
      })),
    };
    cache.set(file, rows);
  }
  return rows;
}

/** Visible rows: each file, then its matches unless it is collapsed. */
export function searchRows(
  files: readonly FileMatches[],
  collapsed: ReadonlySet<string>,
): SearchRow[] {
  const out: SearchRow[] = [];
  for (const file of files) {
    const rows = rowsOf(file);
    if (collapsed.has(file.path)) out.push(rows.closed);
    else {
      out.push(rows.open);
      // A loop rather than `push(...rows)`: a file may have thousands of matches.
      for (const row of rows.matches) out.push(row);
    }
  }
  return out;
}

/** Parts of a match preview: before, match, after (UTF-16 offsets, as JavaScript strings). */
export function previewParts(match: LineMatch): [string, string, string] {
  const { text, start, length } = match;
  const end = Math.min(text.length, start + length);
  return [text.slice(0, start), text.slice(start, end), text.slice(end)];
}

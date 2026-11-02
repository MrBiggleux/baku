/*
 * Types of the contract between the UI and the engine (`src/lib/backend/index.ts`). Rust types
 * are serialised in camelCase, enums in kebab-case.
 */

/** Information about the running application (`app_info`). */
export interface AppInfo {
  version: string;
  platform: 'windows' | 'macos' | 'linux' | 'web';
}

/** What was opened (`baku_core::workspace::WorkspaceKind`). */
export type WorkspaceKind = 'folder' | 'sln' | 'slnx' | 'project';

export type ProjectKind = 'c-sharp' | 'f-sharp' | 'visual-basic' | 'other';

/** Node of the solution tree, in file order; paths relative to the workspace root, `/` separators. */
export type SolutionNode =
  | { type: 'folder'; name: string; children: SolutionNode[] }
  | { type: 'project'; name: string; path: string; kind: ProjectKind }
  | { type: 'file'; path: string };

export interface Solution {
  nodes: SolutionNode[];
  /** `Debug|Any CPU`… */
  configurations: string[];
}

/** An opened workspace (`workspace_open`). */
export interface Workspace {
  kind: WorkspaceKind;
  name: string;
  /** What the user opened. */
  path: string;
  /** Root directory (the folder, or the directory of the file). */
  root: string;
  /** Empty for a folder: the explorer then shows the Files view. */
  solution: Solution;
}

/** Entry of the Files view (`files_list`), one directory level at a time. */
export interface FileEntry {
  name: string;
  /** Relative to the workspace root, `/` separators. */
  path: string;
  isDir: boolean;
  /** Excluded by `.gitignore` (listed only when ignored files are shown). */
  ignored: boolean;
}

// ── Find in files (issue #19, `baku_core::search`) ──────────────────────────────────────────

/** What to search (`search_start`). Globs use the `.gitignore` syntax (`*.cs`, `src/**`). */
export interface SearchOptions {
  query: string;
  /** `query` is a regular expression; otherwise a literal text. */
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  /** Files to search; empty: all. */
  include: string[];
  /** Files and folders to skip. */
  exclude: string[];
  /** Also search what `.gitignore` excludes. */
  includeIgnored: boolean;
  /** Matches kept at most (engine default: 20 000). */
  maxResults?: number;
  /** Larger files are skipped, in bytes (engine default: 4 MiB). */
  maxFileSize?: number;
}

/** One match; columns and lengths in UTF-16 code units (JavaScript strings, editor). */
export interface LineMatch {
  /** 1-based. */
  line: number;
  /** 1-based column in the full line. */
  column: number;
  length: number;
  /** Preview of the line around the match (trimmed, `…` where cut). */
  text: string;
  /** Offset of the match in `text`. */
  start: number;
}

/** Matches of one file, in line order. */
export interface FileMatches {
  /** Relative to the searched root, `/` separators. */
  path: string;
  matches: LineMatch[];
}

/** Summary of a finished search. */
export interface SearchStats {
  /** Files with at least one match. */
  files: number;
  matches: number;
  /** Files read. */
  searched: number;
  /** The match limit was reached: other matches may exist. */
  limitHit: boolean;
  cancelled: boolean;
  elapsedMs: number;
}

/** What a running search reports: a batch of files, then its end (summary or error). */
export type SearchUpdate =
  { files: FileMatches[] } | { done: true; stats?: SearchStats; error?: unknown };

// Git state of a workspace (issue #75), as the engine sends it (`baku_core::git`,
// src-tauri/src/git.rs). Types only: the engines import this module.

/** Branch and position of a workspace's repository (status bar). */
export interface GitInfo {
  /** Working directory of the repository (what the `gitsune://` links name). */
  repoRoot: string;
  /** Workspace root relative to the repository (`/` separators, `''`: the same folder). */
  prefix: string;
  /** Checked-out branch; `null` when detached. */
  branch: string | null;
  /** Full id of HEAD; `null` in a repository without commits. */
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  /** An operation in progress. */
  operation: 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect' | null;
}

export type FileState = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';

export interface GitStatusEntry {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  state: FileState;
  /** An untracked folder, not expanded: everything in it is untracked. */
  directory: boolean;
}

export interface GitStatus {
  entries: GitStatusEntry[];
  /** More changed paths than the engine returns: the list is partial. */
  truncated: boolean;
}

/** A hunk of a document against HEAD (gutter). */
export interface LineChange {
  kind: 'added' | 'modified' | 'deleted';
  /** First line in the document (1-based); for a deletion, the line after the removed ones. */
  start: number;
  /** Lines of the document in the hunk (0 for a deletion). */
  count: number;
  /** Lines of HEAD that the hunk replaces. */
  oldLines: string[];
}

export interface BlameHunk {
  /** `null`: lines not committed yet. */
  commit: string | null;
  start: number;
  lines: number;
  origPath: string;
  origStart: number;
}

export interface BlameCommit {
  id: string;
  author: string;
  email: string;
  /** Author time, seconds since the epoch. */
  time: number;
  summary: string;
}

export interface FileBlame {
  hunks: BlameHunk[];
  commits: BlameCommit[];
  /** Not computed: binary, too large, outside a repository or ignored. */
  unavailable: boolean;
}

/** A branch of the repository (the branch picker). */
export interface BranchInfo {
  /** Short name: `main`, `origin/main`. */
  name: string;
  remote: boolean;
  current: boolean;
  /** Upstream of a local branch (`origin/main`). */
  upstream: string | null;
  /** Time of its last commit, seconds since the epoch. */
  time: number;
  summary: string;
}

export type FileChange = 'added' | 'modified' | 'renamed' | 'deleted';

/** A commit that changed a file (its history). */
export interface FileCommit {
  commit: BlameCommit;
  /** Path of the file in that commit, in the repository. */
  path: string;
  /** Path before that commit when it renamed the file. */
  oldPath: string | null;
  change: FileChange;
  /** First parent (`null`: the first commit). */
  parent: string | null;
}

export interface FileHistory {
  /** Newest first. */
  commits: FileCommit[];
  /** The limit was reached, or the walk stopped before the first commit. */
  truncated: boolean;
}

/** A change in the Git directory of a watched root (a commit, a checkout, a fetch…). */
export interface GitEvent {
  key: string;
}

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

/** Newer Baku version published on the downloads website (Bestiaire), `update_check`. */
export interface UpdateInfo {
  current: string;
  version: string;
  date: string | null;
  /** Release notes (Markdown). */
  notes: string;
  prerelease: boolean;
  /** Installer for this system; `null`: nothing to download here (website page). */
  file: { name: string; size: number } | null;
  /** The installer will be checked by signature (on top of its SHA-256 digest). */
  signed: boolean;
  /** In-place installation then restart (Windows, AppImage); otherwise the file is opened. */
  installs: boolean;
  pageUrl: string;
}

/** Download progress of an update (`update_download` channel), in bytes. */
export interface DownloadProgress {
  received: number;
  /** 0 when unknown. */
  total: number;
}

/** Outcome of the installation: restart, or file opened by the system. */
export type InstallOutcome = 'restarting' | 'opened';

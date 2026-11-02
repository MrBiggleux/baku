import type {
  AppInfo,
  DotnetEvaluation,
  DotnetStatus,
  DownloadProgress,
  FileEntry,
  InstallOutcome,
  UpdateInfo,
  Workspace,
} from '../types';

/**
 * Contract between the UI and the engine. Two implementations:
 * - `tauri.ts`: the Rust engine through Tauri commands (`src-tauri/src/commands.rs`);
 * - `demo.ts`: simulated workspaces in memory, to develop and take screenshots of the whole
 *   UI in a browser (`npm run dev`), without Tauri.
 * Keep the three aligned with the Rust commands.
 */
export interface Backend {
  /** Version and platform of the application. */
  appInfo(): Promise<AppInfo>;
  /** Zoom of the window (text size, an accessibility setting): 1 = 100 %. */
  setZoom(scale: number): Promise<void>;
  /** Opens a folder, a `.sln`, a `.slnx` or a project file. */
  openWorkspace(path: string): Promise<Workspace>;
  /**
   * Asks the user for a folder (`folder`) or a solution / project file (`solution`) with the
   * system dialog; `null` when cancelled (always in demo mode).
   */
  pickWorkspace(kind: 'folder' | 'solution'): Promise<string | null>;
  /**
   * Entries of one directory of the workspace (`relative` = '' for the root), folders first.
   * `exclusions`: extra folder or file names to hide; `showIgnored`: list `.gitignore`d entries.
   */
  listFiles(
    root: string,
    relative: string,
    exclusions: string[],
    showIgnored: boolean,
  ): Promise<FileEntry[]>;
  /** Newer Baku version on the Bestiaire website (`null`: up to date); prereleases if asked. */
  checkUpdate(prerelease: boolean): Promise<UpdateInfo | null>;
  /** Downloads and checks (digest, signature) the installer of `version` found by the last check. */
  downloadUpdate(version: string, onProgress: (progress: DownloadProgress) => void): Promise<void>;
  /** Launches the downloaded installer (Baku closes and restarts), or opens it. */
  installUpdate(): Promise<InstallOutcome>;
  /** Opens an `https://` address in the default browser. */
  openUrl(url: string): Promise<void>;
  /** .NET SDK, workspace host and MSBuild of a main tab; never starts the host. */
  dotnetStatus(tabId: string): Promise<DotnetStatus>;
  /**
   * MSBuild evaluation of projects (paths relative to the solution directory) by the workspace
   * host of the tab, started on first use; cached on disk. Slow (seconds): call it after
   * start-up, in small batches.
   */
  evaluateProjects(
    tabId: string,
    solutionPath: string,
    projectPaths: string[],
    configuration?: string,
  ): Promise<DotnetEvaluation>;
  /** Stops the workspace host of a tab (the tab was closed). */
  dotnetStop(tabId: string): Promise<void>;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// React tip: a top-level `await` in a module is resolved before any component that imports it
// renders, so components can use `backend` synchronously, without a context provider.
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;

export const inDemo = !isTauri;

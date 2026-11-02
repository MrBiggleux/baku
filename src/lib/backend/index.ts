import type {
  AppInfo,
  DotnetEvaluation,
  DotnetStatus,
  DownloadProgress,
  FileEntry,
  FsEvent,
  InstallOutcome,
  LspEvent,
  LspTextChange,
  SearchOptions,
  SearchUpdate,
  Shell,
  TerminalEvent,
  TextFile,
  ToolStatus,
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

  /* Integrated terminal (`src-tauri/src/terminal.rs`). */
  /** Shells installed on the machine, the default one marked (`isDefault`). */
  listShells(): Promise<Shell[]>;
  /**
   * Starts a shell (`shellId` empty: the default one) in a pseudo-terminal owned by a main tab;
   * returns the terminal id. Its output and its end come through `onTerminalEvent`.
   */
  spawnTerminal(
    tabId: string,
    shellId: string,
    cwd: string,
    cols: number,
    rows: number,
  ): Promise<string>;
  /** Sends typed or pasted text to a terminal. */
  writeTerminal(id: string, data: string): Promise<void>;
  resizeTerminal(id: string, cols: number, rows: number): Promise<void>;
  killTerminal(id: string): Promise<void>;
  /** Kills every terminal of a main tab (the tab was closed). */
  killTabTerminals(tabId: string): Promise<void>;
  /**
   * Output and exit of every terminal, coalesced by the engine (one event per frame at most).
   * Returns the function that stops listening.
   */
  onTerminalEvent(listener: (event: TerminalEvent) => void): () => void;
  /** Opens a web link in the system browser (links of the terminal). */
  openUrl(url: string): Promise<void>;
  /**
   * Find in files under `root` (issue #19). Results come through `onUpdate` in batches (every
   * ~50 ms), then a final `{ done }` with the summary or the error (`invalid-pattern`…).
   * Resolves once the search has started, with the function that cancels it (a final
   * `{ done }` still follows, `stats.cancelled` set).
   */
  startSearch(
    root: string,
    options: SearchOptions,
    onUpdate: (update: SearchUpdate) => void,
  ): Promise<() => void>;
  /**
   * Reads a text file of the workspace (`path` relative to `root`, `/` separators) for the
   * editor. Paths leaving the root are refused (`outside-workspace`); binary or undecodable
   * content is `invalid-data`.
   */
  readFile(root: string, path: string): Promise<TextFile>;
  /** Saves a text file of the workspace (atomic write, encoding of the existing file kept). */
  writeFile(root: string, path: string, text: string): Promise<void>;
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
  /**
   * Watches the workspace of a main tab (issues #14, #16): changes on disk come through
   * `onFsEvent`, in batches (300 ms of quiet, 2 s at most). No effect if the tab already
   * watches this root; another root replaces the previous watch.
   */
  watchWorkspace(tabId: string, root: string): Promise<void>;
  /** Stops watching the workspace of a main tab (the tab was closed). */
  unwatchWorkspace(tabId: string): Promise<void>;
  /** Changes on disk of every watched workspace. Returns the function that stops listening. */
  onFsEvent(listener: (event: FsEvent) => void): () => void;

  /* Language servers (issues #24–#26, `src-tauri/src/lsp.rs`), driven by src/editor/lsp.ts. */
  /**
   * Opens a document in the server of its language for a main tab; the server is started on
   * the first document (downloaded on first use): may take long, the editor never waits.
   * `root`: workspace folder; `workspace`: what the tab opened (folder, solution, project).
   */
  lspOpen(
    tabId: string,
    language: string,
    root: string,
    workspace: string,
    path: string,
    version: number,
    text: string,
  ): Promise<void>;
  /** Incremental changes of an open document; ignored while its server does not run. */
  lspChange(
    tabId: string,
    language: string,
    path: string,
    version: number,
    changes: LspTextChange[],
  ): Promise<void>;
  lspSaved(tabId: string, language: string, path: string): Promise<void>;
  lspClose(tabId: string, language: string, path: string): Promise<void>;
  /**
   * LSP request (`textDocument/…`, `completionItem/resolve`) about a document at `version`:
   * the engine adds `textDocument`, and a relative `path` next to every URI of the answer.
   * `null` while the server is not ready. `requestId` (unique) is what `lspCancel` takes.
   */
  lspRequest(
    tabId: string,
    language: string,
    path: string | null,
    version: number | null,
    method: string,
    params: unknown,
    requestId: number,
  ): Promise<unknown>;
  lspCancel(requestId: number): Promise<void>;
  /** `capabilities` of the running server (trigger characters, token legend), or `null`. */
  lspCapabilities(tabId: string, language: string): Promise<unknown>;
  /** Stops the server and forgets its failure: the next document starts it again. */
  lspRestart(tabId: string, language: string): Promise<void>;
  /** Cancels the download that starts a server. */
  lspCancelStart(tabId: string, language: string): Promise<void>;
  /** Stops the servers of a tab (closed). */
  lspStop(tabId: string): Promise<void>;
  /** States, progress, diagnostics of every server. Returns the function that stops listening. */
  onLspEvent(listener: (event: LspEvent) => void): () => void;
  /** Tools downloaded on first use, and whether they are installed. */
  toolsStatus(): Promise<ToolStatus[]>;
  /** Asks the user for an offline bundle of the tools (`npm run tools:bundle`); `null`: cancelled. */
  pickToolsBundle(): Promise<string | null>;
  /** Installs the tools of an offline bundle; returns their names. */
  importTools(path: string): Promise<string[]>;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// React tip: a top-level `await` in a module is resolved before any component that imports it
// renders, so components can use `backend` synchronously, without a context provider.
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;

export const inDemo = !isTauri;

import type { AppInfo, FileEntry, SearchOptions, SearchUpdate, Workspace } from '../types';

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
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// React tip: a top-level `await` in a module is resolved before any component that imports it
// renders, so components can use `backend` synchronously, without a context provider.
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;

export const inDemo = !isTauri;

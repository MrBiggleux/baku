import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type {
  AppInfo,
  DotnetEvaluation,
  DotnetStatus,
  DownloadProgress,
  FileEntry,
  FileMatches,
  FsEvent,
  InstallOutcome,
  LspEvent,
  SearchOptions,
  SearchStats,
  SearchUpdate,
  Shell,
  TerminalEvent,
  TextFile,
  ToolStatus,
  UpdateInfo,
  Workspace,
} from '../types';
import type { Backend } from './index';

/**
 * Rust engine through the Tauri commands (`src-tauri/src/commands.rs`). Tauri converts
 * camelCase argument names into snake_case on the Rust side. Failures are structured errors
 * `{ code, subject?, detail? }` (`baku_core::Error`).
 */
export const tauriBackend: Backend = {
  appInfo: () => invoke<AppInfo>('app_info'),
  // Webview zoom (permission `core:webview:allow-set-webview-zoom`, capabilities/default.json).
  setZoom: (scale) => getCurrentWebview().setZoom(scale),
  openWorkspace: (path) => invoke<Workspace>('workspace_open', { path }),
  pickWorkspace: async (kind) => {
    const picked = await open(
      kind === 'folder'
        ? { directory: true }
        : {
            filters: [
              { name: 'Solution', extensions: ['sln', 'slnx', 'csproj', 'fsproj', 'vbproj'] },
            ],
          },
    );
    return typeof picked === 'string' ? picked : null;
  },
  listFiles: (root, relative, exclusions, showIgnored) =>
    invoke<FileEntry[]>('files_list', { root, relative, exclusions, showIgnored }),
  checkUpdate: (prerelease) => invoke<UpdateInfo | null>('update_check', { prerelease }),
  downloadUpdate: (version, onProgress) => {
    // A channel streams the progress of this download only (no global event to filter).
    const channel = new Channel<DownloadProgress>();
    channel.onmessage = onProgress;
    return invoke<void>('update_download', { version, onProgress: channel });
  },
  installUpdate: () => invoke<InstallOutcome>('update_install'),
  // Permission `opener:allow-open-url` (https only, capabilities/default.json).
  // Integrated terminal (`src-tauri/src/terminal.rs`).
  listShells: () => invoke<Shell[]>('terminal_shells'),
  spawnTerminal: (tabId, shellId, cwd, cols, rows) =>
    invoke<string>('terminal_spawn', { tabId, shellId, cwd, cols, rows }),
  writeTerminal: (id, data) => invoke('terminal_write', { id, data }),
  resizeTerminal: (id, cols, rows) => invoke('terminal_resize', { id, cols, rows }),
  killTerminal: (id) => invoke('terminal_kill', { id }),
  killTabTerminals: (tabId) => invoke('terminal_kill_tab', { tabId }),
  onTerminalEvent: (listener) => {
    // `listen` is asynchronous: stopping before it is ready stops as soon as it is.
    const stop = listen<TerminalEvent>('baku://terminal', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Permission `opener:allow-open-url` (http, https, mailto: capabilities/default.json).
  openUrl: (url) => openUrl(url),
  startSearch,
  readFile: (root, path) => invoke<TextFile>('files_read', { root, path }),
  writeFile: (root, path, text) => invoke<void>('files_write', { root, path, text }),
  dotnetStatus: (tabId) => invoke<DotnetStatus>('dotnet_status', { tabId }),
  evaluateProjects: (tabId, solutionPath, projectPaths, configuration) =>
    invoke<DotnetEvaluation>('dotnet_evaluate_projects', {
      tabId,
      solutionPath,
      projectPaths,
      configuration: configuration ?? null,
    }),
  dotnetStop: (tabId) => invoke<void>('dotnet_stop', { tabId }),
  // File watchers, one per main tab (`src-tauri/src/watch.rs`).
  watchWorkspace: (tabId, root) => invoke<void>('watch_start', { tabId, root }),
  unwatchWorkspace: (tabId) => invoke<void>('watch_stop', { tabId }),
  onFsEvent: (listener) => {
    const stop = listen<FsEvent>('baku://fs', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  // Language servers and their tools (`src-tauri/src/lsp.rs`).
  lspOpen: (tabId, language, root, workspace, path, version, text) =>
    invoke<void>('lsp_open', { tabId, language, root, workspace, path, version, text }),
  lspChange: (tabId, language, path, version, changes) =>
    invoke<void>('lsp_change', { tabId, language, path, version, changes }),
  lspSaved: (tabId, language, path) => invoke<void>('lsp_saved', { tabId, language, path }),
  lspClose: (tabId, language, path) => invoke<void>('lsp_close', { tabId, language, path }),
  lspRequest: (tabId, language, path, version, method, params, requestId) =>
    invoke<unknown>('lsp_request', {
      tabId,
      language,
      path,
      version,
      method,
      params,
      requestId,
    }),
  lspCancel: (requestId) => invoke<void>('lsp_cancel', { requestId }),
  lspCapabilities: (tabId, language) => invoke<unknown>('lsp_capabilities', { tabId, language }),
  lspRestart: (tabId, language) => invoke<void>('lsp_restart', { tabId, language }),
  lspCancelStart: (tabId, language) => invoke<void>('lsp_cancel_start', { tabId, language }),
  lspStop: (tabId) => invoke<void>('lsp_stop', { tabId }),
  onLspEvent: (listener) => {
    const stop = listen<LspEvent>('baku://lsp', (event) => listener(event.payload));
    return () => void stop.then((unlisten) => unlisten());
  },
  toolsStatus: () => invoke<ToolStatus[]>('tools_status'),
  pickToolsBundle: async () => {
    const picked = await open({ filters: [{ name: 'Baku tools', extensions: ['zip'] }] });
    return typeof picked === 'string' ? picked : null;
  },
  importTools: (path) => invoke<string[]>('tools_import', { path }),
};

/** Payload of the `baku://search` events (`src-tauri/src/search.rs`). */
interface SearchEvent {
  searchId: number;
  files?: FileMatches[];
  done?: boolean;
  stats?: SearchStats;
  error?: unknown;
}

/**
 * Find in files: listens to `baku://search` before starting, so that no batch is lost; events
 * received before the id is known are kept and replayed. One listener per search, removed at
 * its end.
 */
async function startSearch(
  root: string,
  options: SearchOptions,
  onUpdate: (update: SearchUpdate) => void,
): Promise<() => void> {
  let id: number | null = null;
  let finished = false;
  const early: SearchEvent[] = [];
  const handle = (event: SearchEvent) => {
    if (finished || event.searchId !== id) return;
    if (event.files?.length) onUpdate({ files: event.files });
    if (event.done) {
      finished = true;
      unlisten();
      onUpdate({ done: true, stats: event.stats, error: event.error });
    }
  };
  const unlisten = await listen<SearchEvent>('baku://search', ({ payload }) => {
    if (id === null) early.push(payload);
    else handle(payload);
  });
  try {
    id = await invoke<number>('search_start', { root, options });
  } catch (error) {
    unlisten();
    throw error;
  }
  for (const event of early.splice(0)) handle(event);
  return () => {
    if (!finished) void invoke('search_cancel', { searchId: id });
  };
}

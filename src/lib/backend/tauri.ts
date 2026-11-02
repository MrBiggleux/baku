import { Channel, invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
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
  openUrl: (url) => openUrl(url),
  dotnetStatus: (tabId) => invoke<DotnetStatus>('dotnet_status', { tabId }),
  evaluateProjects: (tabId, solutionPath, projectPaths, configuration) =>
    invoke<DotnetEvaluation>('dotnet_evaluate_projects', {
      tabId,
      solutionPath,
      projectPaths,
      configuration: configuration ?? null,
    }),
  dotnetStop: (tabId) => invoke<void>('dotnet_stop', { tabId }),
};

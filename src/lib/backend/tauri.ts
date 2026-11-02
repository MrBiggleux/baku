import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import type { AppInfo, FileEntry, TextFile, Workspace } from '../types';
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
  readFile: (root, path) => invoke<TextFile>('files_read', { root, path }),
  writeFile: (root, path, text) => invoke<void>('files_write', { root, path, text }),
};

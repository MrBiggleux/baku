import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AppInfo,
  FileEntry,
  FileMatches,
  SearchOptions,
  SearchStats,
  SearchUpdate,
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
  startSearch,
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

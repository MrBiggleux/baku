// Live sync with the file system (issues #14, #16): every main tab with a loaded workspace is
// watched by the engine (one watcher per tab, ADR 0009), and each batch of changes on disk is
// dispatched to what shows it: the explorer reads again the changed listings, the search
// flags its results as possibly outdated, and the open documents are checked by the editor
// facade (src/editor/, loaded with the first editor) through `onFilesChanged`.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { FsEvent } from '../lib/types';
import { useExplorer } from './explorer';
import { useSearch } from './search';
import { errorText, notify } from './toasts';
import { useWorkspace, type WorkspaceTab } from './workspace';

/** Listener of the changed files of a tab (`files` null: every file may have changed). */
export type FilesChangedListener = (tabId: string, root: string, files: string[] | null) => void;

const fileListeners = new Set<FilesChangedListener>();

/**
 * Follows the files changed on disk (the editor facade: reload or "changed on disk" notice).
 * Returns the function that stops listening.
 */
export function onFilesChanged(listener: FilesChangedListener): () => void {
  fileListeners.add(listener);
  return () => void fileListeners.delete(listener);
}

/** Watched root of each tab, as asked to the engine. */
const watched = new Map<string, string>();

/** Starts and stops the watchers so that they follow the tabs and their workspaces. */
function follow(tabs: readonly WorkspaceTab[]) {
  const roots = new Map<string, string>();
  for (const tab of tabs) if (tab.workspace) roots.set(tab.id, tab.workspace.root);
  for (const tabId of [...watched.keys()])
    if (!roots.has(tabId)) {
      // Tab closed, or back on the start page.
      watched.delete(tabId);
      void backend.unwatchWorkspace(tabId).catch(() => {});
    }
  for (const [tabId, root] of roots) {
    if (watched.get(tabId) === root) continue;
    // A new root replaces the previous watch of the tab in the engine.
    watched.set(tabId, root);
    backend.watchWorkspace(tabId, root).catch((error: unknown) => {
      if (watched.get(tabId) !== root) return;
      // Not retried (the tab stays marked as watched, so that each change of the tabs does not
      // warn again). Not fatal: the workspace stays usable, refreshed by hand (explorer, search).
      notify.warning(t('explorer.watchFailed'), errorText(error));
    });
  }
}

/** Dispatches a batch of changes to the views of its tab. */
export function dispatchFsEvent(event: FsEvent) {
  const root = watched.get(event.tabId);
  // Tab closed meanwhile, or a batch of its previous workspace.
  if (!root) return;
  const tab = useWorkspace.getState().tabs.find((t) => t.id === event.tabId);
  if (tab?.workspace?.root !== root) return;
  useExplorer.getState().reloadChanged(event.tabId, root, event.dirs);
  useSearch.getState().markOutdated(event.tabId);
  for (const listener of fileListeners) listener(event.tabId, root, event.files);
}

let started = false;

/** Starts following the tabs (once, at start-up: main.tsx). */
export function startFsWatch() {
  if (started) return;
  started = true;
  backend.onFsEvent(dispatchFsEvent);
  follow(useWorkspace.getState().tabs);
  // React tip: a store subscription outside React, as the terminal does: the watchers follow
  // the tabs even when no component shows them.
  useWorkspace.subscribe((state, previous) => {
    if (state.tabs !== previous.tabs) follow(state.tabs);
  });
}

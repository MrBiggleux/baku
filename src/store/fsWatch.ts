// Live sync with the file system (issues #14, #16): every main tab with a loaded workspace is
// watched by the engine (one watcher per tab, ADR 0009), and each batch of changes on disk is
// dispatched to what shows it: the explorer reads again the changed listings, the search
// flags its results as possibly outdated, and the open documents are checked by the editor
// facade (src/editor/, loaded with the first editor) through `onFilesChanged`.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { inAttached, workspaceRoots } from '../lib/locations';
import type { FsEvent, Workspace } from '../lib/types';
import { useDotnet } from './dotnet';
import { useExplorer } from './explorer';
import { useSearch } from './search';
import { errorText, notify } from './toasts';
import { useWorkspace, type WorkspaceTab } from './workspace';

/**
 * Listener of the changed files of a tab: locations (`@<id>/…` in an attached folder), `root`
 * the workspace root; `files` null: every file may have changed.
 */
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

/**
 * Watched root of each watch key, as asked to the engine: the tab id for the workspace root,
 * `<tab id>@<folder id>` for an attached folder (issue #38), each with its own engine watcher.
 */
const watched = new Map<string, string>();

/** Key of the watch of a root of a tab. */
export const watchKey = (tabId: string, folderId: string | null) =>
  folderId === null ? tabId : `${tabId}@${folderId}`;

/** Tab and attached folder of a watch key. */
export function parseWatchKey(key: string): { tabId: string; folderId: string | null } {
  const at = key.lastIndexOf('@');
  return at < 0
    ? { tabId: key, folderId: null }
    : { tabId: key.slice(0, at), folderId: key.slice(at + 1) };
}

/** Starts and stops the watchers so that they follow the tabs, their workspaces and folders. */
function follow(tabs: readonly WorkspaceTab[]) {
  const roots = new Map<string, string>();
  for (const tab of tabs)
    if (tab.workspace)
      for (const { id, root } of workspaceRoots(tab.workspace))
        roots.set(watchKey(tab.id, id), root);
  for (const key of [...watched.keys()])
    if (!roots.has(key)) {
      // Tab closed, back on the start page, or folder detached.
      watched.delete(key);
      void backend.unwatchWorkspace(key).catch(() => {});
    }
  for (const [key, root] of roots) {
    if (watched.get(key) === root) continue;
    // A new root replaces the previous watch of the key in the engine.
    watched.set(key, root);
    backend.watchWorkspace(key, root).catch((error: unknown) => {
      if (watched.get(key) !== root) return;
      // Not retried (the key stays marked as watched, so that each change of the tabs does not
      // warn again). Not fatal: the workspace stays usable, refreshed by hand (explorer, search).
      notify.warning(t('explorer.watchFailed'), errorText(error));
    });
  }
}

/** Paths of an attached folder's batch as locations (`src/a.ts` → `@ui/src/a.ts`). */
const locations = (folderId: string | null, paths: string[] | null) =>
  folderId === null || paths === null ? paths : paths.map((p) => inAttached(folderId, p));

/** Dispatches a batch of changes to the views of its tab. */
export function dispatchFsEvent(event: FsEvent) {
  const root = watched.get(event.tabId);
  // Tab closed meanwhile, or a batch of its previous workspace.
  if (!root) return;
  const { tabId, folderId } = parseWatchKey(event.tabId);
  const workspace = useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace;
  if (!workspace) return;
  const current =
    folderId === null ? workspace.root : workspace.attached?.find((f) => f.id === folderId)?.path;
  if (current !== root) return;
  const dirs = locations(folderId, event.dirs);
  // "Everything may have changed" in an attached folder: its listings only, not the others.
  const changedDirs =
    dirs === null && folderId !== null
      ? Object.keys(useExplorer.getState().of(tabId).dirs).filter(
          (d) => d === `@${folderId}` || d.startsWith(`@${folderId}/`),
        )
      : dirs;
  useExplorer.getState().reloadChanged(tabId, workspace.root, changedDirs);
  useSearch.getState().markOutdated(tabId);
  const files = locations(folderId, event.files);
  for (const listener of fileListeners) listener(tabId, workspace.root, files);
  if (folderId === null) followDotnetFiles(tabId, workspace, event.files);
}

/** Files whose change can change an MSBuild evaluation (projects, imports, central versions). */
export const isMsbuildFile = (path: string) =>
  /\.(cs|fs|vb|es)proj$|\.(props|targets)$/i.test(path);

/**
 * Edits outside Baku, or by the properties window (issue #33): the solution file read again
 * (projects and folders), the projects evaluated again (the disk cache keeps what did not change).
 */
function followDotnetFiles(tabId: string, workspace: Workspace, files: string[] | null) {
  if (workspace.kind === 'folder') return;
  const solution = workspace.path.replace(/\\/g, '/').split('/').pop() ?? '';
  if (files === null || files.includes(solution))
    void useWorkspace
      .getState()
      .reload(tabId)
      .catch(() => {});
  if (files === null || files.some(isMsbuildFile)) {
    const current = useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace;
    if (current) useDotnet.getState().evaluate(tabId, current, true);
  }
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

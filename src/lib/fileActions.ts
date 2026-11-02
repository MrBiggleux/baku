// File operations of the explorer (issue #31) with what they need around the engine call:
// confirmations, notifications on failure, listings read again, the tree and the open
// documents following a renamed, moved or deleted entry. The file watcher also reports every
// change (and the changes of other programs); reading the listings here makes the tree answer
// at once, without its 300 ms batching delay.
import { isEngineError, t } from '../i18n';
import { useEditors } from '../store/editors';
import { followMoveInHistory } from '../store/navigationHistory';
import { useExplorer } from '../store/explorer';
import { useFileClipboard } from '../store/fileClipboard';
import { focusSearch, useSearch } from '../store/search';
import { terminalIn } from '../store/terminal';
import { attempt, notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { backend } from './backend';
import { askConfirm } from './confirm';
import { absolutePath } from './editorActions';
import { freeName, isInside, joinName, nameOf, parentOf } from './fileOps';
import { displayPath, onDisk, onDiskAll, relativePath, relocate, sameRoot } from './locations';
import type { PlannedFile } from './fileTemplates';
import { isMac } from './shortcuts';

/**
 * Root of the workspace of a main tab ('' when it has none). Paths below are locations
 * (`@<id>/…` in an attached folder, lib/locations.ts), translated by `onDisk` for the engine.
 */
const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '';

/** Reads again the listings of the given folders (those loaded in the tree). */
const reload = (tabId: string, dirs: string[]) =>
  useExplorer.getState().reloadChanged(tabId, rootOf(tabId), [...new Set(dirs)]);

/** Names already in a folder, as listed in the tree (empty when not loaded). */
export function siblingsOf(tabId: string, dir: string): string[] {
  const listing = useExplorer.getState().of(tabId).dirs[dir];
  return Array.isArray(listing) ? listing.map((e) => e.name) : [];
}

/** Label of "Reveal in …": the file manager of the system. */
export function revealLabel(): string {
  if (isMac) return t('explorer.menu.revealMac');
  const platform = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return t(/Windows/i.test(platform) ? 'explorer.menu.revealWindows' : 'explorer.menu.revealLinux');
}

/**
 * Creates the files of a template in `dir`, then shows the first one in the tree and opens it
 * in the editor (pinned). Returns false on failure (shown).
 */
export async function createFiles(
  tabId: string,
  dir: string,
  files: readonly PlannedFile[],
): Promise<boolean> {
  const root = rootOf(tabId);
  const paths = files.map((f) => joinName(dir, f.path));
  const done = await attempt(t('explorer.failed.create', { name: nameOf(paths[0]) }), async () => {
    for (const [i, file] of files.entries())
      await backend.createFile(...onDisk(root, paths[i]), file.text);
    return true;
  });
  if (!done) return false;
  const first = paths[0];
  const folders = [dir, ...paths.map(parentOf)];
  useExplorer.getState().revealPath(tabId, folders, `f:${first}`);
  reload(tabId, folders);
  useEditors.getState().open(tabId, first, { pin: true, focus: true });
  return true;
}

/** New folder in `dir`, with a free name, renamed in place at once (as in VS Code and Rider). */
export async function newFolder(tabId: string, dir: string) {
  const name = freeName(t('explorer.newFolderName'), new Set(siblingsOf(tabId, dir)), true);
  const path = joinName(dir, name);
  const done = await attempt(t('explorer.failed.create', { name }), async () => {
    await backend.createFolder(...onDisk(rootOf(tabId), path));
    return true;
  });
  if (!done) return;
  const explorer = useExplorer.getState();
  explorer.revealPath(tabId, [dir], `d:${path}`);
  explorer.setRenaming(tabId, `d:${path}`);
  reload(tabId, [dir]);
}

/**
 * Renames an entry in its folder. The tree (expanded folders, selection) and the unmodified
 * open documents follow it. Renaming a `.cs` file does not rename its type yet: that is the
 * symbol rename of the C# language server (LSP), which will offer it.
 */
export async function renameEntry(tabId: string, path: string, name: string): Promise<boolean> {
  const to = joinName(parentOf(path), name);
  if (to === path) return true;
  const done = await attempt(t('explorer.failed.rename', { name: nameOf(path) }), async () => {
    const [root, [from, target]] = onDiskAll(rootOf(tabId), [path, to]);
    await backend.renameFile(root, from, target);
    return true;
  });
  if (!done) return false;
  useExplorer.getState().movePath(tabId, path, to);
  useEditors.getState().followMove(tabId, path, to);
  followMoveInHistory(tabId, path, to);
  reload(tabId, [parentOf(path)]);
  return true;
}

/** Closes the unmodified documents at or under a deleted path. */
function closeDeleted(tabId: string, path: string) {
  const { of, close } = useEditors.getState();
  const gone = of(tabId)
    .docs.filter((d) => !d.dirty && isInside(d.path, path))
    .map((d) => d.path);
  if (gone.length) close(tabId, gone);
}

/**
 * Moves an entry to the system trash, after a confirmation. When the system has no trash for
 * it, offers a permanent delete, with a second, more serious confirmation.
 */
export async function deleteEntry(tabId: string, path: string, isDir: boolean) {
  const name = nameOf(path);
  const ok = await askConfirm({
    title: t('explorer.confirmDelete.title'),
    message: t(isDir ? 'explorer.confirmDelete.folder' : 'explorer.confirmDelete.file', { name }),
    confirmLabel: t('explorer.confirmDelete.confirm'),
    danger: true,
  });
  if (!ok) return;
  const [root, relative] = onDisk(rootOf(tabId), path);
  const failed = t('explorer.failed.delete', { name });
  try {
    await backend.trashFiles(root, [relative]);
  } catch (error) {
    if (!isEngineError(error) || error.code !== 'trash-failed') {
      notify.error(failed, error);
      return;
    }
    const permanent = await askConfirm({
      title: t('explorer.confirmPermanent.title'),
      message: t('explorer.confirmPermanent.message', { name }),
      confirmLabel: t('explorer.confirmPermanent.confirm'),
      danger: true,
    });
    if (!permanent) return;
    const done = await attempt(failed, async () => {
      await backend.deleteFiles(root, [relative]);
      return true;
    });
    if (!done) return;
  }
  closeDeleted(tabId, path);
  reload(tabId, [parentOf(path)]);
}

/** Cut or copy an entry to the clipboard of the explorer. */
export function putInClipboard(tabId: string, path: string, cut: boolean) {
  useFileClipboard.getState().set({ root: rootOf(tabId), paths: [path], cut });
}

/** Something to paste in this tab (same workspace). */
export const canPaste = (tabId: string) =>
  useFileClipboard.getState().entry?.root === rootOf(tabId) && !!rootOf(tabId);

/** Moves or copies entries into `dir`; the tree and documents follow moved ones. */
async function transfer(tabId: string, paths: string[], dir: string, copy: boolean, title: string) {
  // One root for the sources and the folder: a move between roots is refused by `onDiskAll`.
  const targets = await attempt(title, async () => {
    const [root, [into, ...sources]] = onDiskAll(rootOf(tabId), [dir, ...paths]);
    const moved = await backend.transferFiles(root, sources, into, copy);
    return moved.map((target) => relocate(dir, target));
  });
  if (!targets) return null;
  if (!copy)
    paths.forEach((from, i) => {
      if (targets[i] === from) return;
      useExplorer.getState().movePath(tabId, from, targets[i]);
      useEditors.getState().followMove(tabId, from, targets[i]);
      followMoveInHistory(tabId, from, targets[i]);
    });
  const last = targets.at(-1);
  useExplorer.getState().revealPath(tabId, [dir]);
  reload(tabId, [dir, ...paths.map(parentOf)]);
  return last ?? null;
}

/** Pastes the clipboard of the explorer into `dir` (a cut is then forgotten). */
export async function paste(tabId: string, dir: string) {
  const entry = useFileClipboard.getState().entry;
  if (!entry || !canPaste(tabId)) return;
  const done = await transfer(tabId, entry.paths, dir, !entry.cut, t('explorer.failed.paste'));
  if (done && entry.cut) useFileClipboard.getState().set(null);
}

/** Drop of a dragged entry on a folder; moving a whole folder is confirmed first. */
export async function moveEntry(tabId: string, path: string, dir: string, isDir: boolean) {
  if (parentOf(path) === dir || isInside(dir, path) || !sameRoot(path, dir)) return;
  if (isDir) {
    const ok = await askConfirm({
      title: t('explorer.confirmMove.title'),
      message: t('explorer.confirmMove.message', {
        name: nameOf(path),
        folder: displayPath(dir) || t('explorer.newFile.root'),
      }),
      confirmLabel: t('explorer.confirmMove.confirm'),
    });
    if (!ok) return;
  }
  await transfer(tabId, [path], dir, false, t('explorer.failed.move', { name: nameOf(path) }));
}

/** Shows an entry ('' = the root) in the file manager of the system. */
export function revealEntry(tabId: string, path: string) {
  void attempt(
    t('explorer.failed.reveal', { name: nameOf(displayPath(path)) || rootOf(tabId) }),
    () => backend.revealFile(...onDisk(rootOf(tabId), path)),
  );
}

/** Writes a text to the system clipboard, then confirms it briefly. */
export function copyText(text: string, done: string) {
  void navigator.clipboard?.writeText(text).then(
    () => notify.flash(done),
    () => {},
  );
}

/** Copies the absolute or relative path of an entry ('' = the root). */
export function copyPath(tabId: string, path: string, relative: boolean) {
  const root = rootOf(tabId);
  // Relative to its own root: an attached folder's file is copied without the `@<id>/` prefix.
  copyText(relative ? relativePath(path) : absolutePath(root, path), t('explorer.pathCopied'));
}

/** A new terminal in a folder of the workspace. */
export function openTerminal(tabId: string, dir: string) {
  const root = rootOf(tabId);
  void terminalIn(tabId, absolutePath(root, dir));
}

/** Glob of everything under a folder, its special characters escaped (`[` → `[[]`). */
export const folderGlob = (dir: string) => `${dir.replace(/[[\]{}*?]/g, '[$&]')}/**`;

/** Find in files, limited to a folder (its glob in the "files to include" field). */
export function findInFolder(tabId: string, dir: string) {
  const search = useSearch.getState();
  search.setShowFilters(tabId, true);
  search.setFilters(tabId, { include: dir ? folderGlob(dir) : '' });
  focusSearch();
}

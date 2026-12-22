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
import { askConfirm, askConfirmOption } from './confirm';
import { typeToRename } from './csharpTypes';
import { typeRenamer } from './typeRenamePort';
import { useSettings } from '../store/settings';
import { nestedUnder, renamedChildren } from './nesting';
import { nestFolderOf } from '../store/nesting';
import { projectWithFile } from './fileProperties';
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

/**
 * Files nested under a file in the explorer (issue #61), at any depth, as the tree shows them
 * (listing of its folder, current rules): an empty list when nesting is off.
 */
export function nestedFiles(tabId: string, path: string): string[] {
  const listing = useExplorer.getState().of(tabId).dirs[parentOf(path)];
  const nest = nestFolderOf(tabId);
  if (!nest || !Array.isArray(listing)) return [];
  return nestedUnder(nest(parentOf(path), listing), path);
}

/** Names of nested files for a confirmation (the first five). */
const fileList = (paths: readonly string[]) =>
  paths.slice(0, 5).map(nameOf).join(', ') + (paths.length > 5 ? ', …' : '');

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
 * open documents follow it. A `.cs` file that declares only the type named after it offers to
 * rename the type too (issue #72, editor/typeRename.ts), before the file.
 */
export async function renameEntry(tabId: string, path: string, name: string): Promise<boolean> {
  const to = joinName(parentOf(path), name);
  if (to === path) return true;
  await offerTypeRename(tabId, path, name);
  // Nested files named after their parent (`Strings.fr.resx` of `Strings.resx`, issue #61):
  // renamed with it when the user agrees.
  const dir = parentOf(path);
  const children = renamedChildren(nameOf(path), name, nestedFiles(tabId, path).map(nameOf));
  const moves: [string, string][] = [[path, to]];
  if (children.length) {
    const ok = await askConfirm({
      title: t('explorer.nesting.renameTitle'),
      message: t('explorer.nesting.renameMessage', {
        name: nameOf(path),
        count: children.length,
        files: fileList(children.map(([from]) => from)),
      }),
      confirmLabel: t('explorer.nesting.renameConfirm'),
      cancelLabel: t('explorer.nesting.renameOnly'),
    });
    if (ok)
      for (const [from, target] of children)
        moves.push([joinName(dir, from), joinName(dir, target)]);
  }
  const done = await attempt(t('explorer.failed.rename', { name: nameOf(path) }), async () => {
    for (const [source, target] of moves) {
      const [root, [from, into]] = onDiskAll(rootOf(tabId), [source, target]);
      await backend.renameFile(root, from, into);
    }
    return true;
  });
  if (!done) return false;
  for (const [from, target] of moves) {
    useExplorer.getState().movePath(tabId, from, target);
    useEditors.getState().followMove(tabId, from, target);
    followMoveInHistory(tabId, from, target);
  }
  reload(tabId, [dir]);
  return true;
}

/**
 * A `.cs` file renamed while it declares only the type named after it (`Order.cs`, `Order`):
 * asks whether to rename the type too, and does it with the C# language server (the editor
 * is loaded only then).
 */
async function offerTypeRename(tabId: string, path: string, name: string) {
  if (!/\.cs$/i.test(path) || !/\.cs$/i.test(name)) return;
  const text = await backend
    .readFile(...onDisk(rootOf(tabId), path))
    .then((file) => file.text)
    .catch(() => '');
  const rename = typeToRename(nameOf(path), name, text);
  if (!rename) return;
  const ok = await askConfirm({
    title: t('languages.rename.typeTitle'),
    message: t('languages.rename.typeMessage', {
      file: nameOf(path),
      from: rename.from,
      to: rename.to,
    }),
    confirmLabel: t('languages.rename.typeConfirm'),
    cancelLabel: t('languages.rename.keep'),
  });
  if (!ok) return;
  const renamer = await typeRenamer(useSettings.getState().language);
  await renamer?.(tabId, rootOf(tabId), path, rename.from, rename.to);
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
  // A file with nested files (issue #61): a box offers to delete them too.
  const nested = isDir ? [] : nestedFiles(tabId, path);
  const confirmation = {
    title: t('explorer.confirmDelete.title'),
    message: t(isDir ? 'explorer.confirmDelete.folder' : 'explorer.confirmDelete.file', { name }),
    confirmLabel: t('explorer.confirmDelete.confirm'),
    danger: true,
  };
  const answer = nested.length
    ? await askConfirmOption({
        ...confirmation,
        option: t('explorer.nesting.deleteOption', {
          count: nested.length,
          files: fileList(nested),
        }),
      })
    : { ok: await askConfirm(confirmation), option: false };
  if (!answer.ok) return;
  const victims = answer.option ? [path, ...nested] : [path];
  const [root, relatives] = onDiskAll(rootOf(tabId), victims);
  const failed = t('explorer.failed.delete', { name });
  try {
    await backend.trashFiles(root, relatives);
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
      await backend.deleteFiles(root, relatives);
      return true;
    });
    if (!done) return;
  }
  for (const victim of victims) closeDeleted(tabId, victim);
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

/**
 * "Add existing": files or a folder chosen with the system dialog, copied into `dir` (those
 * already in it stay as they are). A classic .NET project then lists them.
 */
export async function addExisting(tabId: string, dir: string, kind: 'files' | 'folder') {
  const added = await attempt(t('explorer.failed.addExisting'), async () => {
    const mainRoot = rootOf(tabId);
    const picked =
      kind === 'folder'
        ? await backend.pickWorkspace('folder')
        : await backend.pickFiles(absolutePath(mainRoot, dir), 'any');
    const sources = typeof picked === 'string' ? [picked] : (picked ?? []);
    if (!sources.length) return [];
    const [root, into] = onDisk(mainRoot, dir);
    return backend.importFiles(root, sources, into);
  });
  if (!added?.length) return;
  const last = added[added.length - 1];
  useExplorer
    .getState()
    .revealPath(tabId, [dir], `${last.isDir ? 'd' : 'f'}:${relocate(dir, last.path)}`);
  reload(tabId, [dir]);
  await includeInProject(
    tabId,
    added.flatMap((entry) => entry.files.map((file) => relocate(dir, file))),
  );
  notify.success(
    added.length === 1
      ? t('explorer.addedOne', { name: nameOf(last.path) })
      : t('explorer.addedMany', { count: added.length }),
  );
}

/** Lists new files in their project, for a classic one (the host leaves the others as they are). */
async function includeInProject(tabId: string, files: string[]) {
  const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
  // All in the folder of one project: the first file tells which.
  const project = workspace && files.length && projectWithFile(workspace.solution.nodes, files[0]);
  if (!project) return;
  await attempt(t('explorer.failed.includeInProject', { name: nameOf(project) }), () =>
    backend.includeFiles(tabId, workspace.path, project, files),
  );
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
  // A file with nested files (issue #61): moved with them when the user agrees.
  const nested = isDir ? [] : nestedFiles(tabId, path);
  let paths = [path];
  if (nested.length) {
    const ok = await askConfirm({
      title: t('explorer.nesting.moveTitle'),
      message: t('explorer.nesting.moveMessage', {
        name: nameOf(path),
        count: nested.length,
        files: fileList(nested),
      }),
      confirmLabel: t('explorer.nesting.moveConfirm'),
      cancelLabel: t('explorer.nesting.moveOnly'),
    });
    if (ok) paths = [path, ...nested];
  }
  await transfer(tabId, paths, dir, false, t('explorer.failed.move', { name: nameOf(path) }));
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

/**
 * Opens a folder or a solution of the workspace as a workspace of its own ('' = the root): a
 * solution's folder without its solution (front-end only work, no MSBuild evaluation), or a
 * `.sln` / `.slnx` / project found in a folder. In a new main tab when they are on.
 */
export function openAsWorkspace(tabId: string, path: string) {
  void useWorkspace.getState().open(absolutePath(rootOf(tabId), path));
}

/** Absolute path of an entry of the workspace of a tab ('' = the root). */
export const absolutePathOf = (tabId: string, path: string) => absolutePath(rootOf(tabId), path);

/** A file a workspace can be opened from (`workspace::open`). */
export const isWorkspaceFile = (path: string) => /\.(sln|slnx|csproj|fsproj|vbproj)$/i.test(path);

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

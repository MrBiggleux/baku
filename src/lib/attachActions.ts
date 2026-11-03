// Attached folders of a workspace (issue #38, like Rider's "Attach Existing Folder"): attach a
// folder picked with the system dialog, detach one, rename its label. The list is saved by the
// engine per workspace (store/workspace.ts `setAttached`); the explorer, the file watcher, find
// in files and the tasks follow the workspace object.
import { t } from '../i18n';
import { useEditors } from '../store/editors';
import { useExplorer } from '../store/explorer';
import { attempt, notify } from '../store/toasts';
import { attachedFolder, useWorkspace } from '../store/workspace';
import { backend } from './backend';
import { askConfirm } from './confirm';
import { isInside } from './fileOps';
import { attachedRoot } from './locations';

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Same folder, whatever the separators, final separator and (on Windows) case. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const windows = /^[a-z]:/i.test(a) || a.includes('\\');
  return windows ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

/** Asks for a folder and attaches it to the workspace of a tab, then shows it in the explorer. */
export async function attachFolder(tabId: string) {
  const workspace = workspaceOf(tabId);
  if (!workspace) return;
  const path = await backend.pickWorkspace('folder');
  if (!path) return;
  const attached = workspace.attached ?? [];
  if (samePath(path, workspace.root) || attached.some((f) => samePath(f.path, path))) {
    notify.info(t('explorer.attached.already', { path }));
    return;
  }
  const folder = attachedFolder(path, attached);
  const done = await attempt(t('explorer.attached.failed'), async () => {
    await useWorkspace.getState().setAttached(tabId, [...attached, folder]);
    return true;
  });
  if (!done) return;
  const key = `d:${attachedRoot(folder.id)}`;
  // A root of both views, next to the solution (issue #66).
  const explorer = useExplorer.getState();
  explorer.toggle(tabId, key, true);
  explorer.select(tabId, key);
}

/**
 * Detaches a folder (after a confirmation): nothing is deleted on disk. Its unmodified open
 * documents close; modified ones stay open, so that no edit is lost.
 */
export async function detachFolder(tabId: string, id: string) {
  const workspace = workspaceOf(tabId);
  const folder = workspace?.attached?.find((f) => f.id === id);
  if (!workspace || !folder) return;
  const ok = await askConfirm({
    title: t('explorer.attached.detachTitle'),
    message: t('explorer.attached.detachMessage', { name: folder.name, path: folder.path }),
    confirmLabel: t('explorer.attached.detach'),
  });
  if (!ok) return;
  const done = await attempt(t('explorer.attached.failed'), async () => {
    await useWorkspace.getState().setAttached(
      tabId,
      workspace.attached.filter((f) => f.id !== id),
    );
    return true;
  });
  if (!done) return;
  const root = attachedRoot(id);
  const { of, close } = useEditors.getState();
  const gone = of(tabId)
    .docs.filter((d) => !d.dirty && isInside(d.path, root))
    .map((d) => d.path);
  if (gone.length) close(tabId, gone);
  // Its listings go: a folder attached again later is read afresh.
  useExplorer.setState((s) => {
    const state = s.of(tabId);
    const dirs = Object.fromEntries(
      Object.entries(state.dirs).filter(([dir]) => !isInside(dir, root)),
    );
    return { tabs: { ...s.tabs, [tabId]: { ...state, dirs } } };
  });
}

/** Renames the label of an attached folder (the folder on disk keeps its name). */
export async function renameAttached(tabId: string, id: string, name: string): Promise<boolean> {
  const workspace = workspaceOf(tabId);
  const label = name.trim();
  if (!workspace || !label) return false;
  const attached = workspace.attached.map((f) => (f.id === id ? { ...f, name: label } : f));
  const done = await attempt(t('explorer.attached.failed'), async () => {
    await useWorkspace.getState().setAttached(tabId, attached);
    return true;
  });
  return !!done;
}

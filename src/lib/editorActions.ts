// Actions on the open editors that need the user: closing modified documents asks for a
// confirmation first. Opening is a plain store call (`useEditors.getState().open`).
import { t } from '../i18n';
import { useEditors } from '../store/editors';
import { askConfirm } from './confirm';
import { decompiledPath, isDecompiled } from './decompiled';
import { locate } from './locations';
import { isNote } from './notes/documents';

/** Last segment of a relative path. */
export const fileName = (path: string) => path.split('/').pop() ?? path;

/**
 * Absolute path of a location of the workspace whose root is `root` (an attached folder's for
 * `@<id>/…`, lib/locations.ts), with the separator of that root (`\` on Windows).
 */
export function absolutePath(root: string, path: string): string {
  // A document of an assembly (issue #78): its own absolute path.
  if (isDecompiled(path)) return decompiledPath(path);
  // A note (lib/notes/documents.ts): its own path, the same in every main tab.
  if (isNote(path)) return path;
  const located = locate(root, path);
  const base = located.root;
  if (!located.path) return base;
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  return `${base.replace(/[\\/]+$/, '')}${separator}${located.path.split('/').join(separator)}`;
}

/**
 * Closes documents of a main tab; when some have unsaved changes, asks first (their changes
 * are lost). Returns false when the user cancels.
 */
export async function closeDocuments(tabId: string, paths: readonly string[]): Promise<boolean> {
  const { of, close } = useEditors.getState();
  const dirty = of(tabId).docs.filter((d) => d.dirty && paths.includes(d.path));
  if (dirty.length) {
    const ok = await askConfirm({
      title: t('editor.confirmClose.title'),
      message:
        dirty.length === 1
          ? t('editor.confirmClose.single', { name: fileName(dirty[0].path) })
          : t('editor.confirmClose.many', { count: dirty.length }),
      confirmLabel: t('editor.confirmClose.confirm'),
      danger: true,
    });
    if (!ok) return false;
  }
  close(tabId, paths);
  return true;
}

/**
 * Closes tabs of one editor group (issue #71); asks first for the modified documents that no
 * other group shows (closing them loses their changes). Returns false when the user cancels.
 */
export async function closeGroupDocuments(
  tabId: string,
  groupId: string,
  paths: readonly string[],
): Promise<boolean> {
  const state = useEditors.getState().of(tabId);
  const elsewhere = new Set(state.groups.filter((g) => g.id !== groupId).flatMap((g) => g.paths));
  const leaving = paths.filter((p) => !elsewhere.has(p));
  const dirty = state.docs.filter((d) => d.dirty && leaving.includes(d.path));
  if (dirty.length) {
    const ok = await askConfirm({
      title: t('editor.confirmClose.title'),
      message:
        dirty.length === 1
          ? t('editor.confirmClose.single', { name: fileName(dirty[0].path) })
          : t('editor.confirmClose.many', { count: dirty.length }),
      confirmLabel: t('editor.confirmClose.confirm'),
      danger: true,
    });
    if (!ok) return false;
  }
  useEditors.getState().closeInGroup(tabId, groupId, paths);
  return true;
}

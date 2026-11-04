// "Changed on disk" notice of the editor area (issues #14, #16): the file of a document with
// unsaved changes was changed by another program. Non-blocking: the user keeps typing and
// chooses when they want (reload the disk's version, or keep their edits and overwrite it on
// save). Unmodified documents never show it: they are reloaded silently (src/editor/).
import { useT } from '../../i18n';
import { keepMine, reloadFromDisk } from '../../editor';
import { fileName } from '../../lib/editorActions';
import { useEditors } from '../../store/editors';
import { notify } from '../../store/toasts';

export function DiskChangeNotice({
  tabId,
  root,
  path,
}: {
  tabId: string;
  root: string;
  path: string;
}) {
  const t = useT();
  // React tip: a narrow selector returning a boolean: typing never re-renders the notice.
  const changed = useEditors(
    (s) => s.tabs[tabId]?.docs.find((d) => d.path === path)?.diskChanged === true,
  );
  if (!changed) return null;
  const reload = () =>
    reloadFromDisk(tabId, root, path).catch((error: unknown) =>
      notify.error(t('editor.disk.reloadFailed', { name: fileName(path) }), error),
    );
  return (
    <div className="editor-banner editor-disk-notice" role="status">
      <span className="grow">{t('editor.disk.changed', { name: fileName(path) })}</span>
      <button type="button" className="btn small" onClick={() => void reload()}>
        {t('editor.disk.reload')}
      </button>
      <button type="button" className="btn small ghost" onClick={() => keepMine(tabId, path)}>
        {t('editor.disk.keepMine')}
      </button>
    </div>
  );
}

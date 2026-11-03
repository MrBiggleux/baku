// A C# type renamed with its file, as Rider does (issue #72), through the C# language server's
// rename (`textDocument/rename`, issue #41):
// - renaming `Order.cs` to `PurchaseOrder.cs` in the explorer, when the file declares only the
//   type `Order`: the type is renamed first (all its uses; the server still knows the file by
//   its old path), the file saved if it is open, then the file renamed (lib/fileActions.ts);
// - renaming the type `Order` alone in `Order.cs` (F2): the file is offered the new name.
import { t } from '../i18n';
import { askConfirm } from '../lib/confirm';
import { fileToRename, topLevelTypes } from '../lib/csharpTypes';
import { workspaceEditFiles } from '../lib/rename';
import { notify } from '../store/toasts';
import { diagramPort, docOf, request, uriOf, type Doc } from './lsp';
import { toPosition } from './lspConvert';
import { monaco } from './monaco';
import { applyFileEdits } from './rename';

/**
 * Renames the type `from` declared at the top of the file `path` (a location of the tab) to
 * `to` with the language server; the file is saved if it is open. `false` when it failed
 * (reported): the file is then renamed alone.
 */
export async function renameTypeOfFile(
  tabId: string,
  root: string,
  path: string,
  from: string,
  to: string,
): Promise<boolean> {
  const failed = () => {
    notify.warning(t('languages.rename.failed'), `${from} → ${to}`);
    return false;
  };
  // The file attached to its server (opened for this if it is not in an editor).
  const server = await diagramPort(tabId, root).serverOf(path);
  const model = monaco.editor.getModel(uriOf(tabId, path));
  const doc = model && docOf(model);
  if (!server || !model || !doc) return failed();
  const type = topLevelTypes(model.getValue()).find((x) => x.name === from);
  if (!type) return failed();
  const at = model.getPositionAt(type.offset);
  const answer = await request(model, 'textDocument/rename', {
    position: toPosition(at.lineNumber, at.column),
    newName: to,
  });
  const { files } = workspaceEditFiles(answer, doc.language);
  if (!files.length) return failed();
  const notApplied = await applyFileEdits(doc, files);
  if (notApplied.length) return failed();
  // An open document follows the file rename only when it is saved.
  const { useEditors } = await import('../store/editors');
  if (
    useEditors
      .getState()
      .of(tabId)
      .docs.some((d) => d.path === path && d.dirty)
  ) {
    const { saveDocument } = await import('./index');
    await saveDocument(tabId, root, path).catch(() => {});
  }
  return true;
}

/**
 * After the type `from` of a document was renamed to `to` (F2): offers to rename its file when
 * it is named after the type and the type is alone in it.
 */
export async function offerFileRename(doc: Doc, from: string, to: string) {
  if (doc.model.isDisposed() || doc.language.split('@')[0] !== 'csharp') return;
  const fileName = doc.path.split('/').pop() ?? doc.path;
  const name = fileToRename(fileName, from, to, doc.model.getValue());
  if (!name) return;
  const ok = await askConfirm({
    title: t('languages.rename.fileTitle'),
    message: t('languages.rename.fileMessage', { to, file: fileName, name }),
    confirmLabel: t('languages.rename.fileConfirm'),
    cancelLabel: t('languages.rename.keep'),
  });
  if (!ok) return;
  // Saved first: an open document follows its renamed file only when it is not modified.
  const { saveDocument } = await import('./index');
  await saveDocument(doc.tabId, doc.root, doc.path).catch(() => {});
  const { renameEntry } = await import('../lib/fileActions');
  await renameEntry(doc.tabId, doc.path, name);
}

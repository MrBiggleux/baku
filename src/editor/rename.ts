// Rename symbol through the language servers (issue #41): `textDocument/prepareRename` at the
// cursor (the range and the current name, or a refusal), the new name asked by the rename
// dialog (store/rename.ts), `textDocument/rename` for its `WorkspaceEdit`, previewed per file,
// then applied: to the open documents of the tab as one undoable edit each, to the other files
// on the disk (the engine's atomic write; the file watcher then reports them).
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import { applyEdits, lineChanges, workspaceEditFiles, type LspTextEdit } from '../lib/rename';
import { useEditors } from '../store/editors';
import { useRename } from '../store/rename';
import { notify } from '../store/toasts';
import { at, capabilitiesOf, docOf, releasePeekModel, request, uriOf, type Doc } from './lsp';
import { toRange, type LspRange } from './lspConvert';
import { monaco } from './monaco';
import { offerFileRename, renameTypeOfFile } from './typeRename';
import { setTypeRenamer } from '../lib/typeRenamePort';

// A C# type renamed with its file (issue #72): the explorer reaches it through this port.
setTypeRenamer(renameTypeOfFile);

/** Id of the rename action (keymaps: `EDITOR_COMMANDS.rename`). */
export const RENAME_ACTION = 'baku.rename';

/** Answer of `prepareRename`: a range, a range and a placeholder, or the default behaviour. */
type Prepared = LspRange | { range: LspRange; placeholder: string } | { defaultBehavior: boolean };

/** The model of a document open in the tab (`null`: not open, or only a peek's model). */
function openModel(doc: Doc, path: string) {
  if (
    !useEditors
      .getState()
      .of(doc.tabId)
      .docs.some((d) => d.path === path)
  )
    return null;
  const model = monaco.editor.getModel(uriOf(doc.tabId, path));
  return model && !model.isDisposed() ? model : null;
}

/** Text of a file of the rename: its open document's (unsaved edits included), else the disk's. */
export async function textOf(doc: Doc, path: string): Promise<{ text: string; open: boolean }> {
  const model = openModel(doc, path);
  if (model) return { text: model.getValue(), open: true };
  return { text: (await backend.readFile(...onDisk(doc.root, path))).text, open: false };
}

const toOperation = (edit: LspTextEdit): monaco.editor.IIdentifiedSingleEditOperation => ({
  range: toRange(edit.range),
  text: edit.newText,
});

/**
 * Applies edits to files of a document's tab (rename, code actions); returns the ones that
 * failed. An open document is edited in its editor (one undo step), any other file on the disk.
 */
export async function applyFileEdits(
  doc: Doc,
  files: readonly { path: string; edits: LspTextEdit[] }[],
): Promise<string[]> {
  const failed: string[] = [];
  for (const file of files) {
    try {
      const model = openModel(doc, file.path);
      if (model) {
        // One undo step per editor: Ctrl+Z in that file takes the rename back.
        model.pushStackElement();
        model.pushEditOperations([], file.edits.map(toOperation), () => null);
        model.pushStackElement();
        continue;
      }
      const { text } = await backend.readFile(...onDisk(doc.root, file.path));
      await backend.writeFile(...onDisk(doc.root, file.path), applyEdits(text, file.edits));
      // A references peek showed the old text.
      releasePeekModel(uriOf(doc.tabId, file.path));
    } catch {
      failed.push(file.path);
    }
  }
  return failed;
}

/** The server has a rename provider that answers `prepareRename`. */
async function prepareSupported(doc: Doc) {
  const provider = (await capabilitiesOf(doc))?.renameProvider;
  return (
    !!provider &&
    typeof provider === 'object' &&
    !!(provider as { prepareProvider?: boolean }).prepareProvider
  );
}

/**
 * Starts renaming the symbol at the cursor of `editor`: asks the server whether it can be
 * renamed and its current name, then opens the rename dialog.
 */
export async function renameAt(editor: monaco.editor.ICodeEditor) {
  const model = editor.getModel();
  const position = editor.getPosition();
  const doc = model && docOf(model);
  if (!model || !position || !doc?.opened) {
    notify.info(t('editor.rename.noServer'));
    return;
  }
  const word = model.getWordAtPosition(position);
  let placeholder = word?.word ?? '';
  if (await prepareSupported(doc)) {
    const prepared = await request<Prepared>(model, 'textDocument/prepareRename', at(position));
    if (!prepared) {
      notify.info(t('editor.rename.cannot'));
      return;
    }
    if ('placeholder' in prepared) placeholder = prepared.placeholder;
    else if ('start' in prepared) placeholder = model.getValueInRange(toRange(prepared));
  }
  if (!placeholder) {
    notify.info(t('editor.rename.cannot'));
    return;
  }
  const version = model.getVersionId();
  let renamedTo = placeholder;
  useRename.getState().start({
    tabId: doc.tabId,
    path: doc.path,
    placeholder,
    async edits(newName) {
      renamedTo = newName;
      // Reasons the dialog explains (`editor.rename.errors`).
      if (model.isDisposed() || model.getVersionId() !== version) throw 'changed';
      const answer = await request(model, 'textDocument/rename', { ...at(position), newName });
      if (!answer) throw 'failed';
      const { files, outside } = workspaceEditFiles(answer, doc.language);
      const previews = await Promise.all(
        files.map(async (file) => {
          const { text, open } = await textOf(doc, file.path);
          return { ...file, open, changes: lineChanges(text, file.edits) };
        }),
      );
      return { files: previews, outside };
    },
    async apply(files) {
      const failed = await applyFileEdits(doc, files);
      // A C# type alone in a file named after it: the file follows (issue #72).
      if (!failed.length) void offerFileRename(doc, placeholder, renamedTo);
      return failed;
    },
    done: () => editor.focus(),
  });
}

// The editor action (F2 by default; `EDITOR_COMMANDS.rename`), also in the context menu.
monaco.editor.addEditorAction({
  id: RENAME_ACTION,
  label: t('editor.rename.action'),
  contextMenuGroupId: '1_modification',
  contextMenuOrder: 1.1,
  run: (editor) => renameAt(editor),
});

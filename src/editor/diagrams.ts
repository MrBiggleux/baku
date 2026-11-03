// Editor menu entries of the diagrams (issue #54): the class diagram of the type at the cursor
// (with its supertypes and subtypes) and the usage diagram of the symbol at the cursor. Only the
// store is imported: the window loads on the first opening.
import { t } from '../i18n';
import { useDiagrams } from '../store/diagrams';
import { notify } from '../store/toasts';
import { docOf } from './lsp';
import { monaco } from './monaco';

function target(editor: monaco.editor.ICodeEditor) {
  const model = editor.getModel();
  const position = editor.getPosition();
  const doc = model && docOf(model);
  if (!doc || !position) {
    notify.info(t('diagrams.noServer'));
    return null;
  }
  return {
    tabId: doc.tabId,
    path: doc.path,
    at: { line: position.lineNumber - 1, character: position.column - 1 },
  };
}

monaco.editor.addEditorAction({
  id: 'baku.diagrams.classes',
  label: t('diagrams.menu.classAt'),
  contextMenuGroupId: 'navigation',
  contextMenuOrder: 9.1,
  run: (editor) => {
    const at = target(editor);
    if (at)
      useDiagrams.getState().open({
        kind: 'classes',
        tabId: at.tabId,
        scope: { kind: 'type', path: at.path, at: at.at },
      });
  },
});

monaco.editor.addEditorAction({
  id: 'baku.diagrams.usages',
  label: t('diagrams.menu.usagesAt'),
  contextMenuGroupId: 'navigation',
  contextMenuOrder: 9.2,
  run: (editor) => {
    const at = target(editor);
    if (at) useDiagrams.getState().open({ kind: 'usages', ...at });
  },
});

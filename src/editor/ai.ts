// The editor's side of the AI chat (issue #58, lib/ai/editorPort.ts): the active selection, the
// open documents and their language-server diagnostics, edits applied as rename and code actions
// apply theirs (an open document in its editor, one undo step; any other file on the disk), the
// multi-file preview of the rename dialog (#41, #50), the language servers (`diagramPort`), and
// Monaco's diff editor for the proposed edits. Loaded on first use by the chat, never at start-up.
import { lineChanges } from '../lib/rename';
import { registerEditorPort, type AiEditorPort, type EditorMarker } from '../lib/ai/editorPort';
import { useEditors } from '../store/editors';
import { useRename } from '../store/rename';
import { applyTheme, codeFontFamily, onDocumentChange } from './index';
import { detectLanguage } from './languages';
import { diagramPort, uriOf, type Doc } from './lsp';
import { monaco } from './monaco';
import { applyFileEdits } from './rename';

/** The open document of a tab, `null` when not open (or only a peek's model). */
function openModel(tabId: string, path: string) {
  if (
    !useEditors
      .getState()
      .of(tabId)
      .docs.some((d) => d.path === path)
  )
    return null;
  const model = monaco.editor.getModel(uriOf(tabId, path));
  return model && !model.isDisposed() ? model : null;
}

/** What `applyFileEdits` reads of a document: its tab and its root. */
const docLike = (tabId: string, root: string) => ({ tabId, root }) as Doc;

const SEVERITY: Record<number, EditorMarker['severity']> = {
  [monaco.MarkerSeverity.Error]: 'error',
  [monaco.MarkerSeverity.Warning]: 'warning',
};

export const aiEditorPort: AiEditorPort = {
  selection(tabId) {
    const active = useEditors.getState().of(tabId).active;
    if (!active) return null;
    const uri = uriOf(tabId, active).toString();
    const editor = monaco.editor.getEditors().find((e) => e.getModel()?.uri.toString() === uri);
    const selection = editor?.getSelection();
    const model = editor?.getModel();
    if (!selection || !model || selection.isEmpty()) return null;
    const text = model.getValueInRange(selection);
    if (!text.trim()) return null;
    // A selection ending at the start of a line does not take that line.
    const end =
      selection.endColumn === 1 && selection.endLineNumber > selection.startLineNumber
        ? selection.endLineNumber - 1
        : selection.endLineNumber;
    return { path: active, text, lines: [selection.startLineNumber, end] };
  },
  documentText(tabId, path) {
    return openModel(tabId, path)?.getValue();
  },
  onDocumentChange: (tabId, path, listener) => onDocumentChange(tabId, path, listener),
  markers(tabId, path) {
    const markers = path
      ? monaco.editor.getModelMarkers({ resource: uriOf(tabId, path) })
      : monaco.editor.getModelMarkers({});
    return markers
      .filter((m) => m.resource.scheme === 'baku' && m.resource.authority === tabId)
      .filter((m) => m.severity >= monaco.MarkerSeverity.Info)
      .map((m) => ({
        path: m.resource.path.slice(1),
        line: m.startLineNumber,
        column: m.startColumn,
        severity: SEVERITY[m.severity] ?? 'message',
        message: m.message,
        code: typeof m.code === 'string' ? m.code : (m.code?.value ?? ''),
      }));
  },
  applyEdits: (tabId, root, files) => applyFileEdits(docLike(tabId, root), files),
  preview(tabId, root, title, files) {
    const previews = files.map((f) => ({
      path: f.path,
      edits: f.edits,
      open: !!openModel(tabId, f.path),
      changes: lineChanges(f.before, f.edits),
    }));
    return new Promise((resolve) => {
      let applied: string[] | null = null;
      useRename.getState().start({
        tabId,
        path: files[0]?.path ?? '',
        placeholder: '',
        preview: { title, files: previews, outside: 0 },
        edits: async () => ({ files: previews, outside: 0 }),
        async apply(kept) {
          const failed = await applyFileEdits(docLike(tabId, root), kept);
          applied = kept.map((f) => f.path).filter((p) => !failed.includes(p));
          return failed;
        },
        done: () => resolve(applied),
      });
    });
  },
  lsp: (tabId, root) => diagramPort(tabId, root),
  createDiff(container, texts, options) {
    const editor = monaco.editor.createDiffEditor(container, {
      readOnly: !options.editable,
      originalEditable: !!options.editable,
      ignoreTrimWhitespace: !!options.ignoreWhitespace,
      automaticLayout: true,
      renderSideBySide: !options.inline,
      // The layout is the user's choice (side by side or inline), never switched behind them.
      useInlineViewWhenSpaceIsLimited: false,
      // Typing in a collapsed region would be confusing: everything is shown when editable.
      hideUnchangedRegions: { enabled: !options.editable, contextLineCount: 3 },
      renderOverviewRuler: false,
      scrollBeyondLastLine: false,
      minimap: { enabled: false },
      fontFamily: codeFontFamily(),
      fontSize: options.fontSize,
      accessibilityVerbose: true,
    });
    let models: monaco.editor.ITextModel[] = [];
    let shown = '';
    const show = (original: string, modified: string, path: string) => {
      // The same texts again: nothing to do (new models would cancel the diff being computed).
      const key = `${path}\0${original}\0${modified}`;
      if (key === shown) return;
      shown = key;
      const language = detectLanguage(path).id;
      const next = [
        monaco.editor.createModel(original, language),
        monaco.editor.createModel(modified, language),
      ];
      editor.setModel({ original: next[0], modified: next[1] });
      for (const model of models) model.dispose();
      models = next;
    };
    show(texts.original, texts.modified, texts.path);
    return {
      update: show,
      reveal(line) {
        editor.getModifiedEditor().revealLineInCenter(line);
      },
      texts: () => ({
        original: models[0]?.getValue() ?? '',
        modified: models[1]?.getValue() ?? '',
      }),
      changes: () => editor.getLineChanges()?.length ?? null,
      onUpdate(listener) {
        editor.onDidUpdateDiff(listener);
      },
      dispose() {
        editor.dispose();
        for (const model of models) model.dispose();
      },
    };
  },
  applyTheme,
};

registerEditorPort(aiEditorPort);

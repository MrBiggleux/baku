// Editor side of the C# scratches (`.csx`, language `csharp-scratch`) and of the SQL console
// (`.sql`): completion, quick info and diagnostics answered by the document's kernel (the
// scratch host, with the project's types), and "Run" (Ctrl+Enter: the selection, else the
// whole document). The kernel and the results: store/scratch.ts, the Scratch panel.
import { t } from '../i18n';
import type { ScratchDiagnostic } from '../lib/types';
import { useLayout } from '../store/layout';
import { isScratch, useScratch } from '../store/scratch';
import { monaco } from './monaco';

const LANGUAGE = 'csharp-scratch';
const OWNER = 'scratch';

/** The tab and path of a document model (`baku://<tab>/<path>`). */
function docOf(model: monaco.editor.ITextModel) {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: decodeURIComponent(model.uri.path.slice(1)) };
}

const KINDS: Record<string, monaco.languages.CompletionItemKind> = {
  method: monaco.languages.CompletionItemKind.Method,
  extension: monaco.languages.CompletionItemKind.Method,
  property: monaco.languages.CompletionItemKind.Property,
  field: monaco.languages.CompletionItemKind.Field,
  constant: monaco.languages.CompletionItemKind.Constant,
  enumMember: monaco.languages.CompletionItemKind.EnumMember,
  event: monaco.languages.CompletionItemKind.Event,
  variable: monaco.languages.CompletionItemKind.Variable,
  namespace: monaco.languages.CompletionItemKind.Module,
  interface: monaco.languages.CompletionItemKind.Interface,
  enum: monaco.languages.CompletionItemKind.Enum,
  struct: monaco.languages.CompletionItemKind.Struct,
  class: monaco.languages.CompletionItemKind.Class,
  keyword: monaco.languages.CompletionItemKind.Keyword,
};

monaco.languages.registerCompletionItemProvider(LANGUAGE, {
  triggerCharacters: ['.'],
  async provideCompletionItems(model, position) {
    const doc = docOf(model);
    if (!doc) return null;
    const items = await useScratch
      .getState()
      .complete(doc.tabId, doc.path, model.getValue(), model.getOffsetAt(position));
    if (!items) return null;
    const word = model.getWordUntilPosition(position);
    const range = {
      startLineNumber: position.lineNumber,
      startColumn: word.startColumn,
      endLineNumber: position.lineNumber,
      endColumn: word.endColumn,
    };
    return {
      suggestions: items.map((item) => ({
        label: item.label,
        kind: KINDS[item.kind] ?? monaco.languages.CompletionItemKind.Text,
        detail:
          item.overloads > 1
            ? `${item.detail ?? ''} (+${item.overloads - 1})`.trim()
            : (item.detail ?? undefined),
        insertText: item.label,
        range,
        // Extension methods (LINQ, Dump) after the type's own members.
        sortText: `${item.kind === 'extension' ? '1' : '0'}${item.label}`,
      })),
    };
  },
});

monaco.languages.registerHoverProvider(LANGUAGE, {
  async provideHover(model, position) {
    const doc = docOf(model);
    if (!doc) return null;
    const info = await useScratch
      .getState()
      .hover(doc.tabId, doc.path, model.getValue(), model.getOffsetAt(position));
    if (!info) return null;
    return {
      contents: [
        { value: `\`\`\`csharp\n${info.text}\n\`\`\`` },
        ...(info.documentation ? [{ value: info.documentation }] : []),
      ],
    };
  },
});

function markers(model: monaco.editor.ITextModel, diagnostics: readonly ScratchDiagnostic[]) {
  monaco.editor.setModelMarkers(
    model,
    OWNER,
    diagnostics
      .filter((d) => d.line > 0)
      .map((d) => ({
        severity:
          d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: d.message,
        code: d.id,
        source: 'C#',
        startLineNumber: d.line,
        startColumn: d.column,
        endLineNumber: d.endLine,
        endColumn: Math.max(d.endColumn, d.column + 1),
      })),
  );
}

// Live diagnostics while typing (once the kernel runs), after a pause.
const timers = new WeakMap<monaco.editor.ITextModel, number>();
monaco.editor.onDidCreateModel((model) => {
  if (model.getLanguageId() !== LANGUAGE) return;
  model.onDidChangeContent(() => {
    window.clearTimeout(timers.get(model));
    timers.set(
      model,
      window.setTimeout(async () => {
        const doc = docOf(model);
        if (!doc || model.isDisposed()) return;
        const found = await useScratch.getState().diagnose(doc.tabId, doc.path, model.getValue());
        if (found && !model.isDisposed()) markers(model, found);
      }, 700),
    );
  });
});

// The diagnostics of a run (compile errors) on their lines.
useScratch.subscribe((state, previous) => {
  if (state.docs === previous.docs) return;
  for (const [key, doc] of Object.entries(state.docs)) {
    if (previous.docs[key]?.diagnostics === doc.diagnostics) continue;
    const [tabId, ...rest] = key.split('|');
    const uri = monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${rest.join('|')}` });
    const model = monaco.editor.getModel(uri);
    if (model) markers(model, doc.diagnostics);
  }
});

/** Runs the selection, or the whole document, of a scratch or a query. */
export function runScratch(editor: monaco.editor.ICodeEditor) {
  const model = editor.getModel();
  const doc = model && docOf(model);
  if (!model || !doc || !isScratch(doc.path)) return;
  const selection = editor.getSelection();
  const code =
    selection && !selection.isEmpty() ? model.getValueInRange(selection) : model.getValue();
  useLayout.getState().show('scratch');
  void useScratch.getState().run(doc.tabId, doc.path, code);
}

monaco.editor.addEditorAction({
  id: 'baku.scratch.run',
  label: t('scratch.run'),
  keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
  precondition: "editorLangId == 'csharp-scratch' || editorLangId == 'sql'",
  contextMenuGroupId: 'navigation',
  contextMenuOrder: 0.5,
  run: (editor) => runScratch(editor),
});

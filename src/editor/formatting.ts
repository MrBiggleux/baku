// Formatting through the language servers (issue #50): "Format Document" and "Format Selection"
// of Monaco (context menu, `formatDocument` / `formatSelection` shortcuts) backed by
// `textDocument/formatting` and `textDocument/rangeFormatting`, and the document formatted
// before it is saved when the setting asks for it (off by default; never longer than
// `FORMAT_ON_SAVE_MS`: a slow server does not hold the save back).
import type { LspTextEdit } from '../lib/rename';
import { useSettings } from '../store/settings';
import { docOf, onLanguage, request } from './lsp';
import { toPosition, toRange } from './lspConvert';
import { monaco } from './monaco';

/** Longest wait for the server before saving without formatting. */
export const FORMAT_ON_SAVE_MS = 1500;

const optionsOf = (options: monaco.languages.FormattingOptions) => ({
  tabSize: options.tabSize,
  insertSpaces: options.insertSpaces,
  trimTrailingWhitespace: true,
});

const toEdits = (edits: LspTextEdit[] | null): monaco.languages.TextEdit[] | null =>
  edits && edits.map((e) => ({ range: toRange(e.range), text: e.newText }));

onLanguage((language) => {
  monaco.languages.registerDocumentFormattingEditProvider(language, {
    async provideDocumentFormattingEdits(model, options, token) {
      return toEdits(
        await request<LspTextEdit[]>(
          model,
          'textDocument/formatting',
          { options: optionsOf(options) },
          token,
        ),
      );
    },
  });
  monaco.languages.registerDocumentRangeFormattingEditProvider(language, {
    async provideDocumentRangeFormattingEdits(model, range, options, token) {
      return toEdits(
        await request<LspTextEdit[]>(
          model,
          'textDocument/rangeFormatting',
          {
            range: {
              start: toPosition(range.startLineNumber, range.startColumn),
              end: toPosition(range.endLineNumber, range.endColumn),
            },
            options: optionsOf(options),
          },
          token,
        ),
      );
    },
  });
});

/**
 * Formats a document before it is saved, when "Format on save" is on and its server runs: one
 * undo step. Nothing changes if the server takes too long or the text changes meanwhile.
 */
export async function formatBeforeSave(model: monaco.editor.ITextModel): Promise<void> {
  if (!useSettings.getState().formatOnSave || !docOf(model)?.opened) return;
  const version = model.getVersionId();
  const { tabSize, insertSpaces } = model.getOptions();
  const source = new monaco.CancellationTokenSource();
  const timer = setTimeout(() => source.cancel(), FORMAT_ON_SAVE_MS);
  try {
    const edits = toEdits(
      await request<LspTextEdit[]>(
        model,
        'textDocument/formatting',
        { options: optionsOf({ tabSize, insertSpaces }) },
        source.token,
      ),
    );
    if (!edits?.length || model.isDisposed() || model.getVersionId() !== version) return;
    model.pushStackElement();
    model.pushEditOperations([], edits, () => null);
    model.pushStackElement();
  } finally {
    clearTimeout(timer);
    source.dispose();
  }
}

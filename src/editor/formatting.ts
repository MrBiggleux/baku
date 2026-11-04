// Formatting through the language servers (issue #50): "Format Document" and "Format Selection"
// of Monaco (context menu, `formatDocument` / `formatSelection` shortcuts) backed by
// `textDocument/formatting` and `textDocument/rangeFormatting`, and the document formatted
// before it is saved when the setting asks for it (off by default; never longer than
// `FORMAT_ON_SAVE_MS`: a slow server does not hold the save back). Then, in the same save path,
// the whitespace rules of the document (issue #63): trailing whitespace, final newline and the
// line ends of `.editorconfig`.
import type { LspTextEdit } from '../lib/rename';
import { needsFinalNewline, trailingWhitespaceEdits, type TextRules } from '../lib/textRules';
import { useSettings } from '../store/settings';
import { docOf, onLanguage, request } from './lsp';
import { toPosition, toRange } from './lspConvert';
import { monaco } from './monaco';
import { projectFormatEdits } from './projectFormatters';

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
      // The project's formatter first (Prettier, dotnet format: issue #72).
      const project = await projectFormatEdits(model);
      if (project) return project;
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
  if (!useSettings.getState().formatOnSave) return;
  // The project's formatter (issue #72), in the same save path: waited for, without the
  // language server's time limit (its own limits are the engine's).
  const project = await projectFormatEdits(model);
  if (project) {
    if (project.length && !model.isDisposed()) {
      model.pushStackElement();
      model.pushEditOperations([], project, () => null);
      model.pushStackElement();
    }
    return;
  }
  if (!docOf(model)?.opened) return;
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

/**
 * Applies the save rules of a document before it is written (after "Format on save"): trailing
 * spaces and tabs removed, a line end after the last line, the line ends of `.editorconfig`.
 * One undo step; nothing when the text already follows them.
 */
export function applySaveRules(
  model: monaco.editor.ITextModel,
  rules: Pick<TextRules, 'trimTrailingWhitespace' | 'insertFinalNewline' | 'eol'>,
): void {
  const lines = model.getLinesContent();
  const edits: monaco.editor.IIdentifiedSingleEditOperation[] = (
    rules.trimTrailingWhitespace ? trailingWhitespaceEdits(lines) : []
  ).map((e) => ({
    range: new monaco.Range(e.line, e.startColumn, e.line, e.endColumn),
    text: e.text,
  }));
  if (rules.insertFinalNewline && needsFinalNewline(lines)) {
    const last = lines.length;
    // The trimmed last line takes the line end itself (edits must not touch each other).
    const trimmed = edits.find((e) => e.range.startLineNumber === last);
    if (trimmed) trimmed.text = model.getEOL();
    else {
      const end = lines[last - 1].length + 1;
      edits.push({ range: new monaco.Range(last, end, last, end), text: model.getEOL() });
    }
  }
  const eol =
    rules.eol === 'crlf'
      ? monaco.editor.EndOfLineSequence.CRLF
      : rules.eol === 'lf'
        ? monaco.editor.EndOfLineSequence.LF
        : null;
  const eolChange = eol !== null && model.getEOL() !== (rules.eol === 'crlf' ? '\r\n' : '\n');
  if (!edits.length && !eolChange) return;
  model.pushStackElement();
  if (edits.length) model.pushEditOperations([], edits, () => null);
  if (eolChange) model.pushEOL(eol);
  model.pushStackElement();
}

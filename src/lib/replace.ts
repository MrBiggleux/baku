// Replace in files (issue #71): the engine's occurrences (`baku_core::replace`) as files of the
// multi-file preview of the rename (#41, `RenameFile`), one change per occurrence so that each
// can be left out, and the kept ones back as engine edits. Pure, tested (replace.test.ts).
import type { LineChange, LspTextEdit } from './rename';
import type { FileReplacements, ReplaceEdit, ReplaceOccurrence } from './types';

/** The edit of an occurrence (the match replaced). */
export const occurrenceEdit = (o: ReplaceOccurrence): ReplaceEdit => ({
  line: o.line,
  column: o.column,
  endLine: o.line,
  endColumn: o.column + o.length,
  text: o.text,
});

/** An engine edit (1-based) as an LSP edit (0-based), as the preview and Monaco take it. */
export const toLspEdit = (e: ReplaceEdit): LspTextEdit => ({
  range: {
    start: { line: e.line - 1, character: e.column - 1 },
    end: { line: e.endLine - 1, character: e.endColumn - 1 },
  },
  newText: e.text,
});

/** An LSP edit back as an engine edit. */
export const fromLspEdit = (e: LspTextEdit): ReplaceEdit => ({
  line: e.range.start.line + 1,
  column: e.range.start.character + 1,
  endLine: e.range.end.line + 1,
  endColumn: e.range.end.character + 1,
  text: e.newText,
});

/** A replacement as shown in a one-line preview: its line ends as `↵`. */
const oneLine = (text: string) => text.replace(/\r?\n|\r/g, ' ↵ ');

/** The line of an occurrence, before and after its replacement alone. */
export function occurrenceChange(o: ReplaceOccurrence): LineChange {
  const at = o.column - 1 - o.lineStart;
  return {
    line: o.line,
    before: o.lineText,
    after: o.lineText.slice(0, at) + oneLine(o.text) + o.lineText.slice(at + o.length),
  };
}

/** A file of the preview: its edits and changes, one per occurrence, in the same order. */
export interface ReplaceFile {
  /** Location (`@<id>/…` in an attached folder). */
  path: string;
  edits: LspTextEdit[];
  changes: LineChange[];
  /** Loaded in the editor: edited there (undoable), else written by the engine. */
  open: boolean;
  /** `changes[i]` is the change of `edits[i]`: each occurrence can be left out. */
  occurrences: true;
}

/** The engine's files as preview files, at their locations. */
export function replaceFiles(
  files: readonly FileReplacements[],
  location: (path: string) => string,
  isOpen: (location: string) => boolean,
): ReplaceFile[] {
  return files.map((file) => {
    const path = location(file.path);
    return {
      path,
      edits: file.occurrences.map((o) => toLspEdit(occurrenceEdit(o))),
      changes: file.occurrences.map(occurrenceChange),
      open: isOpen(path),
      occurrences: true,
    };
  });
}

/** Key of an occurrence in the preview's selection (`path`, index). */
export const occurrenceKey = (path: string, index: number) => `${path}\n${index}`;

/**
 * The kept edits of a file of the preview: all of them, without the occurrences left out
 * (`excluded` keys of `occurrenceKey`).
 */
export function keptEdits<T extends { path: string; edits: LspTextEdit[] }>(
  file: T,
  excluded: ReadonlySet<string>,
): T {
  if (!excluded.size) return file;
  const edits = file.edits.filter((_, i) => !excluded.has(occurrenceKey(file.path, i)));
  return edits.length === file.edits.length ? file : { ...file, edits };
}

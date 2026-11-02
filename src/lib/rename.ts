// Rename symbol (issue #41): the `WorkspaceEdit` of a language server's `textDocument/rename`
// as files to preview and apply (the engine gives it as `documentChanges`, each with the
// document's `path`: `baku_core::lsp::normalise_workspace_edit`). Pure, tested.
import { fromServerKeyPath } from './locations';

/** A text edit of LSP (0-based lines, UTF-16 characters). */
export interface LspTextEdit {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  newText: string;
}

/** The edits of one file of the workspace. */
export interface FileEdits {
  /** Location of the file (`@<id>/…` in an attached folder). */
  path: string;
  edits: LspTextEdit[];
}

/** A changed line, before and after the edits (its first line for a multi-line edit). */
export interface LineChange {
  /** 1-based. */
  line: number;
  before: string;
  after: string;
}

interface DocumentChange {
  kind?: string;
  textDocument?: { path?: string };
  edits?: LspTextEdit[];
}

/**
 * Files of a `WorkspaceEdit` answered by the server `serverKey` (paths relative to its root,
 * or absolute): their locations and edits, in the answer's order, one entry per file.
 * `outside`: files outside the workspace and its attached folders (not changed by Baku).
 */
export function workspaceEditFiles(
  answer: unknown,
  serverKey: string,
): { files: FileEdits[]; outside: number } {
  const changes = (answer as { documentChanges?: DocumentChange[] } | null)?.documentChanges;
  const files = new Map<string, LspTextEdit[]>();
  let outside = 0;
  for (const change of Array.isArray(changes) ? changes : []) {
    // Creating, renaming or deleting files is not asked for (client capabilities).
    if (change.kind || !change.textDocument?.path || !change.edits?.length) continue;
    const path = fromServerKeyPath(serverKey, change.textDocument.path);
    if (/^(\/|[a-z]:)/i.test(path)) {
      outside++;
      continue;
    }
    files.set(path, [...(files.get(path) ?? []), ...change.edits]);
  }
  return { files: [...files].map(([path, edits]) => ({ path, edits })), outside };
}

/** Offsets of the line starts of a text (`\n`, `\r\n` or `\r` line ends). */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) starts.push(i + 1);
  }
  return starts;
}

/** The edits as offsets in `text`, last first (applied from the end, offsets stay valid). */
function offsetsOf(text: string, edits: readonly LspTextEdit[]) {
  const starts = lineStarts(text);
  const at = ({ line, character }: { line: number; character: number }) =>
    line >= starts.length ? text.length : Math.min(text.length, starts[line] + character);
  return edits
    .map((e) => ({ start: at(e.range.start), end: at(e.range.end), text: e.newText }))
    .sort((a, b) => b.start - a.start || b.end - a.end);
}

/** `text` with the edits applied (they do not overlap, as LSP requires). */
export function applyEdits(text: string, edits: readonly LspTextEdit[]): string {
  let out = text;
  for (const e of offsetsOf(text, edits)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

const lineAt = (text: string, starts: number[], line: number) =>
  text.slice(starts[line], starts[line + 1] ?? text.length).replace(/\r?\n$|\r$/, '');

/** The changed lines of `text`, in order: each before and after its edits. */
export function lineChanges(text: string, edits: readonly LspTextEdit[]): LineChange[] {
  const starts = lineStarts(text);
  const byLine = new Map<number, LspTextEdit[]>();
  for (const e of edits)
    byLine.set(e.range.start.line, [...(byLine.get(e.range.start.line) ?? []), e]);
  return [...byLine.keys()]
    .sort((a, b) => a - b)
    .map((line) => {
      const before = lineAt(text, starts, line);
      // The edits of this line, relative to it; a multi-line one is cut at the line end.
      const local = byLine.get(line)!.map((e) => ({
        range: {
          start: { line: 0, character: e.range.start.character },
          end: {
            line: 0,
            character: e.range.end.line === line ? e.range.end.character : before.length,
          },
        },
        newText: e.newText.split(/\r?\n|\r/)[0],
      }));
      return { line: line + 1, before, after: applyEdits(before, local) };
    });
}

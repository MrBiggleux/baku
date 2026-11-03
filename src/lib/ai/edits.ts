// Edits proposed by the AI chat (issue #58): the `propose_edit` tool gives, per file, snippets to
// replace (`oldText` → `newText`) or a whole new content. Nothing is written by the model: the
// proposal is shown as a diff (Monaco's diff editor), then applied per file or per hunk by the
// user, through the editor (open documents, one undo step) or on the disk, and can be undone.
// Pure functions, tested in edits.test.ts.
import type { LspTextEdit } from '../rename';

/** A snippet replacement asked by the model. */
export interface SnippetEdit {
  oldText: string;
  newText: string;
}

/** A hunk: lines `[oldStart, oldStart + oldCount)` of the original become the new ones. */
export interface Hunk {
  /** 0-based line of the original. */
  oldStart: number;
  oldCount: number;
  /** 0-based line of the modified text. */
  newStart: number;
  newCount: number;
  /** Removed and added lines, for the list of hunks (without line ends). */
  removed: string[];
  added: string[];
}

/** A file of a proposal, with its text when it was proposed. */
export interface ProposedFile {
  /** Location in the workspace (`src/A.cs`, `@<id>/…` in an attached folder). */
  path: string;
  /** Text when proposed (`''` for a new file). */
  original: string;
  modified: string;
  /** The file does not exist yet. */
  created: boolean;
  hunks: Hunk[];
  /** Indices of the hunks to apply (all of them at first). */
  accepted: number[];
  /** Applied: the text before and after, to undo (`undone` once taken back). */
  applied?: { before: string; after: string };
  undone?: boolean;
}

/** Why a snippet edit could not be placed (the model gets it back as the tool's error). */
export type EditProblem =
  { kind: 'not-found'; index: number } | { kind: 'ambiguous'; index: number; count: number };

/**
 * Lines of a text with their line ends (`\n`, `\r\n` or `\r`): the last one has none when the
 * text does not end with one; an empty text has no line. Compared with their ends, so that a
 * changed line end is a change too.
 */
export const segments = (text: string): string[] =>
  text.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? [];

/** A line without its line end. */
const bare = (line: string) => line.replace(/\r?\n$|\r$/, '');

/** Offsets of the line starts of a text. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) starts.push(i + 1);
  }
  return starts;
}

const count = (text: string, part: string) => {
  let n = 0;
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + part.length)) n++;
  return n;
};

/**
 * `text` with the snippet edits applied in order. Each `oldText` must appear exactly once; a file
 * with `\r\n` line ends also matches a snippet written with `\n` (and gets `\r\n` back). An empty
 * `oldText` on an empty text writes `newText` (a new file).
 */
export function applySnippets(
  text: string,
  edits: readonly SnippetEdit[],
): { text: string } | { problem: EditProblem } {
  const crlf = text.includes('\r\n');
  let out = text;
  for (const [index, edit] of edits.entries()) {
    if (!edit.oldText) {
      if (out !== '') return { problem: { kind: 'ambiguous', index, count: 0 } };
      out = edit.newText;
      continue;
    }
    let oldText = edit.oldText;
    let newText = edit.newText;
    if (crlf && !oldText.includes('\r\n')) {
      oldText = oldText.replace(/\n/g, '\r\n');
      newText = newText.replace(/\r?\n/g, '\r\n');
    }
    const found = count(out, oldText);
    if (found === 0) return { problem: { kind: 'not-found', index } };
    if (found > 1) return { problem: { kind: 'ambiguous', index, count: found } };
    const at = out.indexOf(oldText);
    out = out.slice(0, at) + newText + out.slice(at + oldText.length);
  }
  return { text: out };
}

/** Above this many cells, the changed middle of two texts is one hunk (no line matching). */
const MAX_CELLS = 4_000_000;

/**
 * Hunks turning `before` into `after`, line by line: common lines at both ends kept, then a
 * longest common subsequence of the middle.
 */
export function diffHunks(before: string, after: string): Hunk[] {
  if (before === after) return [];
  const a = segments(before);
  const b = segments(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  // Pairs of equal lines of the middle, in order (a longest common subsequence).
  const pairs: [number, number][] = [];
  if (x.length && y.length && x.length * y.length <= MAX_CELLS) {
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        table[i * width + j] =
          x[i] === y[j]
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    for (let i = 0, j = 0; i < x.length && j < y.length;) {
      if (x[i] === y[j]) {
        pairs.push([i, j]);
        i++;
        j++;
      } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
      else j++;
    }
  }
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  for (const [pi, pj] of [...pairs, [x.length, y.length] as [number, number]]) {
    if (pi > i || pj > j)
      hunks.push({
        oldStart: head + i,
        oldCount: pi - i,
        newStart: head + j,
        newCount: pj - j,
        removed: x.slice(i, pi).map(bare),
        added: y.slice(j, pj).map(bare),
      });
    i = pi + 1;
    j = pj + 1;
  }
  return hunks;
}

/** Offsets of the line starts of `lines`, and the length of the whole text last. */
function offsets(lines: readonly string[]): number[] {
  const out = [0];
  for (const line of lines) out.push(out[out.length - 1] + line.length);
  return out;
}

/** The accepted hunks as replacements of offsets of `before`, in order. */
function replacements(
  before: string,
  after: string,
  hunks: readonly Hunk[],
  accepted: readonly number[],
) {
  const a = offsets(segments(before));
  const b = offsets(segments(after));
  return [...new Set(accepted)]
    .filter((index) => hunks[index])
    .sort((x, y) => x - y)
    .map((index) => {
      const hunk = hunks[index];
      return {
        from: a[hunk.oldStart],
        to: a[hunk.oldStart + hunk.oldCount],
        text: after.slice(b[hunk.newStart], b[hunk.newStart + hunk.newCount]),
      };
    });
}

/**
 * The accepted hunks as LSP edits of `before` (whole lines, line ends included), for the rename
 * preview and the editor (`applyFileEdits`).
 */
export function hunkEdits(
  before: string,
  after: string,
  hunks: readonly Hunk[],
  accepted: readonly number[],
): LspTextEdit[] {
  const starts = lineStarts(before);
  const position = (offset: number) => {
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
    return { line, character: offset - starts[line] };
  };
  return replacements(before, after, hunks, accepted).map((r) => ({
    range: { start: position(r.from), end: position(r.to) },
    newText: r.text,
  }));
}

/** `before` with the accepted hunks applied (the others left as they were). */
export function applyHunks(
  before: string,
  after: string,
  hunks: readonly Hunk[],
  accepted: readonly number[],
): string {
  let out = before;
  for (const r of replacements(before, after, hunks, accepted).reverse())
    out = out.slice(0, r.from) + r.text + out.slice(r.to);
  return out;
}

/** A proposed file from its texts (every hunk accepted). */
export function proposedFile(path: string, original: string, modified: string, created = false) {
  const hunks = diffHunks(original, modified);
  return {
    path,
    original,
    modified,
    created,
    hunks,
    accepted: hunks.map((_, i) => i),
  } satisfies ProposedFile;
}

/** Lines added and removed by the accepted hunks of a file. */
export function changeCounts(file: Pick<ProposedFile, 'hunks' | 'accepted'>) {
  let added = 0;
  let removed = 0;
  for (const index of file.accepted) {
    added += file.hunks[index]?.newCount ?? 0;
    removed += file.hunks[index]?.oldCount ?? 0;
  }
  return { added, removed };
}

/** The text a file gets once its accepted hunks are applied. */
export const resultOf = (file: ProposedFile) =>
  file.accepted.length === file.hunks.length
    ? file.modified
    : applyHunks(file.original, file.modified, file.hunks, file.accepted);

/** A whole new content with the line ends of `like` (a model writes `\n`). */
export const withLineEnds = (text: string, like: string) =>
  like.includes('\r\n') && !text.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;

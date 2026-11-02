// Messages between the editor (textmate.ts) and the TextMate worker (textmate.worker.ts), issue
// #41. Types only: nothing here is code of either side.
import type { LineEdit } from './session';

/** Editor → worker. `id`: one tokenised document (a Monaco model, until its tokens reset). */
export type ToWorker =
  /** A document to tokenise with the grammar of `scope`, from its whole text. */
  | { type: 'open'; id: number; scope: string; text: string; version: number }
  /** Edits of one change event of the model, in order. */
  | { type: 'edit'; id: number; version: number; edits: LineEdit[] }
  /** Visible lines (1-based, inclusive): tokenised first. */
  | { type: 'viewport'; id: number; start: number; end: number }
  /** Lines to tokenise again (1-based, exclusive end). */
  | { type: 'invalidate'; id: number; start: number; end: number }
  | { type: 'close'; id: number }
  /** A code snippet (Markdown code block), answered by `snippet` with the same `request`. */
  | { type: 'snippet'; request: number; scope: string; code: string };

/** Worker → editor. */
export type FromWorker =
  /**
   * Tokens of lines of a document, computed on its text at `version`: for line `lines[i]`,
   * the pairs `[start, type]` of `data` from `offsets[i]` to `offsets[i + 1]`. `done`: every
   * line has its final tokens.
   */
  | {
      type: 'tokens';
      id: number;
      version: number;
      lines: Uint32Array;
      offsets: Uint32Array;
      data: Uint32Array;
      done: boolean;
    }
  /** Tokens of a snippet: per line, `[text, type]` runs; `null`: grammar not shipped. */
  | { type: 'snippet'; request: number; lines: [string, number][][] | null }
  /** The grammar of a document could not be loaded: its text stays plain. */
  | { type: 'failed'; id: number; scope: string };

// The loaded documents of the editor as other features see them (replace in files, issue #71),
// through a port that the editor facade (src/editor/, loaded with the first editor) registers:
// the Search panel, in the start-up chunk, never imports Monaco. Before the editor loads, no
// document is loaded: every file is read from and written to the disk.
import type { ReplaceEdit } from '../lib/types';

export interface DocumentPort {
  /** Text of a loaded document (unsaved edits included); `undefined`: not loaded. */
  text(tabId: string, path: string): string | undefined;
  /**
   * Edits a loaded document as one undo step. Returns the function that undoes it (`false`
   * when the document changed since), or `null` when the document is not loaded.
   */
  edit(tabId: string, path: string, edits: readonly ReplaceEdit[]): (() => boolean) | null;
}

let port: DocumentPort | null = null;

export const setDocumentPort = (next: DocumentPort) => {
  port = next;
};

/** The facade's port, once the editor is loaded. */
export const getDocumentPort = () => port;

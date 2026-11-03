// Rename symbol (issue #41): the session of the rename dialog (components/editor/RenameDialog.tsx).
// The editor (src/editor/rename.ts) starts it with what the language server needs; the dialog
// asks for the new name, shows the edits per file, then applies the files kept.
import { create } from 'zustand';
import type { FileEdits, LineChange } from '../lib/rename';

/** A file of the preview. */
export interface RenameFile extends FileEdits {
  changes: LineChange[];
  /** Open in the tab: edited in its editor (undoable there), else written to the disk. */
  open: boolean;
  /**
   * `changes[i]` is the change of `edits[i]` (replace in files, issue #71): each occurrence has
   * its own checkbox, and only the kept edits reach `apply`.
   */
  occurrences?: boolean;
}

/** What the editor gives the dialog for one rename. */
export interface RenameRequest {
  tabId: string;
  /** Document of the symbol. */
  path: string;
  /** The current name (`prepareRename`'s placeholder, or the word at the cursor). */
  placeholder: string;
  /**
   * The edits of a code action over several files (issue #50): the dialog opens on their
   * preview, titled by the action, without asking for a name.
   */
  preview?: {
    title: string;
    files: RenameFile[];
    outside: number;
    /** Applied without failure: replaces the success notification (an "Undo" action, #71). */
    onApplied?: (summary: string) => void;
  };
  /**
   * Asks the server for the edits of `newName`; rejects with `'changed'` (the document changed
   * meanwhile), `'failed'` (no answer) or an engine error.
   */
  edits(newName: string): Promise<{ files: RenameFile[]; outside: number }>;
  /** Applies the files kept; returns the files that could not be changed. */
  apply(files: RenameFile[]): Promise<string[]>;
  /** The dialog closed: the focus goes back to the editor (Ctrl+Z there undoes the rename). */
  done(): void;
}

interface RenameState {
  request: RenameRequest | null;
  /** Opened once: the dialog's chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  /** Incremented by each rename: a new form for each. */
  serial: number;
  start(request: RenameRequest): void;
  close(): void;
}

export const useRename = create<RenameState>()((set, get) => ({
  request: null,
  loaded: false,
  serial: 0,
  start: (request) => set((s) => ({ request, loaded: true, serial: s.serial + 1 })),
  close: () => {
    const request = get().request;
    set({ request: null });
    // After the dialog gave the focus back (to Monaco's edit context, which does not take it).
    if (request) setTimeout(() => request.done(), 0);
  },
}));

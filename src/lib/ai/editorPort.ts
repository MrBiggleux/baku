// What the AI chat (issue #58) asks of the editor, behind an interface: the panel never imports
// Monaco. The real port is src/editor/ai.ts, registered when the editor's chunk loads (the chat
// loads it on first use, with Monaco's texts in the UI language first, as the editor area does);
// tests run without it (`setEditorPortLoader(null)`), and every user of the port has a fallback
// without an editor (the disk, no selection).
import type { LspPort } from '../diagrams/lspPort';
import type { LspTextEdit } from '../rename';

/** The selection of the active editor of a tab. */
export interface EditorSelection {
  path: string;
  text: string;
  /** 1-based, inclusive. */
  lines: [number, number];
}

/** A diagnostic of a language server (a Monaco marker). */
export interface EditorMarker {
  path: string;
  line: number;
  column: number;
  severity: 'error' | 'warning' | 'message';
  message: string;
  code: string;
}

/** A diff shown in a container. */
export interface DiffView {
  /** Shows other texts (another file of the proposal). */
  update(original: string, modified: string, path: string): void;
  /** Goes to a line of the modified side (1-based). */
  reveal(line: number): void;
  /** The texts shown (edited, with `editable`). */
  texts(): { original: string; modified: string };
  /** Number of changed blocks once computed (`null` while computing). */
  changes(): number | null;
  /** Called when the diff is computed again (after an edit). */
  onUpdate(listener: () => void): void;
  dispose(): void;
}

export interface AiEditorPort {
  /** Selection of the active editor of a tab (`null`: none, or an empty one). */
  selection(tabId: string): EditorSelection | null;
  /** Text of an open document (unsaved edits included); `undefined` when not open. */
  documentText(tabId: string, path: string): string | undefined;
  /** Calls `listener` at each change of an open document; returns the function that stops. */
  onDocumentChange(tabId: string, path: string, listener: () => void): () => void;
  /** Language-server diagnostics of a tab's documents (one file, or all). */
  markers(tabId: string, path?: string): EditorMarker[];
  /**
   * Applies edits: an open document in its editor (one undo step), any other file on the disk.
   * Returns the files that failed.
   */
  applyEdits(
    tabId: string,
    root: string,
    files: readonly { path: string; edits: LspTextEdit[] }[],
  ): Promise<string[]>;
  /**
   * The multi-file preview of rename and code actions (#41, #50): the user unticks files, then
   * applies. Resolves with the files applied, `null` when cancelled.
   */
  preview(
    tabId: string,
    root: string,
    title: string,
    files: readonly { path: string; edits: LspTextEdit[]; before: string }[],
  ): Promise<string[] | null>;
  /** The language servers of a tab (definitions, references, symbols). */
  lsp(tabId: string, root: string): LspPort;
  /** Monaco's diff editor in `container`, read only, following the theme and the code font. */
  createDiff(
    container: HTMLElement,
    texts: { original: string; modified: string; path: string },
    options: { fontSize: number; inline: boolean; ignoreWhitespace?: boolean; editable?: boolean },
  ): DiffView;
  /** Rebuilds Monaco's theme from the palette (the editor area may not be shown yet). */
  applyTheme(kind: 'dark' | 'light', highContrast: boolean): void;
}

/** Loads the editor's chunk (which registers the port). */
type Loader = () => Promise<void>;

let loader: Loader | null = null;
let registered: AiEditorPort | null = null;
let disabled = false;

/** Called by the editor's chunk once it is loaded (src/editor/ai.ts). */
export function registerEditorPort(port: AiEditorPort) {
  registered = port;
}

/** Sets how the editor's chunk is loaded (the chat sets it; `null`: no editor, as in tests). */
export function setEditorPortLoader(next: Loader | null) {
  loader = next;
  disabled = next === null;
}

/** The port, loading Monaco if needed; `null` without an editor (tests). */
export async function editorPort(): Promise<AiEditorPort | null> {
  if (disabled) return null;
  if (!registered && loader) await loader();
  return registered;
}

/** The port if the editor is already loaded (never loads Monaco). */
export const loadedEditorPort = () => (disabled ? null : registered);

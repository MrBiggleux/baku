// Open editors, per main tab (ADR 0009: feature stores are keyed by tab id). The text itself
// lives in the Monaco models of the editor facade (src/editor/), never in this store: a
// keystroke only writes here when the "modified" flag of a document changes.
import { create } from 'zustand';
import type { IndentSource } from '../lib/textRules';
import type { TextEncoding } from '../lib/types';
import { useWorkspace } from './workspace';

/** An open document (a file of the workspace). */
export interface EditorDoc {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  /**
   * Preview tab (single click in the explorer): replaced by the next preview, title in italics.
   * Editing it or double-clicking its tab keeps it open.
   */
  preview: boolean;
  /** Unsaved changes. */
  dirty: boolean;
  /**
   * The file changed on disk while the document had unsaved changes (file watcher): the editor
   * area asks which version to keep (reload, or keep the edits).
   */
  diskChanged?: boolean;
}

export interface EditorTabState {
  docs: readonly EditorDoc[];
  /** Path of the active document. */
  active: string | null;
  /**
   * Incremented when a document is opened with the focus (double click, Enter): the editor
   * area then focuses the editor.
   */
  focusRequest: number;
  /**
   * Place to show once the document is loaded (search result, error list…); `seq` changes on
   * each request so that the same place can be asked twice.
   */
  reveal?: {
    path: string;
    line: number;
    column: number;
    length: number;
    seq: number;
    /** Then show the references of the symbol there (find usages of a `.resx` key, #62). */
    references?: boolean;
  };
}

const EMPTY: EditorTabState = { docs: [], active: null, focusRequest: 0 };

export interface OpenOptions {
  /** Pinned tab (double click, Enter) rather than a preview (single click). */
  pin?: boolean;
  /** Moves the keyboard focus to the editor. */
  focus?: boolean;
  /** Place to select once shown (1-based line and column, length of the selection). */
  at?: { line: number; column: number; length?: number; references?: boolean };
}

interface EditorsState {
  tabs: Record<string, EditorTabState>;
  /** State of a main tab (empty if it never opened a file). */
  of(tabId: string): EditorTabState;
  /** Opens a file: activates it if already open, otherwise as a preview or a pinned tab. */
  open(tabId: string, path: string, options?: OpenOptions): void;
  activate(tabId: string, path: string): void;
  /** Keeps a preview tab open (double click on its tab). */
  pin(tabId: string, path: string): void;
  /** Modified flag, written only when it changes; editing a preview keeps it open. */
  setDirty(tabId: string, path: string, dirty: boolean): void;
  /** "Changed on disk" notice of a modified document, written only when it changes. */
  setDiskChanged(tabId: string, path: string, changed: boolean): void;
  /** Closes documents without asking (see `closeDocuments` in lib/editorActions.ts). */
  close(tabId: string, paths: readonly string[]): void;
  /** Moves a document tab to another index. */
  move(tabId: string, path: string, index: number): void;
  /**
   * A file or folder was renamed or moved in the explorer: the unmodified documents at or under
   * `from` follow it (same tab, read again from the new path). Modified ones keep their path,
   * so that no edit is lost.
   */
  followMove(tabId: string, from: string, to: string): void;
}

/** Opens or activates a document (pure, tested). */
export function openDoc(
  state: EditorTabState,
  path: string,
  options: OpenOptions = {},
): EditorTabState {
  const { pin = false, focus = false, at: place } = options;
  const focusRequest = state.focusRequest + (focus ? 1 : 0);
  const reveal = place
    ? {
        path,
        line: place.line,
        column: place.column,
        length: place.length ?? 0,
        seq: (state.reveal?.seq ?? 0) + 1,
        references: place.references,
      }
    : state.reveal;
  const existing = state.docs.find((d) => d.path === path);
  if (existing) {
    const docs =
      pin && existing.preview
        ? state.docs.map((d) => (d === existing ? { ...d, preview: false } : d))
        : state.docs;
    return { docs, active: path, focusRequest, reveal };
  }
  const doc: EditorDoc = { path, preview: !pin, dirty: false };
  // The new document replaces the preview (unless it was modified meanwhile)…
  const previewIndex = state.docs.findIndex((d) => d.preview && !d.dirty);
  if (previewIndex >= 0) {
    const docs = [...state.docs];
    docs[previewIndex] = doc;
    return { docs, active: path, focusRequest, reveal };
  }
  // …or comes right after the active one, as in VS Code and Rider.
  const at = state.docs.findIndex((d) => d.path === state.active) + 1 || state.docs.length;
  return {
    docs: [...state.docs.slice(0, at), doc, ...state.docs.slice(at)],
    active: path,
    focusRequest,
    reveal,
  };
}

/** Closes documents (pure, tested): the neighbour of the active one becomes active. */
export function closeDocs(state: EditorTabState, paths: readonly string[]): EditorTabState {
  const closing = new Set(paths);
  const docs = state.docs.filter((d) => !closing.has(d.path));
  let active = state.active;
  if (active === null || closing.has(active)) {
    const index = state.docs.findIndex((d) => d.path === active);
    // The first remaining document after the closed one, else the last one before it.
    const after = state.docs.slice(index + 1).find((d) => !closing.has(d.path));
    const before = state.docs.slice(0, Math.max(index, 0)).findLast((d) => !closing.has(d.path));
    active = (after ?? before ?? docs[0])?.path ?? null;
  }
  return { ...state, docs, active };
}

export const useEditors = create<EditorsState>()((set, get) => {
  const update = (tabId: string, patch: (s: EditorTabState) => Partial<EditorTabState>) =>
    set((state) => {
      const current = state.tabs[tabId] ?? EMPTY;
      return { tabs: { ...state.tabs, [tabId]: { ...current, ...patch(current) } } };
    });

  return {
    tabs: {},
    of: (tabId) => get().tabs[tabId] ?? EMPTY,
    open: (tabId, path, options) => update(tabId, (s) => openDoc(s, path, options)),
    activate(tabId, path) {
      if (get().of(tabId).active !== path) update(tabId, () => ({ active: path }));
    },
    pin: (tabId, path) =>
      update(tabId, (s) => ({
        docs: s.docs.map((d) => (d.path === path && d.preview ? { ...d, preview: false } : d)),
      })),
    setDirty(tabId, path, dirty) {
      const doc = get()
        .of(tabId)
        .docs.find((d) => d.path === path);
      if (!doc || (doc.dirty === dirty && (!dirty || !doc.preview))) return;
      update(tabId, (s) => ({
        docs: s.docs.map((d) =>
          d.path === path ? { ...d, dirty, preview: dirty ? false : d.preview } : d,
        ),
      }));
    },
    setDiskChanged(tabId, path, changed) {
      const doc = get()
        .of(tabId)
        .docs.find((d) => d.path === path);
      if (!doc || !!doc.diskChanged === changed) return;
      update(tabId, (s) => ({
        docs: s.docs.map((d) => (d.path === path ? { ...d, diskChanged: changed } : d)),
      }));
    },
    close: (tabId, paths) => update(tabId, (s) => closeDocs(s, paths)),
    followMove(tabId, from, to) {
      const moved = (path: string) => {
        if (path === from) return to;
        return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;
      };
      const state = get().of(tabId);
      const docs = state.docs.map((d) => {
        const path = d.dirty ? null : moved(d.path);
        return path === null ? d : { ...d, path };
      });
      if (docs.every((d, i) => d === state.docs[i])) return;
      const active =
        state.active && !state.docs.find((d) => d.path === state.active)?.dirty
          ? (moved(state.active) ?? state.active)
          : state.active;
      update(tabId, () => ({ docs, active }));
    },
    move(tabId, path, index) {
      update(tabId, (s) => {
        const docs = [...s.docs];
        const from = docs.findIndex((d) => d.path === path);
        if (from < 0) return {};
        const [doc] = docs.splice(from, 1);
        docs.splice(Math.max(0, Math.min(index, docs.length)), 0, doc);
        return { docs };
      });
    },
  };
});

/** Position of the cursor in the active editor, shown by the status bar. */
export interface CursorStatus {
  tabId: string;
  path: string;
  line: number;
  column: number;
  /** Selected characters (0: none). */
  selected: number;
  /** Name of the language (`C#`, `TypeScript`…); empty: plain text. */
  language: string;
  readOnly: boolean;
}

/**
 * Cursor of the active editor. A separate store: only the status bar follows it, so moving the
 * cursor re-renders nothing else.
 */
export const useCursorStatus = create<{ status: CursorStatus | null }>()(() => ({
  status: null,
}));

/**
 * Text format of the document shown by the active editor (issue #63): indentation, line ends and
 * encoding, shown and changed by the status bar. Published when a document is shown and when
 * one of them changes, never on a keystroke.
 */
export interface TextFormatStatus {
  tabId: string;
  path: string;
  insertSpaces: boolean;
  tabSize: number;
  indentSize: number;
  /** Where the indentation comes from; `detected`: guessed from the content; `manual`: chosen. */
  source: IndentSource | 'detected' | 'manual';
  eol: 'lf' | 'crlf';
  /** Encoding of the file on disk. */
  encoding: TextEncoding;
  /** Encoding of the next save, when it differs (`.editorconfig` `charset`). */
  saveEncoding?: TextEncoding;
  /** `.editorconfig` sets the line ends: a save converts them. */
  eolFromConfig?: 'lf' | 'crlf';
  readOnly: boolean;
}

/** Text format of each main tab's shown document (each tab has its own editor view). */
export const useTextFormat = create<{ tabs: Record<string, TextFormatStatus> }>()(() => ({
  tabs: {},
}));

/** Publishes (or, `null`, forgets) the text format of a tab, written only when it changes. */
export function setTextFormat(tabId: string, status: TextFormatStatus | null) {
  const tabs = useTextFormat.getState().tabs;
  const current = tabs[tabId];
  if (!status) {
    if (current) {
      const { [tabId]: _gone, ...rest } = tabs;
      useTextFormat.setState({ tabs: rest });
    }
    return;
  }
  if (
    current &&
    (Object.keys(status) as (keyof TextFormatStatus)[]).every((k) => status[k] === current[k]) &&
    Object.keys(current).length === Object.keys(status).length
  )
    return;
  useTextFormat.setState({ tabs: { ...tabs, [tabId]: status } });
}

/**
 * What the status bar changes in a loaded document. The editor facade (src/editor/, loaded with
 * the first editor) registers it: the status bar, in the start-up chunk, never imports Monaco.
 */
export interface TextFormatPort {
  /** Indentation of the document (until it is closed): spaces or tabs, and their size. */
  indentUsing(tabId: string, path: string, insertSpaces: boolean, size: number): void;
  /** Indentation guessed again from the content. */
  detectIndentation(tabId: string, path: string): void;
  /** Leading whitespace of every line rewritten with spaces or tabs (one undo step). */
  convertIndentation(tabId: string, path: string, toSpaces: boolean): void;
  /** Line ends of the document (one undo step; the document becomes modified). */
  setEol(tabId: string, path: string, eol: 'lf' | 'crlf'): void;
  /** Saves the document now in this encoding. */
  saveWithEncoding(tabId: string, path: string, encoding: TextEncoding): Promise<void>;
}

let textFormatPort: TextFormatPort | null = null;

export const setTextFormatPort = (port: TextFormatPort) => {
  textFormatPort = port;
};

/** The facade's port, once the editor is loaded (a status shown implies it). */
export const getTextFormatPort = () => textFormatPort;

// A closed main tab forgets its editors (the editor facade disposes their models).
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useEditors.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useEditors.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});

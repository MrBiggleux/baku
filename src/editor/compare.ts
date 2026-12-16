// Comparison view of the editor area (`compare:` documents, lib/compare/documents.ts): Monaco's
// diff editor between two documents of a main tab. A side open in the tab is its live model:
// unsaved edits shown at once, and editable here (the revert arrows copy a change from the
// left side to the right side). A side not open is a read-only model of its own, read from the
// disk and read again when the file changes there; a file at a Git revision (`git:`) is read by
// the engine, once. A document closed meanwhile becomes a copy,
// read again from the disk; one opened meanwhile becomes its live model. The facade (index.ts)
// gives the documents through `setCompareSource`, so this module never reads its entries.
import { t } from '../i18n';
import { clipboardText, isClipboardSide, outsideFile } from '../lib/compare/documents';
import { touches } from '../lib/fsChanges';
import { onFilesChanged } from '../store/fsWatch';
import { monaco } from './monaco';

/** What the facade gives of its documents. */
export interface CompareSource {
  /** The model of a document open in a tab (`null`: not open), and whether it is read only. */
  live(tabId: string, path: string): { model: monaco.editor.ITextModel; readOnly: boolean } | null;
  /** Reads a document that is not open: its text and language (rejects with the engine error). */
  read(root: string, path: string): Promise<{ text: string; language: string }>;
  /** Calls `listener` when a document of a tab is opened (its model created). */
  onOpened(listener: (tabId: string, path: string) => void): () => void;
  /** Calls `listener` just before a document's model is disposed (closed). */
  onClosing(listener: (tabId: string, path: string) => void): () => void;
}

let source: CompareSource | null = null;

/** Called once by the facade. */
export function setCompareSource(next: CompareSource) {
  source = next;
}

/** Appearance and behaviour of a comparison. */
export interface CompareOptions {
  /** One column with the removed and added lines, instead of side by side. */
  inline: boolean;
  /** Changes of leading and trailing whitespace are not differences. */
  ignoreWhitespace: boolean;
  /** Unchanged regions folded, a few lines kept around each difference. */
  collapse: boolean;
  fontFamily: string;
  fontSize: number;
  animations: boolean;
}

/** State of one side, for the view's header. */
export interface CompareSideState {
  path: string;
  /** The live model of an open document (editable unless read only). */
  live: boolean;
  readOnly: boolean;
  /** The side could not be read: the engine error (the side shows an empty text). */
  error?: unknown;
}

export interface CompareState {
  left: CompareSideState | null;
  right: CompareSideState | null;
  /** Changed blocks, once computed (`null` while computing). */
  changes: number | null;
}

export interface CompareView {
  /** Shows two documents (paths of the tab). */
  show(left: string, right: string): void;
  next(): void;
  previous(): void;
  setOptions(options: CompareOptions): void;
  focus(): void;
  /** The line of the change being looked at, on the right side (1-based), for "Open". */
  currentLine(side: 'left' | 'right'): number;
  onState(listener: (state: CompareState) => void): void;
  dispose(): void;
}

interface Slot {
  path: string;
  model: monaco.editor.ITextModel;
  /** A model of this view (disposed with it), not a document's. */
  own: boolean;
  readOnly: boolean;
  error?: unknown;
}

const diffOptions = (options: CompareOptions): monaco.editor.IDiffEditorOptions => ({
  renderSideBySide: !options.inline,
  // The layout is the user's choice, never switched behind them on a narrow group.
  useInlineViewWhenSpaceIsLimited: false,
  ignoreTrimWhitespace: options.ignoreWhitespace,
  hideUnchangedRegions: {
    enabled: options.collapse,
    contextLineCount: 3,
    minimumLineCount: 3,
    revealLineCount: 20,
  },
  fontFamily: options.fontFamily,
  fontSize: options.fontSize,
  fontLigatures: true,
  smoothScrolling: options.animations,
  cursorSmoothCaretAnimation: options.animations ? 'explicit' : 'off',
});

/** Creates a comparison of documents of a main tab in a container (its size follows it). */
export function createCompareView(
  container: HTMLElement,
  tabId: string,
  root: string,
  options: CompareOptions,
): CompareView {
  const editor = monaco.editor.createDiffEditor(container, {
    automaticLayout: true,
    enableSplitViewResizing: true,
    renderMarginRevertIcon: true,
    renderOverviewRuler: true,
    diffAlgorithm: 'advanced',
    scrollBeyondLastLine: false,
    minimap: { enabled: false },
    bracketPairColorization: { enabled: true },
    accessibilitySupport: 'auto',
    accessibilityVerbose: true,
    fixedOverflowWidgets: true,
    ...diffOptions(options),
  });
  const slots: [Slot | null, Slot | null] = [null, null];
  let listener: ((state: CompareState) => void) | null = null;
  let changes: number | null = null;
  let generation = 0;
  let disposed = false;

  const sideState = (slot: Slot | null): CompareSideState | null =>
    slot && { path: slot.path, live: !slot.own, readOnly: slot.readOnly, error: slot.error };
  const emit = () => listener?.({ left: sideState(slots[0]), right: sideState(slots[1]), changes });

  const attach = () => {
    const [left, right] = slots;
    if (!left || !right) return;
    changes = null;
    editor.setModel({ original: left.model, modified: right.model });
    editor.updateOptions({ originalEditable: !left.readOnly, readOnly: right.readOnly });
    emit();
  };

  const ownModel = (text: string, language: string) => monaco.editor.createModel(text, language);

  /** Text and language of a side that is not open. */
  const read = async (path: string, other: string | undefined) => {
    if (isClipboardSide(path)) {
      const text = clipboardText(path);
      if (text === undefined) throw new Error(t('compare.clipboardGone'));
      // A copied text has no name: the other side's language.
      const language = other ? (source?.live(tabId, other)?.model.getLanguageId() ?? null) : null;
      return { text, language: language ?? 'plaintext' };
    }
    if (!source) throw new Error('no document source');
    // A file outside the workspace: read against its own folder.
    const outside = outsideFile(path);
    return outside ? source.read(outside[0], outside[1]) : source.read(root, path);
  };

  const resolve = async (path: string, other?: string): Promise<Slot> => {
    const live = source?.live(tabId, path);
    if (live) return { path, model: live.model, own: false, readOnly: live.readOnly };
    try {
      const { text, language } = await read(path, other);
      return { path, model: ownModel(text, language), own: true, readOnly: true };
    } catch (error) {
      return { path, model: ownModel('', 'plaintext'), own: true, readOnly: true, error };
    }
  };

  /** Replaces a side, disposing its previous model when it was the view's. */
  const replace = (index: 0 | 1, slot: Slot) => {
    const old = slots[index];
    slots[index] = slot;
    attach();
    if (old?.own && old.model !== slot.model) old.model.dispose();
  };

  /** Reads a side again from the disk into its own model (kept: the scroll stays). */
  const reread = async (index: 0 | 1) => {
    const slot = slots[index];
    if (!slot?.own || isClipboardSide(slot.path)) return;
    const seq = generation;
    try {
      const { text } = await read(slot.path, slots[1 - index]?.path);
      if (disposed || seq !== generation || slots[index] !== slot) return;
      if (slot.model.getValue() !== text) slot.model.setValue(text);
      if (slot.error) {
        slot.error = undefined;
        emit();
      }
    } catch (error) {
      if (disposed || seq !== generation || slots[index] !== slot) return;
      slot.error = error;
      emit();
    }
  };

  const stops: (() => void)[] = [];
  editor.onDidUpdateDiff(() => {
    changes = editor.getLineChanges()?.length ?? null;
    emit();
  });
  if (source) {
    // A side opened in a tab: its live model (edits shown, editable).
    stops.push(
      source.onOpened((tab, path) => {
        if (tab !== tabId) return;
        slots.forEach((slot, i) => {
          const live = slot?.own && slot.path === path ? source?.live(tabId, path) : null;
          if (live)
            replace(i as 0 | 1, { path, model: live.model, own: false, readOnly: live.readOnly });
        });
      }),
    );
    // A side closed: a copy of its text at once (the model is disposed next), then the disk's.
    stops.push(
      source.onClosing((tab, path) => {
        if (tab !== tabId) return;
        slots.forEach((slot, i) => {
          if (!slot || slot.own || slot.path !== path) return;
          replace(i as 0 | 1, {
            path,
            model: ownModel(slot.model.getValue(), slot.model.getLanguageId()),
            own: true,
            readOnly: true,
          });
          void reread(i as 0 | 1);
        });
      }),
    );
  }
  // A side read from the disk follows the disk.
  stops.push(
    onFilesChanged((tab, _root, files) => {
      if (tab !== tabId) return;
      slots.forEach((slot, i) => {
        if (slot?.own && touches(files, slot.path)) void reread(i as 0 | 1);
      });
    }),
  );

  return {
    show(left, right) {
      const seq = ++generation;
      void Promise.all([resolve(left, right), resolve(right, left)]).then(([l, r]) => {
        if (disposed || seq !== generation) {
          for (const slot of [l, r]) if (slot.own) slot.model.dispose();
          return;
        }
        const old = [...slots];
        slots[0] = l;
        slots[1] = r;
        attach();
        for (const slot of old) if (slot?.own) slot.model.dispose();
      });
    },
    next: () => editor.goToDiff('next'),
    previous: () => editor.goToDiff('previous'),
    setOptions: (next) => editor.updateOptions(diffOptions(next)),
    focus: () => {
      const modified = editor.getModifiedEditor();
      if (modified.getContainerDomNode().offsetParent) modified.focus();
      else editor.getOriginalEditor().focus();
    },
    currentLine(side) {
      const view = side === 'left' ? editor.getOriginalEditor() : editor.getModifiedEditor();
      return view.getPosition()?.lineNumber ?? 1;
    },
    onState(next) {
      listener = next;
      emit();
    },
    dispose() {
      disposed = true;
      stops.forEach((stop) => stop());
      // The editor first: it must not hold models being disposed.
      editor.setModel(null);
      editor.dispose();
      for (const slot of slots) if (slot?.own) slot.model.dispose();
    },
  };
}

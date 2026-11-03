// Editor facade (ADR 0001): the rest of the UI never imports Monaco, only this module, and only
// through a lazy chunk (components/editor/EditorArea.tsx). It owns the Monaco models (one per
// open document and main tab), their saved state, and the editor views.
//
// The open documents themselves are listed in the editors store (store/editors.ts): this module
// follows it, and disposes the model of a document as soon as the store no longer lists it.
import { backend } from '../lib/backend';
import { diskChangeAction, hashText, minimalEdit, touches } from '../lib/fsChanges';
import { onDisk } from '../lib/locations';
import type { TextEncoding } from '../lib/types';
import { NEAR_LINES, type Place } from '../lib/navigationHistory';
import { useCursorStatus, useEditors } from '../store/editors';
import { recordJump } from '../store/navigationHistory';
import { onFilesChanged } from '../store/fsWatch';
import { detectLanguage, languageOfFence, PLAIN_TEXT, type LanguageDef } from './languages';
import {
  attachDocument,
  detachDocument,
  documentSaved,
  isServed,
  LSP_LANGUAGES,
  releasePeekModel,
} from './lsp';
import { ignoreSemanticTokenChanges } from './bracketPairs';
import { installEditorKeymap } from './keybindings';
import { renameAt } from './rename';
// Code actions and formatting (issue #50): providers registered with the bridge's.
import './codeActions';
// "Show class diagram" and "Show usages diagram" in the editor menu (issue #54).
import './diagrams';
import { formatBeforeSave } from './formatting';
import { installDebugGutter } from './debug';
import { installTestLenses } from './tests';
// Plugins: findings as markers, decorations, comment threads, editor patterns (issue #53).
import './plugins';
// Live templates of the design patterns: `singleton`, `strategy`… (issue #55).
import './snippets';
// The AI chat's side of the editor (issue #58): selection, edits, diff editor.
import './ai';
import { monaco } from './monaco';
import { registerLanguages, setViewport, tokenizeSnippet, type CodeToken } from './textmate';
import { buildTheme, type ThemeBase } from './theme';

export type { LanguageDef } from './languages';
export type { CodeToken } from './textmate';
export { TOKEN_STYLES } from './scopes';

/** What the editor area shows about a document besides its text. */
export interface DocumentInfo {
  language: LanguageDef;
  /** Large file: read-only plain text, without highlighting. */
  tooLarge: boolean;
  encoding?: TextEncoding;
  /** Size of the text, in bytes (UTF-16 length × 2 is close enough for the banner). */
  size: number;
}

interface Entry {
  tabId: string;
  path: string;
  model: monaco.editor.ITextModel;
  info: DocumentInfo;
  /** `getAlternativeVersionId()` at the last save: undo back to it is "not modified". */
  savedVersion: number;
  dirty: boolean;
  viewState: monaco.editor.ICodeEditorViewState | null;
  /** Fingerprint of the text last read from or written to the disk (`hashText`). */
  diskHash: number;
  /** Fingerprint of the disk text that raised the "changed on disk" notice. */
  pendingHash?: number;
  /** Incremented on each check against the disk: an older read finishing late is dropped. */
  diskCheck: number;
  /** The text is being replaced by the disk's: not an edit of the user. */
  syncing: boolean;
}

const entries = new Map<string, Entry>();
const loading = new Map<string, Promise<Entry>>();
const keyOf = (tabId: string, path: string) => `${tabId}\n${path}`;

registerLanguages();

/**
 * Loads a document of a main tab (once: later calls return the same model). Rejects with the
 * engine error when the file cannot be read.
 */
export function loadDocument(tabId: string, root: string, path: string): Promise<DocumentInfo> {
  const key = keyOf(tabId, path);
  const existing = entries.get(key);
  if (existing) return Promise.resolve(existing.info);
  let pending = loading.get(key);
  if (!pending) {
    pending = (async () => {
      const file = await backend.readFile(...onDisk(root, path));
      const tooLarge = !!file.tooLarge;
      const firstLine = file.text.slice(0, file.text.indexOf('\n') >>> 0);
      const language = tooLarge ? PLAIN_TEXT : detectLanguage(path, firstLine);
      // A URI per tab and path: the same file in two main tabs gets two models.
      const uri = monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` });
      // A file shown in a references peek before being opened: its read-only model goes.
      releasePeekModel(uri);
      const model = monaco.editor.createModel(file.text, language.id, uri);
      ignoreSemanticTokenChanges(model);
      const entry: Entry = {
        tabId,
        path,
        model,
        info: { language, tooLarge, encoding: file.encoding, size: file.text.length },
        savedVersion: model.getAlternativeVersionId(),
        dirty: false,
        viewState: null,
        diskHash: hashText(file.text),
        diskCheck: 0,
        syncing: false,
      };
      // Only a change of the "modified" flag reaches the store, never every keystroke.
      model.onDidChangeContent(() => {
        if (entry.syncing) return;
        const dirty = model.getAlternativeVersionId() !== entry.savedVersion;
        if (dirty === entry.dirty) return;
        entry.dirty = dirty;
        useEditors.getState().setDirty(tabId, path, dirty);
      });
      entries.set(key, entry);
      // Language servers (lsp.ts: C#, TypeScript / JavaScript, Angular): started with the first
      // document of their tab.
      if (!tooLarge) void attachDocument(tabId, root, path, model);
      return entry;
    })().finally(() => loading.delete(key));
    loading.set(key, pending);
  }
  return pending.then((entry) => entry.info);
}

/** Saves a document; rejects with the engine error (the caller notifies). */
export async function saveDocument(tabId: string, root: string, path: string): Promise<void> {
  const entry = entries.get(keyOf(tabId, path));
  if (!entry || entry.info.tooLarge) return;
  await formatBeforeSave(entry.model);
  const version = entry.model.getAlternativeVersionId();
  const text = entry.model.getValue();
  await backend.writeFile(...onDisk(root, path), text);
  entry.savedVersion = version;
  // The watcher reports this save too: the disk then holds what the editor knows.
  entry.diskHash = hashText(text);
  entry.pendingHash = undefined;
  useEditors.getState().setDiskChanged(tabId, path, false);
  const dirty = entry.model.getAlternativeVersionId() !== version;
  entry.dirty = dirty;
  useEditors.getState().setDirty(tabId, path, dirty);
  documentSaved(entry.model);
}

/**
 * Replaces the text of a document by the disk's, as the smallest edit (the cursor and the
 * scroll stay put, undo can go back to the previous text); the document is then unmodified.
 */
function applyDiskText(entry: Entry, text: string) {
  const edit = minimalEdit(entry.model.getValue(), text);
  entry.syncing = true;
  try {
    if (edit) {
      const start = entry.model.getPositionAt(edit.start);
      const end = entry.model.getPositionAt(edit.end);
      entry.model.pushEditOperations(
        [],
        [
          {
            range: {
              startLineNumber: start.lineNumber,
              startColumn: start.column,
              endLineNumber: end.lineNumber,
              endColumn: end.column,
            },
            text: edit.text,
          },
        ],
        () => null,
      );
      entry.model.pushStackElement();
    }
  } finally {
    entry.syncing = false;
  }
  entry.savedVersion = entry.model.getAlternativeVersionId();
  entry.diskHash = hashText(text);
  entry.pendingHash = undefined;
  entry.info.size = text.length;
  entry.dirty = false;
  useEditors.getState().setDirty(entry.tabId, entry.path, false);
  useEditors.getState().setDiskChanged(entry.tabId, entry.path, false);
}

/**
 * Checks an open document against the disk after a change reported by the file watcher:
 * unmodified, it is reloaded silently; modified, the editor area shows the "changed on disk"
 * notice. A deleted or unreadable file leaves the document as it is.
 */
async function checkDisk(entry: Entry, root: string) {
  const check = ++entry.diskCheck;
  let text: string;
  try {
    text = (await backend.readFile(...onDisk(root, entry.path))).text;
  } catch {
    return;
  }
  if (check !== entry.diskCheck || entry.model.isDisposed()) return;
  const hash = hashText(text);
  switch (diskChangeAction(entry.dirty, entry.diskHash, hash)) {
    case 'reload':
      applyDiskText(entry, text);
      break;
    case 'conflict':
      entry.pendingHash = hash;
      useEditors.getState().setDiskChanged(entry.tabId, entry.path, true);
      break;
  }
}

onFilesChanged((tabId, root, files) => {
  for (const entry of entries.values())
    if (entry.tabId === tabId && touches(files, entry.path)) void checkDisk(entry, root);
});

/** "Reload" of the "changed on disk" notice: the disk's text replaces the edits. */
export async function reloadFromDisk(tabId: string, root: string, path: string): Promise<void> {
  const entry = entries.get(keyOf(tabId, path));
  if (!entry) return;
  const check = ++entry.diskCheck;
  const { text } = await backend.readFile(...onDisk(root, path));
  if (check === entry.diskCheck && !entry.model.isDisposed()) applyDiskText(entry, text);
}

/**
 * "Keep mine" of the "changed on disk" notice: the edits stay (saving overwrites the disk);
 * the same disk version does not ask again.
 */
export function keepMine(tabId: string, path: string) {
  const entry = entries.get(keyOf(tabId, path));
  if (!entry) return;
  if (entry.pendingHash !== undefined) entry.diskHash = entry.pendingHash;
  entry.pendingHash = undefined;
  useEditors.getState().setDiskChanged(tabId, path, false);
}

/** Current text of a loaded document (unsaved changes included); `undefined` if not loaded. */
export function documentText(tabId: string, path: string): string | undefined {
  const entry = entries.get(keyOf(tabId, path));
  return entry && !entry.model.isDisposed() ? entry.model.getValue() : undefined;
}

/**
 * Calls `listener` after each change of a loaded document's text (the Markdown preview
 * debounces it). Returns the function that stops listening.
 */
export function onDocumentChange(tabId: string, path: string, listener: () => void): () => void {
  const entry = entries.get(keyOf(tabId, path));
  if (!entry) return () => {};
  const subscription = entry.model.onDidChangeContent(listener);
  return () => subscription.dispose();
}

/** Longest code block highlighted in a preview (characters): beyond, it stays plain. */
const MAX_SNIPPET = 200_000;

/**
 * Highlights a code snippet with the TextMate grammar of a Markdown fence language (`cs`,
 * `ts`, `bash`…), loaded lazily like the editor's: one array of tokens per line, each token
 * typed for the `--syn-*` colours (`TOKEN_STYLES`). `null`: unknown language or too long.
 */
export async function highlightCode(code: string, fence: string): Promise<CodeToken[][] | null> {
  const scope = languageOfFence(fence)?.scope;
  if (!scope || code.length > MAX_SNIPPET) return null;
  return tokenizeSnippet(code, scope);
}

// Documents closed in the store (tab closed, main tab closed): their models are disposed.
useEditors.subscribe((state) => {
  for (const [key, entry] of entries) {
    const docs = state.tabs[entry.tabId]?.docs;
    if (!docs?.some((d) => d.path === entry.path)) {
      detachDocument(entry.model);
      entry.model.dispose();
      entries.delete(key);
    }
  }
});

/** Appearance options that follow the settings of Baku. */
export interface ViewOptions {
  fontFamily: string;
  fontSize: number;
  /** Smooth scrolling and cursor animation (off when animations are reduced). */
  animations: boolean;
}

/** An editor view: one per editor area, showing one document at a time. */
export interface EditorView {
  /** Shows a loaded document (keeps the scroll and selection of the previous one). */
  show(tabId: string, path: string): void;
  focus(): void;
  /** Moves the cursor to a 1-based line and column of the shown document and centres it. */
  reveal(line: number, column: number, length?: number): void;
  setOptions(options: ViewOptions): void;
  /**
   * Follows the scrolling: `listener` receives the line at the top of the viewport, 0-based
   * and fractional (12.5: half of line 13 hidden), as the Markdown preview maps it.
   */
  onScroll(listener: (line: number) => void): () => void;
  /** Scrolls at once so that the 0-based fractional `line` is at the top of the viewport. */
  scrollToLine(line: number): void;
  /** Line at the top of the viewport (0-based, fractional), as `onScroll` gives it. */
  topLine(): number;
  /** Renames the symbol at the cursor (language server, issue #41). */
  rename(): void;
  /** Shows the references of the symbol at the cursor in a peek (find usages, issue #62). */
  findReferences(): void;
  dispose(): void;
}

/** Creates the editor in a container (its size follows the container). */
export function createView(container: HTMLElement, options: ViewOptions): EditorView {
  const editor = monaco.editor.create(container, {
    model: null,
    automaticLayout: true,
    fontFamily: options.fontFamily,
    fontSize: options.fontSize,
    fontLigatures: true,
    smoothScrolling: options.animations,
    cursorSmoothCaretAnimation: options.animations ? 'explicit' : 'off',
    minimap: { enabled: true, renderCharacters: false, maxColumn: 100 },
    stickyScroll: { enabled: true },
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: 'active', indentation: true },
    renderWhitespace: 'selection',
    scrollBeyondLastLine: false,
    // Suggestions as you type only from a language server (`show`), never word-based.
    quickSuggestions: false,
    wordBasedSuggestions: 'off',
    // Semantic tokens only exist for the languages of a server (lsp.ts registers them).
    'semanticHighlighting.enabled': true,
    suggest: { showWords: false, preview: false },
    accessibilitySupport: 'auto',
    fixedOverflowWidgets: true,
    // Breakpoints and the current statement of the debugger (debug.ts, issue #42).
    glyphMargin: true,
  });
  installEditorKeymap(editor);
  installDebugGutter(editor);
  // "Run | Debug" over the tests (tests.ts, issue #45).
  installTestLenses();
  let current: Entry | undefined;

  // Status bar: position and selection, at most once per frame.
  let frame = 0;
  const publish = () => {
    frame = 0;
    const selection = editor.getSelection();
    if (!current || !selection) return;
    useCursorStatus.setState({
      status: {
        tabId: current.tabId,
        path: current.path,
        line: selection.positionLineNumber,
        column: selection.positionColumn,
        selected: current.model.getValueLengthInRange(selection),
        language: current.info.language.name,
        readOnly: current.info.tooLarge,
      },
    });
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };
  editor.onDidChangeCursorSelection(schedule);

  // Navigation history (issue #41): a jump of more lines than `NEAR_LINES` that the user did
  // not type (go to definition in the file, go to line or symbol, a click far away) records
  // the place it left. Edits, undo and paste move the cursor too, but are not jumps.
  let last: { tabId: string; place: Place } | null = null;
  editor.onDidChangeCursorPosition((e) => {
    if (!current) return;
    const place = { path: current.path, line: e.position.lineNumber, column: e.position.column };
    const jump =
      e.source !== 'keyboard' &&
      (e.reason === monaco.editor.CursorChangeReason.Explicit ||
        e.reason === monaco.editor.CursorChangeReason.NotSet);
    if (
      jump &&
      last?.tabId === current.tabId &&
      last.place.path === place.path &&
      Math.abs(last.place.line - place.line) >= NEAR_LINES
    )
      recordJump(current.tabId, last.place);
    last = { tabId: current.tabId, place };
  });

  // Visible lines, tokenised first by the TextMate worker (textmate.ts), at most once a frame.
  let viewportFrame = 0;
  const sendViewport = () => {
    viewportFrame = 0;
    const model = editor.getModel();
    const ranges = editor.getVisibleRanges();
    if (!model || !ranges.length) return;
    setViewport(model, ranges[0].startLineNumber, ranges[ranges.length - 1].endLineNumber);
  };
  const scheduleViewport = () => {
    if (!viewportFrame) viewportFrame = requestAnimationFrame(sendViewport);
  };
  editor.onDidScrollChange(scheduleViewport);
  editor.onDidLayoutChange(scheduleViewport);

  // Lines ↔ scroll position: `getTopForLineNumber` takes folded regions and view zones into
  // account, so a binary search on it is exact where `scrollTop / lineHeight` is not.
  const lineCount = () => editor.getModel()?.getLineCount() ?? 0;
  const lineAtTop = () => {
    const count = lineCount();
    if (!count) return 0;
    const top = editor.getScrollTop();
    let low = 1;
    let high = count;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (editor.getTopForLineNumber(mid) <= top) low = mid;
      else high = mid - 1;
    }
    const start = editor.getTopForLineNumber(low);
    const end = low < count ? editor.getTopForLineNumber(low + 1) : start + 1;
    return low - 1 + Math.min(1, Math.max(0, (top - start) / Math.max(1, end - start)));
  };

  return {
    show(tabId, path) {
      const entry = entries.get(keyOf(tabId, path));
      if (!entry || entry === current) return;
      if (current && !current.model.isDisposed()) current.viewState = editor.saveViewState();
      current = entry;
      // Another document: its first cursor position is not a jump (opening records it).
      last = null;
      const lsp =
        !entry.info.tooLarge &&
        (LSP_LANGUAGES.has(entry.info.language.id) || isServed(entry.model));
      editor.updateOptions({
        readOnly: entry.info.tooLarge,
        ariaLabel: path.split('/').pop() ?? path,
        quickSuggestions: lsp ? { other: 'on', comments: 'off', strings: 'off' } : false,
      });
      editor.setModel(entry.model);
      if (entry.viewState) editor.restoreViewState(entry.viewState);
      schedule();
      scheduleViewport();
    },
    focus: () => editor.focus(),
    reveal(line, column, length = 0) {
      editor.setSelection({
        startLineNumber: line,
        startColumn: column,
        endLineNumber: line,
        endColumn: column + length,
      });
      editor.revealRangeInCenterIfOutsideViewport({
        startLineNumber: line,
        startColumn: column,
        endLineNumber: line,
        endColumn: column + length,
      });
    },
    setOptions(next) {
      editor.updateOptions({
        fontFamily: next.fontFamily,
        fontSize: next.fontSize,
        smoothScrolling: next.animations,
        cursorSmoothCaretAnimation: next.animations ? 'explicit' : 'off',
      });
    },
    onScroll(listener) {
      const subscription = editor.onDidScrollChange((e) => {
        if (e.scrollTopChanged) listener(lineAtTop());
      });
      return () => subscription.dispose();
    },
    scrollToLine(line) {
      const count = lineCount();
      if (!count) return;
      const whole = Math.min(count, Math.max(1, Math.floor(line) + 1));
      const start = editor.getTopForLineNumber(whole);
      const end = whole < count ? editor.getTopForLineNumber(whole + 1) : start;
      editor.setScrollTop(
        start + (end - start) * Math.max(0, line + 1 - whole),
        monaco.editor.ScrollType.Immediate,
      );
    },
    topLine: lineAtTop,
    rename: () => void renameAt(editor),
    findReferences: () => void editor.getAction('editor.action.referenceSearch.trigger')?.run(),
    dispose() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(viewportFrame);
      if (current && !current.model.isDisposed()) current.viewState = editor.saveViewState();
      editor.dispose();
      useCursorStatus.setState({ status: null });
    },
  };
}

const THEME_NAME = 'baku';

/**
 * (Re)builds the Monaco theme from the CSS variables of the palette applied on `<html>`
 * (hooks/useTheme.ts). Called when the theme or the accent changes.
 */
export function applyTheme(kind: 'dark' | 'light', highContrast: boolean) {
  const style = getComputedStyle(document.documentElement);
  const base: ThemeBase = highContrast
    ? kind === 'dark'
      ? 'hc-black'
      : 'hc-light'
    : kind === 'dark'
      ? 'vs-dark'
      : 'vs';
  monaco.editor.defineTheme(
    THEME_NAME,
    buildTheme((name) => style.getPropertyValue(name), base),
  );
  monaco.editor.setTheme(THEME_NAME);
}

/** Code font of the settings, as applied on `<html>` (`--font-code`). */
export const codeFontFamily = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--font-code').trim() || 'monospace';

/** Measures the fonts again once a web font is loaded (wrong cursor positions otherwise). */
export function remeasureFonts() {
  monaco.editor.remeasureFonts();
}

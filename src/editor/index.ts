// Editor facade (ADR 0001): the rest of the UI never imports Monaco, only this module, and only
// through a lazy chunk (components/editor/EditorArea.tsx). It owns the Monaco models (one per
// open document and main tab), their saved state, and the editor views.
//
// The open documents themselves are listed in the editors store (store/editors.ts): this module
// follows it, and disposes the model of a document as soon as the store no longer lists it.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { diskChangeAction, hashText, minimalEdit, touches } from '../lib/fsChanges';
import { parseGitSide } from '../lib/git/revisions';
import { onDisk } from '../lib/locations';
import { decompiledPath, isDecompiled, type DocumentOrigin } from '../lib/decompiled';
import { isNote } from '../lib/notes/documents';
import type { EditorConfigProps } from '../lib/editorconfig';
import {
  indentationEdits,
  type IndentGuides,
  type TextRules,
  type WhitespaceMode,
} from '../lib/textRules';
import type { TextEncoding } from '../lib/types';
import { NEAR_LINES, type Place } from '../lib/navigationHistory';
import {
  setTextFormat,
  setTextFormatPort,
  useCursorStatus,
  useEditors,
  type TextFormatStatus,
} from '../store/editors';
import { useSettings, type InlayHints, type MinimapSettings } from '../store/settings';
import { recordJump } from '../store/navigationHistory';
import { recordVersion } from '../store/localHistory';
import { setDocumentPort } from '../store/documents';
import { saveSoon, setViewStatePort, takeViewState } from '../store/editorSession';
import { languageOverride, useLanguageOverrides } from '../store/languageOverrides';
import { absolutePath } from '../lib/editorActions';
import { onFilesChanged } from '../store/fsWatch';
import {
  detectLanguage,
  languageById,
  languageOfFence,
  PLAIN_TEXT,
  type LanguageDef,
} from './languages';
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
// The French texts of the typing aids, loaded with the editor (i18n/editorTexts.ts).
import '../i18n/editorTexts';
// Code actions and formatting (issue #50): providers registered with the bridge's.
import './codeActions';
// "Show class diagram" and "Show usages diagram" in the editor menu (issue #54).
import './diagrams';
// Developer toolbox in the editor: GUID suggestions, colour swatches, context menu.
import './devTools';
// Regular expressions in the code: explained, checked, completed, tested.
import './regex';
// Configuration keys of appsettings*.json in the C# code: completion, values, definition.
import './config';
// Package versions in project files and package.json: updates, advisories, completion.
import './packages';
// Typing aids: connection strings, cron expressions, date and number formats, translation
// keys, and the values (timestamps, JWT, GUID, Base64) explained on hover.
import './connectionStrings';
import './cron';
import './formats';
import './translations';
import './values';
import { applySaveRules, formatBeforeSave } from './formatting';
// Whitespace, indentation and `.editorconfig` (issue #63).
import { editorConfigOf, onEditorConfigChange, rulesOf } from './textRules';
import './whitespace';
import { installDebugGutter, setDebuggable } from './debug';
import { installTestLenses } from './tests';
import { installCoverage } from './coverage';
import { installGit } from './git';
// Plugins: findings as markers, decorations, comment threads, editor patterns (issue #53).
import './plugins';
// Live templates of the design patterns: `singleton`, `strategy`… (issue #55).
import './snippets';
// The AI chat's side of the editor (issue #58): selection, edits, diff editor.
import './ai';
// Structural outlines of JSON and XML documents (Outline panel, issue #70).
import './outline';
// C# scratches and SQL queries: kernel services and Ctrl+Enter (editor/scratch.ts).
import './scratch';
// Notes: read, written after each pause, language detected, JSON / XML formatted.
import {
  closeNote,
  formatNoteModel,
  noteLanguage,
  publishNoteLanguage,
  readNote,
  watchNote,
} from './notes';
export { useNoteLanguages } from './notes';
export { createCompareView } from './compare';
export type { CompareOptions, CompareState, CompareView } from './compare';
// AngularJS (1.x) navigation in templates and scripts (editor/angularjs.ts).
import './angularjs';
// Sass and Less imports: Go to definition on @use / @forward / @import (editor/styles.ts).
import './styles';
// T4 text templates: directives, snippets, problems (editor/t4.ts).
import './t4';
// React snippets in .tsx / .jsx (editor/reactSnippets.ts).
import './reactSnippets';
// Markdown: lists, tables, pasted images, link completion, diagnostics (issue #74).
import { installMarkdownEditing } from './markdown';
import { setCompareSource } from './compare';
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
  /**
   * A document of an assembly (`decompiled:` location, issue #78): where its text comes from.
   * Read-only, never saved.
   */
  origin?: DocumentOrigin;
}

/** The document cannot be edited: too large, or a document of an assembly. */
const isReadOnly = (info: DocumentInfo) => info.tooLarge || !!info.origin;

/** Reads a document: a file of the workspace, a document of an assembly (issue #78), a note. */
async function readDocument(root: string, path: string) {
  if (isNote(path))
    return { text: await readNote(path), tooLarge: false, encoding: undefined, origin: undefined };
  if (!isDecompiled(path)) return backend.readFile(...onDisk(root, path));
  const { text, origin } = await backend.decompiled.read(decompiledPath(path));
  return { text, origin, tooLarge: false, encoding: undefined };
}

/** Indentation options of a model. */
interface Indent {
  insertSpaces: boolean;
  tabSize: number;
  indentSize: number;
}

interface Entry {
  tabId: string;
  /** Root of the workspace of the tab (the document is read and saved there). */
  root: string;
  path: string;
  model: monaco.editor.ITextModel;
  info: DocumentInfo;
  /** `getAlternativeVersionId()` at the last save: undo back to it is "not modified". */
  savedVersion: number;
  dirty: boolean;
  viewState: monaco.editor.ICodeEditorViewState | null;
  /** First line of the text when opened (shebang: the detected language). */
  firstLine: string;
  /** Fingerprint of the text last read from or written to the disk (`hashText`). */
  diskHash: number;
  /** Fingerprint of the disk text that raised the "changed on disk" notice. */
  pendingHash?: number;
  /** Incremented on each check against the disk: an older read finishing late is dropped. */
  diskCheck: number;
  /** The text is being replaced by the disk's: not an edit of the user. */
  syncing: boolean;
  /** `.editorconfig` properties, once read (until then, the settings alone). */
  config: EditorConfigProps;
  /** Indentation, line ends and save rules in force (settings, language, `.editorconfig`). */
  rules: TextRules;
  /** Indentation chosen in the status bar or detected on demand: kept until the document closes. */
  manual?: { indent: Indent; detected: boolean };
  /** A note: stops following it (written after each pause, language detected again). */
  unwatch?: () => void;
}

const entries = new Map<string, Entry>();
const loading = new Map<string, Promise<Entry>>();
const keyOf = (tabId: string, path: string) => `${tabId}\n${path}`;

/** Comparisons (compare.ts) told when a document is opened, and before it is closed. */
const openedListeners = new Set<(tabId: string, path: string) => void>();
const closingListeners = new Set<(tabId: string, path: string) => void>();
const listen = <T>(set: Set<T>, listener: T) => {
  set.add(listener);
  return () => void set.delete(listener);
};

/**
 * Language of a file: chosen by hand for it or its extension (issue #71), else detected. A
 * note's from its whole text (`text`), having no name.
 */
function languageOf(root: string, path: string, firstLine: string, text?: string): LanguageDef {
  if (isNote(path)) return noteLanguage(path, text ?? firstLine);
  const chosen = languageOverride(useLanguageOverrides.getState(), absolutePath(root, path));
  return chosen ? languageById(chosen) : detectLanguage(path, firstLine);
}

/** Views to tell when a document's language changes (status bar, suggestions). */
const languageListeners = new Set<(entry: Entry) => void>();

/** Changes the language of a loaded document: highlighting, rules, language server. */
function setLanguage(entry: Entry, language: LanguageDef) {
  if (entry.model.isDisposed() || entry.info.language.id === language.id) return;
  detachDocument(entry.model);
  for (const owner of ['lsp', 'lsp-angular']) monaco.editor.setModelMarkers(entry.model, owner, []);
  monaco.editor.setModelLanguage(entry.model, language.id);
  entry.info.language = language;
  applyRules(entry);
  if (entry.unwatch) publishNoteLanguage(entry.tabId, entry.path, language.id);
  else void attachDocument(entry.tabId, entry.root, entry.path, entry.model);
  languageListeners.forEach((listener) => listener(entry));
}

// A language chosen in the status bar or the palette: the open documents follow at once.
useLanguageOverrides.subscribe(() => {
  for (const entry of entries.values())
    if (!entry.info.tooLarge)
      setLanguage(
        entry,
        languageOf(entry.root, entry.path, entry.firstLine, entry.model.getValue()),
      );
});

/** Language of a loaded document (`undefined`: not loaded), for the language picker. */
export const documentLanguage = (tabId: string, path: string) =>
  entries.get(keyOf(tabId, path))?.info.language;

/** Views alive, to collect the view state of the documents they show. */
const liveViews = new Set<() => void>();

// View states of the loaded documents, saved with the open editors (store/editorSession.ts).
setViewStatePort({
  collect(tabId) {
    liveViews.forEach((flush) => flush());
    const out: Record<string, unknown> = {};
    for (const entry of entries.values())
      if (entry.tabId === tabId && entry.viewState) out[entry.path] = entry.viewState;
    return out;
  },
});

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
      const file = await readDocument(root, path);
      const origin = 'origin' in file ? file.origin : undefined;
      const tooLarge = !!file.tooLarge;
      const firstLine = file.text.slice(0, file.text.indexOf('\n') >>> 0);
      const language = tooLarge ? PLAIN_TEXT : languageOf(root, path, firstLine, file.text);
      // A URI per tab and path: the same file in two main tabs gets two models.
      const uri = monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` });
      // A file shown in a references peek before being opened: its read-only model goes.
      releasePeekModel(uri);
      const model = monaco.editor.createModel(file.text, language.id, uri);
      ignoreSemanticTokenChanges(model);
      const entry: Entry = {
        tabId,
        root,
        path,
        model,
        info: { language, tooLarge, encoding: file.encoding, size: file.text.length, origin },
        savedVersion: model.getAlternativeVersionId(),
        dirty: false,
        // Cursor and scroll of the last session (open editors restored, issue #71).
        viewState: (takeViewState(tabId, path) as monaco.editor.ICodeEditorViewState) ?? null,
        firstLine,
        diskHash: hashText(file.text),
        diskCheck: 0,
        syncing: false,
        config: {},
        rules: rulesOf(language.id, {}),
      };
      // Only a change of the "modified" flag reaches the store, never every keystroke.
      model.onDidChangeContent(() => {
        // A note is written by itself (editor/notes.ts): never "modified".
        if (entry.syncing || entry.unwatch) return;
        const dirty = model.getAlternativeVersionId() !== entry.savedVersion;
        if (dirty === entry.dirty) return;
        entry.dirty = dirty;
        useEditors.getState().setDirty(tabId, path, dirty);
      });
      entries.set(key, entry);
      openedListeners.forEach((listener) => listener(tabId, path));
      if (isNote(path)) publishNoteLanguage(tabId, path, language.id);
      if (isNote(path))
        entry.unwatch = watchNote({
          path,
          model,
          setLanguage: (language) => setLanguage(entry, language),
          language: () => entry.info.language,
        });
      applyRules(entry);
      // The tab of a document of an assembly shows where it comes from (its badge).
      if (origin?.kind) useEditors.getState().setOrigin(tabId, path, origin.kind);
      // Decompiled code the debugger stops in: a source of generated symbols (ADR 0015).
      if (origin) setDebuggable(tabId, path, !!origin.debuggable);
      // `.editorconfig` read (once per folder) without holding the opening back; none outside
      // the workspace.
      if (!origin && !entry.unwatch)
        void editorConfigOf(root, path).then((config) => {
          if (entries.get(key) !== entry) return;
          entry.config = config;
          applyRules(entry);
        });
      // Language servers (lsp.ts: C#, TypeScript / JavaScript, Angular): started with the first
      // document of their tab.
      // A note has no project: no language server.
      if (!tooLarge && !entry.unwatch) void attachDocument(tabId, root, path, model);
      return entry;
    })().finally(() => loading.delete(key));
    loading.set(key, pending);
  }
  return pending.then((entry) => entry.info);
}

/**
 * Saves a document, in `encoding` when given (else the `charset` of `.editorconfig`, else the
 * file's own); rejects with the engine error (the caller notifies).
 */
export async function saveDocument(
  tabId: string,
  root: string,
  path: string,
  encoding?: TextEncoding,
): Promise<void> {
  const entry = entries.get(keyOf(tabId, path));
  if (!entry || isReadOnly(entry.info)) return;
  // A note is written by itself; saving it elsewhere is "Save as" (EditorArea).
  if (entry.unwatch) return;
  await formatBeforeSave(entry.model);
  if (entry.model.isDisposed()) return;
  // Whitespace rules (issue #63), after the formatting, in the same undo step for each.
  applySaveRules(entry.model, entry.rules);
  const version = entry.model.getAlternativeVersionId();
  const text = entry.model.getValue();
  const wanted = encoding ?? entry.rules.encoding;
  const convert = wanted && wanted !== entry.info.encoding ? wanted : undefined;
  // Local history: this version (and, the first time, the disk's) before it is written.
  await recordVersion(tabId, root, path, text);
  await backend.writeFile(...onDisk(root, path), text, convert);
  if (convert) entry.info.encoding = convert;
  entry.savedVersion = version;
  // The watcher reports this save too: the disk then holds what the editor knows.
  entry.diskHash = hashText(text);
  entry.pendingHash = undefined;
  useEditors.getState().setDiskChanged(tabId, path, false);
  const dirty = entry.model.getAlternativeVersionId() !== version;
  entry.dirty = dirty;
  useEditors.getState().setDirty(tabId, path, dirty);
  documentSaved(entry.model);
  formatChanged(entry);
  // Sass and Less sheets listed in a compilerconfig.json (Web Compiler): compiled on save.
  if (/\.(scss|sass|less)$|(^|\/)compilerconfig\.json$/i.test(path))
    void import('../store/styleCompile').then((m) => m.compileOnSave(tabId, root, path));
  // T4 templates: generated on save, as Visual Studio's custom tool (store/t4.ts).
  if (/\.tt$/i.test(path)) void import('../store/t4').then((m) => m.transformOnSave(tabId, path));
}

// ── Indentation, line ends and encoding (issue #63) ────────────────────────────────────────

const indentOf = (model: monaco.editor.ITextModel): Indent => {
  const { insertSpaces, tabSize, indentSize } = model.getOptions();
  return { insertSpaces, tabSize, indentSize };
};

/** Views to tell when a document's format changes (they publish the one they show). */
const formatListeners = new Set<(entry: Entry) => void>();
const formatChanged = (entry: Entry) => formatListeners.forEach((listener) => listener(entry));

/** Applies the rules of a document to its model: a chosen indentation first, else the rules. */
function applyRules(entry: Entry) {
  if (entry.model.isDisposed()) return;
  entry.rules = rulesOf(entry.info.language.id, entry.config);
  const { rules, model } = entry;
  if (entry.manual) model.updateOptions(entry.manual.indent);
  else if (rules.detect) model.detectIndentation(rules.insertSpaces, rules.tabSize);
  else
    model.updateOptions({
      insertSpaces: rules.insertSpaces,
      tabSize: rules.tabSize,
      indentSize: rules.indentSize,
    });
  formatChanged(entry);
}

/** What the status bar shows of a document. */
function formatOf(entry: Entry): TextFormatStatus {
  const indent = indentOf(entry.model);
  const encoding = entry.info.encoding ?? 'utf8';
  const { rules } = entry;
  return {
    tabId: entry.tabId,
    path: entry.path,
    ...indent,
    source: entry.manual
      ? entry.manual.detected
        ? 'detected'
        : 'manual'
      : rules.detect
        ? 'detected'
        : rules.source,
    eol: entry.model.getEOL() === '\r\n' ? 'crlf' : 'lf',
    encoding,
    saveEncoding: rules.encoding && rules.encoding !== encoding ? rules.encoding : undefined,
    eolFromConfig: rules.eol,
    readOnly: isReadOnly(entry.info),
  };
}

// The settings changed: the rules of every document again.
useSettings.subscribe((state, previous) => {
  if (
    state.indentation !== previous.indentation ||
    state.indentOverrides !== previous.indentOverrides
  )
    for (const entry of entries.values()) applyRules(entry);
});

// An `.editorconfig` of a root changed (file watcher): its documents read their properties again.
onEditorConfigChange((root) => {
  for (const [key, entry] of entries)
    if (entry.root === root)
      void editorConfigOf(root, entry.path).then((config) => {
        if (entries.get(key) !== entry) return;
        entry.config = config;
        applyRules(entry);
      });
});

const entryOf = (tabId: string, path: string) => {
  const entry = entries.get(keyOf(tabId, path));
  return entry && !entry.model.isDisposed() ? entry : undefined;
};

/**
 * Formats (indents) or minifies a loaded note in JSON or XML, as one undo step; a text that is
 * not well-formed is left as it is, the place of the problem passed to `reveal`.
 */
export function formatNoteDocument(
  tabId: string,
  path: string,
  minify: boolean,
  reveal: (line: number, column: number) => void,
): boolean {
  const entry = entryOf(tabId, path);
  if (!entry?.unwatch) return false;
  return formatNoteModel(entry.model, entry.info.language.id, minify, reveal);
}

/** Indentation chosen for a document (status bar, palette): kept until it is closed. */
function chooseIndent(entry: Entry, indent: Indent, detected = false) {
  entry.manual = { indent, detected };
  entry.model.updateOptions(indent);
  formatChanged(entry);
}

// Loaded documents for replace in files (issue #71): their text, and edits as one undo step.
setDocumentPort({
  text: (tabId, path) => documentText(tabId, path),
  edit(tabId, path, edits) {
    const entry = entryOf(tabId, path);
    if (!entry || entry.info.tooLarge) return null;
    const { model } = entry;
    model.pushStackElement();
    model.pushEditOperations(
      [],
      edits.map((e) => ({
        range: new monaco.Range(e.line, e.column, e.endLine, e.endColumn),
        text: e.text,
      })),
      () => null,
    );
    model.pushStackElement();
    const version = model.getAlternativeVersionId();
    return () => {
      if (model.isDisposed() || model.getAlternativeVersionId() !== version) return false;
      void model.undo();
      return true;
    };
  },
});

/** The status bar's actions on a loaded document (store/editors.ts). */
setTextFormatPort({
  indentUsing(tabId, path, insertSpaces, size) {
    const entry = entryOf(tabId, path);
    if (entry) chooseIndent(entry, { insertSpaces, tabSize: size, indentSize: size });
  },
  detectIndentation(tabId, path) {
    const entry = entryOf(tabId, path);
    if (!entry) return;
    entry.model.detectIndentation(entry.rules.insertSpaces, entry.rules.tabSize);
    chooseIndent(entry, indentOf(entry.model), true);
  },
  convertIndentation(tabId, path, toSpaces) {
    const entry = entryOf(tabId, path);
    if (!entry || entry.info.tooLarge) return;
    const { model } = entry;
    const indent = indentOf(model);
    const edits = indentationEdits(model.getLinesContent(), toSpaces, indent.tabSize);
    if (edits.length) {
      model.pushStackElement();
      model.pushEditOperations(
        [],
        edits.map((e) => ({
          range: new monaco.Range(e.line, e.startColumn, e.line, e.endColumn),
          text: e.text,
        })),
        () => null,
      );
      model.pushStackElement();
    }
    chooseIndent(entry, { ...indent, insertSpaces: toSpaces });
  },
  setEol(tabId, path, eol) {
    const entry = entryOf(tabId, path);
    if (!entry || entry.info.tooLarge) return;
    const { model } = entry;
    if (model.getEOL() === (eol === 'crlf' ? '\r\n' : '\n')) return;
    model.pushStackElement();
    model.pushEOL(
      eol === 'crlf' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF,
    );
    model.pushStackElement();
    formatChanged(entry);
  },
  async saveWithEncoding(tabId, path, encoding) {
    const entry = entryOf(tabId, path);
    if (entry) await saveDocument(tabId, entry.root, path, encoding);
  },
});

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
      closingListeners.forEach((listener) => listener(entry.tabId, entry.path));
      if (entry.unwatch) {
        entry.unwatch();
        closeNote(entry.path, entry.model.getValue());
        publishNoteLanguage(entry.tabId, entry.path, null);
      }
      detachDocument(entry.model);
      entry.model.dispose();
      entries.delete(key);
    }
  }
});

// The documents compared in a `compare:` tab (compare.ts): live models of the open ones, the
// disk's text of the others, in the language they would open in.
setCompareSource({
  live(tabId, path) {
    const entry = entries.get(keyOf(tabId, path));
    return entry && !entry.model.isDisposed()
      ? { model: entry.model, readOnly: isReadOnly(entry.info) }
      : null;
  },
  async read(root, path) {
    // A file at a Git revision (the history of a file, "compare with HEAD"): read by the engine.
    const revision = parseGitSide(path);
    if (revision) {
      const [dir] = onDisk(root, revision.location);
      const text = (await backend.git.fileAt(dir, revision.revision, revision.path)) ?? '';
      const first = text.slice(0, text.indexOf('\n') >>> 0);
      return { text, language: languageOf(root, revision.location, first, text).id };
    }
    const file = await readDocument(root, path);
    if (file.tooLarge) throw new Error(t('compare.tooLarge'));
    const firstLine = file.text.slice(0, file.text.indexOf('\n') >>> 0);
    return { text: file.text, language: languageOf(root, path, firstLine, file.text).id };
  },
  onOpened: (listener) => listen(openedListeners, listener),
  onClosing: (listener) => listen(closingListeners, listener),
});

/** Appearance options that follow the settings of Baku. */
export interface ViewOptions {
  fontFamily: string;
  fontSize: number;
  /** Smooth scrolling and cursor animation (off when animations are reduced). */
  animations: boolean;
  /** Hidden symbols (issue #63): whitespace, control and invisible characters, guides, rulers. */
  whitespace: WhitespaceMode;
  invisibleCharacters: boolean;
  indentGuides: IndentGuides;
  rulers: readonly number[];
  /** Minimap (issue #71): shown, side and size. */
  minimap: MinimapSettings;
  /** Inlay hints of the language servers: always, while Ctrl+Alt is held, or never. */
  inlayHints: InlayHints;
  /** Code lenses: references above types and members, tests. */
  codeLens: boolean;
}

const INLAY_MODES = { on: 'on', pressed: 'offUnlessPressed', off: 'off' } as const;

/** Monaco options of the hidden symbols. */
const symbolOptions = (
  options: ViewOptions,
): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions => ({
  renderWhitespace: options.whitespace,
  renderControlCharacters: options.invisibleCharacters,
  // Zero-width and no-break spaces, among others, in strings too (where pasted text lands);
  // look-alike letters stay marked either way.
  unicodeHighlight: {
    invisibleCharacters: options.invisibleCharacters,
    ambiguousCharacters: true,
    includeStrings: true,
  },
  guides: {
    indentation: options.indentGuides !== 'off',
    highlightActiveIndentation: options.indentGuides !== 'off',
    // Plain: the active pair only, as before; coloured: every pair by its colour.
    bracketPairs:
      options.indentGuides === 'brackets'
        ? true
        : options.indentGuides === 'plain'
          ? 'active'
          : false,
  },
  rulers: [...options.rulers],
  inlayHints: { enabled: INLAY_MODES[options.inlayHints] },
  codeLens: options.codeLens,
  minimap: {
    enabled: options.minimap.enabled,
    side: options.minimap.side,
    size: options.minimap.size,
    renderCharacters: false,
    maxColumn: 100,
  },
});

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
  /** Runs an editor action of Monaco on the shown document (re-indent, issue #63). */
  runAction(id: string): void;
  dispose(): void;
}

/** Suggestions as you type: only for a document a language server serves. */
const suggestionsOf = (entry: Entry): monaco.editor.IEditorOptions['quickSuggestions'] =>
  !entry.info.tooLarge && (LSP_LANGUAGES.has(entry.info.language.id) || isServed(entry.model))
    ? { other: 'on', comments: 'off', strings: 'off' }
    : false;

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
    stickyScroll: { enabled: true },
    bracketPairColorization: { enabled: true },
    ...symbolOptions(options),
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
  // Lines changed against HEAD, blame of the line (git.ts, issue #75).
  installGit(editor);
  // Coverage of the last run with coverage: bands and line tints (coverage.ts, issue #77).
  installCoverage(editor);
  // "Run | Debug" over the tests (tests.ts, issue #45).
  installTestLenses();
  installMarkdownEditing(editor);
  let current: Entry | undefined;
  // This view's own cursor and scroll per document (two groups showing a file keep theirs);
  // `entry.viewState` is the last one of any view, and the restored one at first.
  const own = new WeakMap<Entry, monaco.editor.ICodeEditorViewState>();
  const keepState = () => {
    if (!current || current.model.isDisposed()) return;
    const state = editor.saveViewState();
    if (!state) return;
    own.set(current, state);
    current.viewState = state;
  };
  liveViews.add(keepState);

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
        readOnly: isReadOnly(current.info),
      },
    });
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };
  editor.onDidChangeCursorSelection(() => {
    schedule();
    // The cursor of the open editors, saved after a pause (store/editorSession.ts).
    saveSoon();
  });
  editor.onDidScrollChange((e) => e.scrollTopChanged && saveSoon());

  // Status bar: indentation, line ends and encoding of the shown document (issue #63), when it
  // is shown and when they change (never on a keystroke).
  const publishFormat = (entry: Entry | undefined = current) => {
    if (entry && entry === current && !entry.model.isDisposed())
      setTextFormat(entry.tabId, formatOf(entry));
  };
  formatListeners.add(publishFormat);
  editor.onDidChangeModelOptions(() => publishFormat());
  // Editor groups (issue #71): the focused view publishes its document to the status bar.
  editor.onDidFocusEditorText(() => {
    publishFormat();
    schedule();
  });
  // Its document's language changed (status bar, palette): suggestions and status follow.
  const onLanguage = (entry: Entry) => {
    if (entry !== current) return;
    editor.updateOptions({ quickSuggestions: suggestionsOf(entry) });
    schedule();
  };
  languageListeners.add(onLanguage);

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
      keepState();
      current = entry;
      // Another document: its first cursor position is not a jump (opening records it).
      last = null;
      editor.updateOptions({
        readOnly: isReadOnly(entry.info),
        ariaLabel: path.split('/').pop() ?? path,
        quickSuggestions: suggestionsOf(entry),
      });
      editor.setModel(entry.model);
      const state = own.get(entry) ?? entry.viewState;
      if (state) editor.restoreViewState(state);
      publishFormat();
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
        ...symbolOptions(next),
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
    runAction: (id) => void editor.getAction(id)?.run(),
    dispose() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(viewportFrame);
      keepState();
      liveViews.delete(keepState);
      languageListeners.delete(onLanguage);
      formatListeners.delete(publishFormat);
      if (current) setTextFormat(current.tabId, null);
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

// LSP bridge (ADR 0001): Monaco providers backed by the language servers of the Rust core
// (`baku_core::lsp`), never by `monaco-languageclient`. Loaded with the editor (never on the
// start-up path); the facade (index.ts) attaches the documents of the languages listed in
// `LSP_LANGUAGES`.
//
// - Documents: `didOpen` when attached (the server starts on the first one of its tab),
//   changes sent incrementally, batched per animation frame, one call after the other;
//   `didClose` when the document closes. A server that restarts (crash, "Restart") gets its
//   documents again with their current text.
// - Requests carry the version of the document they were made on, so the engine never answers
//   on an older text; Monaco's cancellation becomes `$/cancelRequest`.
// - Diagnostics (pulled by the engine after each change) become markers; semantic tokens are
//   mapped onto Baku's token types (semantic.ts) so that they take the palette's colours.
// - Attached folders (issue #38): the server runs in the main root of the tab; a document of
//   an attached folder (`@<id>/…`) is sent by its absolute path (`serverPath`), and absolute
//   paths of the answers and diagnostics come back as locations (`fromServerPath`).
// - TypeScript (issue #27): one server for the TypeScript and JavaScript languages of Monaco
//   (`.component.ts` files included), per TypeScript root: the main root, and each attached
//   folder with its own `tsconfig.json`, `jsconfig.json` or `package.json` (server key
//   `typescript@<id>`, paths relative to the folder: `fromServerKeyPath`).
// - Angular (issue #51, angular.ts): the server of the templates of an Angular project, and the
//   companion of its `.ts` files, whose answers are merged with TypeScript's (`companions`).
// - HTML, CSS / SCSS / Less and JSON (issue #72): VS Code's servers (vscode-langservers-
//   extracted), one each per tab in the main root; JSON schemas from the SchemaStore.
// - Documents of assemblies (issue #78, lib/decompiled.ts): Roslyn's answers in its
//   `MetadataAsSource` folder become `decompiled:` locations, opened read-only (after a notice
//   on first use) and attached to the C# server by their absolute path; their diagnostics are
//   not shown.
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import { decompiledPath, isDecompiled } from '../lib/decompiled';
import { t } from '../i18n';
import { useLanguages } from '../store/languages';
import {
  attachedFolderOf,
  folderServerKey,
  fromServerKeyPath,
  onDisk,
  serverLanguage,
  serverPath,
} from '../lib/locations';
import { openLocation } from '../lib/navigation';
import type { SymbolEntry } from '../lib/quickOpen';
import { setEditorBridge } from '../lib/symbols';
import { setPortFactory, type LspPort } from '../lib/diagrams/lspPort';
import type { LspEvent } from '../lib/types';
import { useEditors } from '../store/editors';
import { onOutlineWanted, outlineWanted, useOutline } from '../store/outline';
import { useGit } from '../store/git';
import { useSettings } from '../store/settings';
import { useWorkspace } from '../store/workspace';
import {
  type DocSymbol,
  completionItems,
  isRelative,
  outlineOf,
  resolveInto,
  toCompletionItem,
  toMarkdown,
  toMarker,
  toPlaces,
  toPosition,
  toRange,
  toInlayHints,
  lensAction,
  toCodeLenses,
  toSignatureHelp,
  symbolLinesAt,
  toSymbols,
  toTextChanges,
  type CompletionItem,
  type LspDiagnostic,
  type Place,
} from './lspConvert';
import {
  ANGULAR_TRIGGERS,
  angularRole,
  inAngularProject,
  markCompanion,
  mergeAnswers,
  routeFor,
  unmarked,
  withoutDuplicates,
} from './angular';
import { openShadowSources, reopenFromDisk, sketchRoute } from './arduino';
import { gitLensesWanted, gitLensOf } from './git';
import { detectLanguage } from './languages';
import { monaco } from './monaco';
import { applyTokenEdits, BAKU_LEGEND, mapTokens, type ServerLegend } from './semantic';

/** Language servers, and what their providers need before they run. */
const SERVERS: Record<
  string,
  {
    completion: string[];
    signature: string[];
    retrigger: string[];
    /** One server per attached folder that has one of these files at its root. */
    projectFiles?: string[];
  }
> = {
  // Roslyn's trigger characters (its `initialize` answer), without `\`.
  csharp: {
    completion: ['.', '<', '"', ':', '#', '>', '~', ' ', '(', '[', '{'],
    signature: ['(', ',', '[', '<', '{'],
    retrigger: [')', ']', '>', '}'],
  },
  // typescript-language-server's (its `initialize` answer).
  typescript: {
    completion: ['.', '"', "'", '/', '@', '<'],
    signature: ['(', ',', '<'],
    retrigger: [')'],
    projectFiles: ['tsconfig.json', 'jsconfig.json', 'package.json'],
  },
  // Rooted like TypeScript's: both answer with paths relative to the same root (merging).
  angular: {
    ...ANGULAR_TRIGGERS,
    projectFiles: ['tsconfig.json', 'jsconfig.json', 'package.json'],
  },
  // vscode-langservers-extracted (issue #72): their `initialize` answers (4.10.0).
  html: { completion: ['.', ':', '<', '"', '=', '/'], signature: ['('], retrigger: [] },
  css: { completion: ['/', '-', ':'], signature: [], retrigger: [] },
  json: { completion: ['"', ':'], signature: [], retrigger: [] },
  // Rust and C/C++ (ADR 0021): rust-analyzer's and clangd's `initialize` answers.
  rust: { completion: [':', '.', "'", '('], signature: ['(', ',', '<'], retrigger: [')'] },
  cpp: {
    completion: ['.', '<', '>', ':', '"', '/', '*'],
    signature: ['(', ',', '<', '{'],
    retrigger: [')'],
  },
  // Arduino sketches (E-M3): arduino-language-server forwards clangd's (Arduino's 14.0 build).
  arduino: {
    completion: ['.', '<', '>', ':', '"', '/', '*'],
    signature: ['(', ',', '<', '{'],
    retrigger: [')'],
  },
};

/** Monaco language → its server. */
const SERVER_OF: Record<string, string> = {
  csharp: 'csharp',
  typescript: 'typescript',
  // Angular components: TypeScript for the server (templates are not in scope, issue #27).
  'angular-ts': 'typescript',
  typescriptreact: 'typescript',
  javascript: 'typescript',
  javascriptreact: 'typescript',
  // HTML (outside an Angular project), style sheets and JSON (issue #72).
  html: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  json: 'json',
  jsonc: 'json',
  // Rust and C/C++ (ADR 0021); the C and C++ sources of a sketch go to its Arduino server.
  rust: 'rust',
  c: 'cpp',
  cpp: 'cpp',
  // Arduino sketches (E-M3, arduino.ts): one arduino-language-server per sketch folder.
  arduino: 'arduino',
};

export const LSP_LANGUAGES: ReadonlySet<string> = new Set(Object.keys(SERVER_OF));

export interface Doc {
  tabId: string;
  /** Main root of the tab. */
  root: string;
  /** Location of the document (`src/A.cs`, `@<id>/…` in an attached folder). */
  path: string;
  /** Root of its server: the main root, or the attached folder of a `<language>@<id>` key. */
  serverRoot: string;
  /** Its path for the engine: relative to `serverRoot`, or absolute in an attached folder. */
  server: string;
  /** Key of its server (`csharp`, `typescript`, `typescript@<id>`), the engine's `language`. */
  language: string;
  model: monaco.editor.ITextModel;
  /** `didOpen` answered: changes may be sent. */
  opened: boolean;
  /** Version of the text the server has. */
  sent: number;
  pending: ReturnType<typeof toTextChanges>;
  frame: number;
  /** Calls of this document, one after the other. */
  chain: Promise<unknown>;
  outlineTimer: number;
  listeners: monaco.IDisposable[];
}

/** Attached documents, by model URI. */
const docs = new Map<string, Doc>();
/** The same documents in a second server (Angular, beside TypeScript), by model URI. */
const companions = new Map<string, Doc>();
/** Every attachment of the documents (both maps). */
const allDocs = () => [...docs.values(), ...companions.values()];
/** Diagnostics received for documents not (yet) loaded, by `tab\npath\nmarker owner`. */
const pendingMarkers = new Map<string, LspDiagnostic[]>();
/** Server capabilities by `tab\nlanguage` (semantic tokens legend). */
const capabilities = new Map<string, Promise<Record<string, unknown> | null>>();
/** Last semantic tokens of the server (its legend, before mapping), by model URI. */
const lastTokens = new Map<string, { resultId: string; data: number[] }>();
let nextRequest = 1;

const docKey = (tabId: string, path: string) => `${tabId}\n${path}`;
export const uriOf = (tabId: string, path: string) =>
  monaco.Uri.from({ scheme: 'baku', authority: tabId, path: `/${path}` });

export function docOf(model: monaco.editor.ITextModel): Doc | undefined {
  return docs.get(model.uri.toString());
}

/** Workspace of a tab: its root folder and what it opened (folder, solution or project). */
function workspaceOf(tabId: string) {
  return useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace;
}

function open(doc: Doc) {
  const workspace = workspaceOf(doc.tabId);
  doc.opened = false;
  const version = doc.model.getVersionId();
  doc.chain = doc.chain
    .then(() =>
      backend.lspOpen(
        doc.tabId,
        doc.language,
        doc.serverRoot,
        workspace?.path ?? doc.root,
        doc.server,
        version,
        doc.model.getValue(),
      ),
    )
    .then(
      () => {
        if (doc.model.isDisposed() || !docs.has(doc.model.uri.toString())) return;
        doc.opened = true;
        doc.sent = version;
        doc.pending = [];
        // Edited while the server started: the changes were not sent, open again.
        if (doc.model.getVersionId() !== version) open(doc);
        else {
          scheduleOutline(doc, 0);
          // Monaco asked for the colours (and hints) before the server had the document: again.
          tokenRefresh.fire();
          inlayRefresh.fire();
          refreshLenses();
        }
      },
      // Failed (no .NET, download refused…): the status bar says why.
      () => {},
    );
}

/** Sends the changes of the frame (or before a request). */
function flush(doc: Doc) {
  cancelAnimationFrame(doc.frame);
  doc.frame = 0;
  if (!doc.pending.length) return;
  const changes = doc.pending;
  doc.pending = [];
  if (!doc.opened) return;
  const version = doc.model.getVersionId();
  doc.sent = version;
  doc.chain = doc.chain
    .then(() => backend.lspChange(doc.tabId, doc.language, doc.server, version, changes))
    .catch(() => {});
}

/** Attached folders with a project of their own, by language and folder path. */
const ownProjects = new Map<string, Promise<boolean>>();

/** The attached folder has one of `files` at its root (asked once). */
function hasOwnProject(language: string, folder: string, files: string[]) {
  const key = `${language}\n${folder}`;
  let found = ownProjects.get(key);
  if (!found) {
    found = backend
      .listFiles(folder, '', [], true)
      .then((entries) => entries.some((e) => !e.isDir && files.includes(e.name)))
      .catch(() => false);
    ownProjects.set(key, found);
  }
  return found;
}

/** Server of a document: its key, its root and the document's path for the engine. */
async function routeOf(root: string, path: string, server: string) {
  if (server === 'arduino') return sketchRoute(root, path);
  const folder = attachedFolderOf(path);
  const files = SERVERS[server].projectFiles;
  if (folder && files && (await hasOwnProject(server, folder.path, files)))
    return {
      language: folderServerKey(server, folder.id),
      serverRoot: folder.path,
      server: path.slice(folder.id.length + 2),
    };
  return { language: server, serverRoot: root, server: serverPath(path) };
}

/** Attaches a document of a main tab to the server of its language (no-op for others). */
export async function attachDocument(
  tabId: string,
  root: string,
  path: string,
  model: monaco.editor.ITextModel,
) {
  const language = model.getLanguageId();
  const angular = !!angularRole(language) && (await inAngularProject(root, path));
  // A template of an Angular project has the Angular server only; other HTML the HTML server.
  const server =
    angular && angularRole(language) === 'template'
      ? 'angular'
      : (SERVER_OF[language] ?? (angular ? 'angular' : undefined));
  if (!server || docs.has(model.uri.toString())) return;
  registerLanguage(language, server);
  // A C or C++ source of a sketch: its Arduino server (`.ino` files outside a sketch: none).
  const route =
    (server === 'cpp' ? await sketchRoute(root, path) : null) ??
    (await routeOf(root, path, server));
  if (!route) return;
  const companion = angular && server !== 'angular' ? await routeOf(root, path, 'angular') : null;
  // Closed meanwhile, or attached by a concurrent call.
  if (model.isDisposed() || docs.has(model.uri.toString())) return;
  const doc = newDoc(tabId, root, path, model, route);
  docs.set(model.uri.toString(), doc);
  for (const owner of ['lsp', 'lsp-angular']) {
    const markers = pendingMarkers.get(`${docKey(tabId, path)}\n${owner}`);
    if (markers) setMarkers(doc.model, markers, owner);
  }
  open(doc);
  if (serverLanguage(doc.language) === 'arduino') openShadows(doc);
  if (companion) {
    const second = newDoc(tabId, root, path, model, companion);
    companions.set(model.uri.toString(), second);
    open(second);
  }
}

/** A document's attachment to one server, sending its changes to it. */
function newDoc(
  tabId: string,
  root: string,
  path: string,
  model: monaco.editor.ITextModel,
  route: NonNullable<Awaited<ReturnType<typeof routeOf>>>,
): Doc {
  const doc: Doc = {
    tabId,
    root,
    path,
    ...route,
    model,
    opened: false,
    sent: 0,
    pending: [],
    frame: 0,
    chain: Promise.resolve(),
    outlineTimer: 0,
    listeners: [],
  };
  doc.listeners.push(
    model.onDidChangeContent((e) => {
      doc.pending.push(...toTextChanges(e.changes));
      if (!doc.frame) doc.frame = requestAnimationFrame(() => flush(doc));
      if (docs.get(model.uri.toString()) === doc) scheduleOutline(doc);
    }),
  );
  return doc;
}

/** Closes a document in its server (the model is about to be disposed). */
export function detachDocument(model: monaco.editor.ITextModel) {
  const companion = companions.get(model.uri.toString());
  if (companion) {
    companions.delete(model.uri.toString());
    cancelAnimationFrame(companion.frame);
    companion.listeners.forEach((l) => l.dispose());
    void companion.chain
      .then(() => backend.lspClose(companion.tabId, companion.language, companion.server))
      .catch(() => {});
  }
  const doc = docOf(model);
  if (!doc) return;
  docs.delete(model.uri.toString());
  lastTokens.delete(model.uri.toString());
  lspDiagnostics.delete(model.uri.toString());
  cancelAnimationFrame(doc.frame);
  clearTimeout(doc.outlineTimer);
  doc.listeners.forEach((l) => l.dispose());
  useOutline.getState().clear(doc.tabId, doc.path);
  for (const owner of ['lsp', 'lsp-angular']) {
    pendingMarkers.delete(`${docKey(doc.tabId, doc.path)}\n${owner}`);
    shown.delete(`${model.uri.toString()}\n${owner}`);
  }
  if (serverLanguage(doc.language) === 'arduino') {
    // Every source of a sketch stays open in its server (arduino.ts): back to the disk's text.
    const workspace = workspaceOf(doc.tabId)?.path ?? doc.root;
    void doc.chain.then(() =>
      reopenFromDisk(doc.tabId, doc.language, doc.serverRoot, workspace, doc.server),
    );
    return;
  }
  void doc.chain.then(() => backend.lspClose(doc.tabId, doc.language, doc.server)).catch(() => {});
}

/** Sketches whose other sources were opened from the disk, by `tab\nkey`. */
const shadowed = new Set<string>();

/** Opens the sources of the document's sketch that have no editor (once per server process). */
function openShadows(doc: Doc, again = false) {
  const key = `${doc.tabId}\n${doc.language}`;
  if (shadowed.has(key) && !again) return;
  shadowed.add(key);
  const workspace = workspaceOf(doc.tabId)?.path ?? doc.root;
  const attached = (path: string) =>
    allDocs().some(
      (d) => d.tabId === doc.tabId && d.language === doc.language && d.server === path,
    );
  // After the editor's own document: the server starts on it.
  void doc.chain.then(() =>
    openShadowSources(doc.tabId, doc.language, doc.serverRoot, workspace, attached),
  );
}

/** Tells the server that a document was saved. */
export function documentSaved(model: monaco.editor.ITextModel) {
  for (const doc of [docOf(model), companions.get(model.uri.toString())])
    if (doc?.opened) void backend.lspSaved(doc.tabId, doc.language, doc.server).catch(() => {});
}

/** The document has a language server (its language may have none elsewhere: `.html`). */
export const isServed = (model: monaco.editor.ITextModel) => docs.has(model.uri.toString());

/**
 * A request about a document, on the text the server has (pending changes sent first);
 * `null` when the server is not ready or the request failed or was cancelled.
 */
export async function request<T = unknown>(
  model: monaco.editor.ITextModel,
  method: string,
  params: Record<string, unknown>,
  token?: monaco.CancellationToken,
): Promise<T | null> {
  const doc = docOf(model);
  const companion = companions.get(model.uri.toString());
  if (!doc) return null;
  // A character only the other server knows (`(` in an inline template): not for this one.
  const triggers = SERVERS[serverLanguage(doc.language)].completion;
  const trigger = (params.context as { triggerCharacter?: string } | undefined)?.triggerCharacter;
  const primary = method !== 'textDocument/completion' || !trigger || triggers.includes(trigger);
  if (!companion?.opened) return primary ? ask<T>(doc, method, unmarked(params), token) : null;
  const route = routeFor(
    method,
    params,
    () => model.getValue(),
    (p) => model.getOffsetAt({ lineNumber: p.line + 1, column: p.character + 1 }),
    triggers,
  );
  const second = () =>
    route === 'primary'
      ? null
      : ask(companion, method, unmarked(params), token).then((a) => markCompanion(method, a));
  if (route === 'companion') return (await second()) as T | null;
  const [a, b] = await Promise.all([primary ? ask(doc, method, params, token) : null, second()]);
  return mergeAnswers(method, a, b) as T | null;
}

/** A request to one server of a document (`request`). */
async function ask<T = unknown>(
  doc: Doc,
  method: string,
  params: Record<string, unknown>,
  token?: monaco.CancellationToken,
): Promise<T | null> {
  if (!doc.opened) return null;
  flush(doc);
  // After the changes sent before it (the engine also waits for the version: two calls may
  // overtake each other on the way).
  await doc.chain;
  if (token?.isCancellationRequested) return null;
  const id = nextRequest++;
  const cancel = token?.onCancellationRequested(() => void backend.lspCancel(id));
  try {
    return (await backend.lspRequest(
      doc.tabId,
      doc.language,
      doc.server,
      doc.sent,
      method,
      params,
      id,
    )) as T | null;
  } catch {
    return null;
  } finally {
    cancel?.dispose();
  }
}

export const at = (position: monaco.Position) => ({
  position: toPosition(position.lineNumber, position.column),
});

/** Capabilities of the server of a document's tab, asked once it runs. */
export function capabilitiesOf(doc: Doc) {
  const key = `${doc.tabId}\n${doc.language}`;
  let found = capabilities.get(key);
  if (!found) {
    found = backend
      .lspCapabilities(doc.tabId, doc.language)
      .then((c) => (c as Record<string, unknown> | null) ?? null)
      .catch(() => null);
    capabilities.set(key, found);
    // Not running yet: asked again next time.
    void found.then((c) => {
      if (!c) capabilities.delete(key);
    });
  }
  return found;
}

// --- Navigation ---------------------------------------------------------------------------

/** Read-only models of files shown in a peek (references) without being open. */
const peekModels = new Set<string>();
const MAX_PEEK_MODELS = 40;

/**
 * Monaco shows a place in a peek (references, definition preview) only if its file has a
 * model: the files not open in the tab are read once for that.
 */
async function ensureModels(doc: Doc, places: Place[]) {
  const shown = (p: string) => isRelative(p) || (isDecompiled(p) && decompileAccepted.now());
  const missing = [
    ...new Set(places.map((p) => p.path).filter((p) => shown(p) && p !== doc.path)),
  ].filter((path) => !monaco.editor.getModel(uriOf(doc.tabId, path)));
  await Promise.all(
    missing.map(async (path) => {
      try {
        const { text } = isDecompiled(path)
          ? await backend.decompiled.read(decompiledPath(path))
          : await backend.readFile(...onDisk(doc.root, path));
        const uri = uriOf(doc.tabId, path);
        if (monaco.editor.getModel(uri)) return;
        monaco.editor.createModel(text, detectLanguage(path).id, uri);
        peekModels.add(uri.toString());
      } catch {
        // Unreadable: Monaco shows the place without its text.
      }
    }),
  );
  // Oldest first: a Set keeps the order of insertion.
  while (peekModels.size > MAX_PEEK_MODELS) {
    const oldest = peekModels.values().next().value as string;
    peekModels.delete(oldest);
    const model = monaco.editor.getModel(monaco.Uri.parse(oldest));
    if (model && !docs.has(oldest)) model.dispose();
  }
}

/** Disposes the peek model of a file that is now opened for real (facade). */
export function releasePeekModel(uri: monaco.Uri) {
  const key = uri.toString();
  releaseDiagramModel(key);
  if (!peekModels.delete(key)) return;
  monaco.editor.getModel(uri)?.dispose();
}

async function locations(
  model: monaco.editor.ITextModel,
  method: string,
  params: Record<string, unknown>,
  token: monaco.CancellationToken,
): Promise<monaco.languages.Location[] | null> {
  const doc = docOf(model);
  const answer = await request(model, method, params, token);
  if (!doc || !answer) return null;
  const places = toPlaces(answer)
    .map((p) => ({ ...p, path: fromServerKeyPath(doc.language, p.path) }))
    .filter((p) => isRelative(p.path) || isDecompiled(p.path));
  await ensureModels(doc, places);
  return places.map((p) => ({ uri: uriOf(doc.tabId, p.path), range: p.range }));
}

/** The notice of the first decompiled document, while it is shown. */
let asking: Promise<boolean> | null = null;

/**
 * The notice of the first document of an assembly (issue #78, ADR 0015): the user is
 * responsible for the right to decompile a third-party assembly. Asked once (then remembered),
 * when such a document is opened, never on a hover; not with decompiled sources turned off
 * (signatures only).
 */
export const decompileAccepted = Object.assign(
  (): Promise<boolean> => {
    if (decompileAccepted.now()) return Promise.resolve(true);
    asking ??= askConfirm({
      title: t('decompiled.notice.title'),
      message: t('decompiled.notice.message'),
      confirmLabel: t('decompiled.notice.confirm'),
    }).then((ok) => {
      asking = null;
      if (ok) useLanguages.getState().set({ decompileNoticeAccepted: true });
      return ok;
    });
    return asking;
  },
  {
    /** Accepted already (or nothing decompiled): no question. */
    now() {
      const { decompileNoticeAccepted, decompiledSources } = useLanguages.getState();
      return decompileNoticeAccepted || !decompiledSources;
    },
  },
);

// Go to definition of a file that is not the one shown: opened in the tab like a search result
// (a document of an assembly after the notice of its first use).
monaco.editor.registerEditorOpener({
  openCodeEditor(_source, resource, selection) {
    if (resource.scheme !== 'baku') return false;
    const path = resource.path.slice(1);
    const position =
      selection && 'startLineNumber' in selection
        ? { line: selection.startLineNumber, column: selection.startColumn }
        : selection
          ? { line: selection.lineNumber, column: selection.column }
          : { line: 1, column: 1 };
    const open = () => openLocation(resource.authority, path, position.line, position.column);
    if (isDecompiled(path)) void decompileAccepted().then((ok) => ok && open());
    else open();
    return true;
  },
});

// --- Outline ------------------------------------------------------------------------------

/** Pause after the last edit before the outline is asked again (never on the keystroke path). */
const OUTLINE_DELAY = 700;

/**
 * Publishes the symbols of the active document of a tab (store/outline.ts), while the Outline
 * panel is open: a hierarchical `DocumentSymbol[]` or a flat `SymbolInformation[]` nested by
 * `toSymbols`; TypeScript's and Angular's answers merged by `request`.
 */
function scheduleOutline(doc: Doc, delay = OUTLINE_DELAY) {
  clearTimeout(doc.outlineTimer);
  if (!outlineWanted()) return;
  doc.outlineTimer = window.setTimeout(async () => {
    if (useEditors.getState().of(doc.tabId).active !== doc.path) return;
    const answer = await request(doc.model, 'textDocument/documentSymbol', {});
    if (!answer || !docs.has(doc.model.uri.toString())) return;
    useOutline
      .getState()
      .publish(doc.tabId, { path: doc.path, source: 'lsp', symbols: outlineOf(toSymbols(answer)) });
  }, delay);
}

/** The active documents of the tabs that have a server. */
function activeDocs() {
  return Object.entries(useEditors.getState().tabs).flatMap(([tabId, tab]) => {
    const doc = tab.active ? docs.get(uriOf(tabId, tab.active).toString()) : undefined;
    return doc?.opened ? [doc] : [];
  });
}

// The outline follows the active document, and is asked when the panel opens.
useEditors.subscribe((state, previous) => {
  for (const [tabId, tab] of Object.entries(state.tabs)) {
    if (tab.active === previous.tabs[tabId]?.active || !tab.active) continue;
    const doc = docs.get(uriOf(tabId, tab.active).toString());
    if (doc?.opened) scheduleOutline(doc, 0);
  }
});
onOutlineWanted(() => activeDocs().forEach((doc) => scheduleOutline(doc, 0)));

// --- Go to symbol in file (palette `@`, issue #41) ------------------------------------------

/** Symbols in file order, each with its parent's name. */
function flatten(symbols: DocSymbol[], path: string, container = ''): SymbolEntry[] {
  return symbols.flatMap((s) => [
    {
      name: s.name,
      kind: s.kind + 1,
      container: container || s.detail,
      path,
      line: s.selectionRange.startLineNumber,
      column: s.selectionRange.startColumn,
    },
    ...flatten(s.children, path, s.name),
  ]);
}

setEditorBridge({
  async documentSymbols(tabId, path) {
    const doc = docs.get(uriOf(tabId, path).toString());
    if (!doc) return null;
    const answer = await request(doc.model, 'textDocument/documentSymbol', {});
    return answer ? flatten(toSymbols(answer), path) : null;
  },
});

// --- Diagnostics and server events ----------------------------------------------------------

/** Last diagnostics of each marker owner, by model URI and owner (`withoutDuplicates`). */
const shown = new Map<string, LspDiagnostic[]>();

/** Marker owner of a server: one per server of a document (TypeScript and Angular). */
const ownerOf = (key: string) => (serverLanguage(key) === 'angular' ? 'lsp-angular' : 'lsp');

/** Diagnostics of the attached documents as the servers sent them, by model URI (code actions). */
export const lspDiagnostics = new Map<string, LspDiagnostic[]>();

function setMarkers(model: monaco.editor.ITextModel, diagnostics: LspDiagnostic[], owner = 'lsp') {
  const uri = model.uri.toString();
  shown.set(`${uri}\n${owner}`, diagnostics);
  // The Angular server's minus TypeScript's (the same error reported twice).
  const other = owner === 'lsp-angular' ? (shown.get(`${uri}\nlsp`) ?? []) : [];
  lspDiagnostics.set(uri, [
    ...(shown.get(`${uri}\nlsp`) ?? []),
    ...(shown.get(`${uri}\nlsp-angular`) ?? []),
  ]);
  monaco.editor.setModelMarkers(
    model,
    owner,
    withoutDuplicates(diagnostics, other).map((d) => {
      const marker = toMarker(d);
      const href = d.codeDescription?.href;
      return {
        ...marker,
        code:
          marker.code && href
            ? { value: marker.code, target: monaco.Uri.parse(href) }
            : marker.code,
      };
    }),
  );
}

/** Semantic tokens providers, to refresh when a server asks for it. */
const tokenRefresh = new monaco.Emitter<void>();
/** Inlay hints asked again: the server said so, or its projects are loaded. */
const inlayRefresh = new monaco.Emitter<void>();
/** The code lenses to ask again (projects loaded, a change of another file). */
const lensRefresh = new monaco.Emitter<monaco.languages.CodeLensProvider>();
const lensProviders: monaco.languages.CodeLensProvider[] = [];
/** Documents whose hints were asked again on their first diagnostics. */
const hintsAsked = new Set<string>();
const refreshLenses = () => lensProviders.forEach((provider) => lensRefresh.fire(provider));
// The Git lenses follow a commit or a checkout (HEAD moved) and their setting.
useGit.subscribe((state, previous) => {
  if (state.tabs === previous.tabs || !useSettings.getState().gitCodeLens) return;
  const moved = Object.keys(state.tabs).some(
    (id) => state.tabs[id]?.info?.head !== previous.tabs[id]?.info?.head,
  );
  if (moved) refreshLenses();
});
useSettings.subscribe((state, previous) => {
  if (state.gitCodeLens !== previous.gitCodeLens || state.gitEnabled !== previous.gitEnabled)
    refreshLenses();
});

/** Command of a lens: the references (or implementations) of the symbol, in the peek view. */
const LENS_COMMAND = 'baku.lsp.peekLens';
monaco.editor.registerCommand(
  LENS_COMMAND,
  (_accessor, uri: string, range: monaco.IRange, kind: 'references' | 'implementations') => {
    const editor =
      monaco.editor
        .getEditors()
        .find((e) => e.getModel()?.uri.toString() === uri && e.hasTextFocus()) ??
      monaco.editor.getEditors().find((e) => e.getModel()?.uri.toString() === uri);
    if (!editor) return;
    editor.setPosition({ lineNumber: range.startLineNumber, column: range.startColumn });
    editor.focus();
    // After the click on the lens has ended (it would close the peek view at once); the same
    // actions as "Find references" and "Go to implementation" (lib/keymaps.ts).
    setTimeout(
      () =>
        editor.trigger(
          'code-lens',
          kind === 'implementations'
            ? 'editor.action.goToImplementation'
            : 'editor.action.goToReferences',
          null,
        ),
      50,
    );
  },
);

function onEvent(event: LspEvent) {
  switch (event.kind) {
    case 'diagnostics': {
      const diagnostics = event.diagnostics as LspDiagnostic[];
      const path = fromServerKeyPath(event.language, event.path);
      const model = monaco.editor.getModel(uriOf(event.tabId, path));
      const owner = ownerOf(event.language);
      // A document of an assembly is not the user's code: its diagnostics are noise.
      if (isDecompiled(path)) break;
      if (model && docs.has(model.uri.toString())) {
        setMarkers(model, diagnostics, owner);
        // The first diagnostics of a document: its project is now loaded (a large solution
        // can finish after the "ready" state). Hints and lenses asked earlier came back empty
        // and Monaco does not ask again by itself: once more, now.
        const key = model.uri.toString();
        if (!hintsAsked.has(key)) {
          hintsAsked.add(key);
          inlayRefresh.fire();
          refreshLenses();
        }
      } else pendingMarkers.set(`${docKey(event.tabId, path)}\n${owner}`, diagnostics);
      break;
    }
    case 'refresh':
      if (event.what === 'semantic-tokens') tokenRefresh.fire();
      else if (event.what === 'inlay-hints') inlayRefresh.fire();
      else if (event.what === 'code-lenses') refreshLenses();
      break;
    case 'state': {
      const key = `${event.tabId}\n${event.language}`;
      const mine = allDocs().filter(
        (d) => d.tabId === event.tabId && d.language === event.language,
      );
      if (event.state === 'failed' || event.state === 'restarting') {
        capabilities.delete(key);
        for (const doc of mine) doc.opened = false;
      } else if (
        event.state === 'stopped' ||
        (event.restarted && (event.state === 'loading' || event.state === 'ready'))
      ) {
        // A new process (restart, crash): it gets the documents of the tab again.
        capabilities.delete(key);
        for (const doc of mine) open(doc);
        // A sketch's server also gets the sources that have no editor (arduino.ts).
        if (serverLanguage(event.language) === 'arduino' && mine[0]) openShadows(mine[0], true);
        if (event.state === 'ready') tokenRefresh.fire();
      } else if (event.state === 'ready') {
        // Projects loaded: the colours of the symbols are now known, and the outline complete.
        tokenRefresh.fire();
        inlayRefresh.fire();
        refreshLenses();
        for (const doc of mine)
          if (docs.get(doc.model.uri.toString()) === doc) scheduleOutline(doc, 0);
      }
      break;
    }
  }
}

backend.onLspEvent(onEvent);

// --- Providers ----------------------------------------------------------------------------

const registered = new Set<string>();
/** Providers of other modules (code actions, formatting: issue #50), per language. */
const languageHooks: ((language: string) => void)[] = [];

/** Registers more providers for each language of the bridge (those already known too). */
export function onLanguage(hook: (language: string) => void) {
  languageHooks.push(hook);
  registered.forEach(hook);
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
const withAngular = (t: (typeof SERVERS)[string]) => ({
  ...t,
  completion: union(t.completion, ANGULAR_TRIGGERS.completion),
  signature: union(t.signature, ANGULAR_TRIGGERS.signature),
  retrigger: union(t.retrigger, ANGULAR_TRIGGERS.retrigger),
});

/** Registers the Monaco providers of a language (served by `server`), once. */
function registerLanguage(language: string, server: string) {
  if (registered.has(language)) return;
  registered.add(language);
  languageHooks.forEach((hook) => hook(language));
  // Components: the Angular server's characters too, for their inline templates (`request`
  // sends each one to the server that knows it).
  const triggers =
    angularRole(language) === 'component' ? withAngular(SERVERS[server]) : SERVERS[server];

  monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: triggers.completion,
    async provideCompletionItems(model, position, context, token) {
      const answer = await request(
        model,
        'textDocument/completion',
        {
          ...at(position),
          context:
            context.triggerKind === monaco.languages.CompletionTriggerKind.TriggerCharacter
              ? { triggerKind: 2, triggerCharacter: context.triggerCharacter }
              : {
                  triggerKind:
                    context.triggerKind ===
                    monaco.languages.CompletionTriggerKind.TriggerForIncompleteCompletions
                      ? 3
                      : 1,
                },
        },
        token,
      );
      if (!answer) return null;
      const { items, incomplete, editRange } = completionItems(answer);
      const word = model.getWordUntilPosition(position);
      const defaultRange = editRange
        ? 'insert' in editRange
          ? { insert: toRange(editRange.insert), replace: toRange(editRange.replace) }
          : toRange(editRange)
        : {
            startLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endLineNumber: position.lineNumber,
            endColumn: word.endColumn,
          };
      const document = model.uri.toString();
      return {
        suggestions: items.map(
          (item) =>
            ({
              ...toCompletionItem(item, defaultRange),
              document,
            }) as unknown as monaco.languages.CompletionItem,
        ),
        incomplete,
      };
    },
    async resolveCompletionItem(item, token) {
      const converted = item as unknown as CompletionItem & { document?: string };
      const model = converted.document ? docs.get(converted.document)?.model : undefined;
      if (!model || !converted.lsp) return item;
      const resolved = await request<CompletionItem['lsp']>(
        model,
        'completionItem/resolve',
        converted.lsp as unknown as Record<string, unknown>,
        token,
      );
      return resolved
        ? (resolveInto(converted, resolved) as unknown as monaco.languages.CompletionItem)
        : item;
    },
  });

  monaco.languages.registerHoverProvider(language, {
    async provideHover(model, position, token) {
      const answer = await request<{ contents: unknown; range?: Parameters<typeof toRange>[0] }>(
        model,
        'textDocument/hover',
        at(position),
        token,
      );
      const contents = toMarkdown(answer?.contents);
      if (!answer || !contents.length) return null;
      return { contents, range: answer.range ? toRange(answer.range) : undefined };
    },
  });

  monaco.languages.registerSignatureHelpProvider(language, {
    signatureHelpTriggerCharacters: triggers.signature,
    signatureHelpRetriggerCharacters: triggers.retrigger,
    async provideSignatureHelp(model, position, token, context) {
      const answer = await request(
        model,
        'textDocument/signatureHelp',
        {
          ...at(position),
          context: {
            triggerKind: context.triggerKind,
            triggerCharacter: context.triggerCharacter,
            isRetrigger: context.isRetrigger,
          },
        },
        token,
      );
      const value = toSignatureHelp(answer);
      return value ? { value, dispose() {} } : null;
    },
  });

  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition: (model, position, token) =>
      locations(model, 'textDocument/definition', at(position), token),
  });
  monaco.languages.registerImplementationProvider(language, {
    provideImplementation: (model, position, token) =>
      locations(model, 'textDocument/implementation', at(position), token),
  });
  monaco.languages.registerTypeDefinitionProvider(language, {
    provideTypeDefinition: (model, position, token) =>
      locations(model, 'textDocument/typeDefinition', at(position), token),
  });
  monaco.languages.registerReferenceProvider(language, {
    provideReferences: (model, position, context, token) =>
      locations(
        model,
        'textDocument/references',
        { ...at(position), context: { includeDeclaration: context.includeDeclaration } },
        token,
      ),
  });

  // Parameter names and inferred types (Roslyn, TypeScript), shown as Settings › Editor says
  // (Monaco's `inlayHints.enabled`: it asks for the visible range only).
  monaco.languages.registerInlayHintsProvider(language, {
    onDidChangeInlayHints: inlayRefresh.event,
    async provideInlayHints(model, range, token) {
      const doc = docOf(model);
      if (!doc?.opened) return null;
      const caps = await capabilitiesOf(doc);
      if (!caps?.inlayHintProvider) return null;
      const answer = await request(
        model,
        'textDocument/inlayHint',
        {
          range: {
            start: toPosition(range.startLineNumber, range.startColumn),
            end: toPosition(range.endLineNumber, range.endColumn),
          },
        },
        token,
      );
      return {
        hints: toInlayHints(answer) as unknown as monaco.languages.InlayHint[],
        dispose() {},
      };
    },
  });

  // Code lenses (Roslyn: "N references" above types and members; rust-analyzer: references and
  // implementations), resolved as they come into view; a lens whose command Baku cannot run
  // (run, debug: Baku's own test lenses do that) is left out. A click peeks the references or
  // the implementations through this bridge.
  const lensProvider: monaco.languages.CodeLensProvider = {
    onDidChange: lensRefresh.event,
    async provideCodeLenses(model, token) {
      const doc = docOf(model);
      if (!doc?.opened) return null;
      const caps = await capabilitiesOf(doc);
      if (!caps?.codeLensProvider) return null;
      const answer = await request(model, 'textDocument/codeLens', {}, token);
      const lenses = toCodeLenses(answer).map((lens, i) => ({
        range: lens.range,
        id: `${model.uri.toString()}#${i}`,
        lsp: lens.lsp,
      })) as (monaco.languages.CodeLens & { git?: { start: number; end: number } })[];
      // Git (issue #75): beside the references of a type or a member, its last change and its
      // authors, over its whole body (the document's symbols give it).
      if (lenses.length && gitLensesWanted(model)) {
        const symbols = toSymbols(
          await request(model, 'textDocument/documentSymbol', {}, token).catch(() => null),
        );
        const lines = new Set<number>();
        for (const lens of [...lenses]) {
          const line = lens.range.startLineNumber;
          const body = lines.has(line) ? null : symbolLinesAt(symbols, line);
          lines.add(line);
          if (body)
            lenses.push({ range: lens.range, id: `${model.uri.toString()}#git${line}`, git: body });
        }
      }
      return { lenses, dispose() {} };
    },
    async resolveCodeLens(model, codeLens, token) {
      const lens = codeLens as monaco.languages.CodeLens & {
        lsp?: Record<string, unknown>;
        git?: { start: number; end: number };
      };
      if (lens.git) {
        const command = await gitLensOf(model, lens.git.start, lens.git.end);
        return { ...lens, command: command ?? { id: '', title: '' } };
      }
      const resolved = lens.lsp?.command
        ? lens.lsp
        : lens.lsp
          ? await request(model, 'codeLens/resolve', lens.lsp, token)
          : null;
      const action = lensAction(resolved);
      if (!action) return { ...lens, command: { id: '', title: '' } };
      const title =
        action.count === null
          ? action.title
          : t(`editor.codeLens.${action.kind}`, { count: action.count });
      return {
        ...lens,
        command: {
          id: action.count === 0 ? '' : LENS_COMMAND,
          title,
          arguments: [model.uri.toString(), lens.range, action.kind],
        },
      };
    },
  };
  lensProviders.push(lensProvider);
  monaco.languages.registerCodeLensProvider(language, lensProvider);

  monaco.languages.registerDocumentSymbolProvider(language, {
    async provideDocumentSymbols(model, token) {
      const answer = await request(model, 'textDocument/documentSymbol', {}, token);
      return answer ? (toSymbols(answer) as monaco.languages.DocumentSymbol[]) : null;
    },
  });

  // Full + delta: the bridge keeps the server's last data per document (`lastTokens`) and
  // gives Monaco the whole mapped array each time (mapping changes the length: no delta).
  monaco.languages.registerDocumentSemanticTokensProvider(language, {
    onDidChange: tokenRefresh.event,
    getLegend: () => BAKU_LEGEND,
    async provideDocumentSemanticTokens(model, _lastResultId, token) {
      const doc = docOf(model);
      if (!doc?.opened) return null;
      const caps = await capabilitiesOf(doc);
      const provider = caps?.semanticTokensProvider as
        { legend: ServerLegend; full?: boolean | { delta?: boolean } } | undefined;
      if (!provider?.legend) return null;
      const key = model.uri.toString();
      const previous = lastTokens.get(key);
      const delta = !!previous && typeof provider.full === 'object' && !!provider.full.delta;
      const answer = await request<{
        resultId?: string;
        data?: number[];
        edits?: Parameters<typeof applyTokenEdits>[1];
      }>(
        model,
        delta ? 'textDocument/semanticTokens/full/delta' : 'textDocument/semanticTokens/full',
        delta ? { previousResultId: previous!.resultId } : {},
        token,
      );
      if (!answer) return null;
      const data =
        answer.data ??
        (previous && answer.edits ? applyTokenEdits(previous.data, answer.edits) : null);
      if (!data) return null;
      if (answer.resultId) lastTokens.set(key, { resultId: answer.resultId, data });
      else lastTokens.delete(key);
      return { data: mapTokens(data, provider.legend) };
    },
    releaseDocumentSemanticTokens() {},
  });
}

// --- Requests of other views (diagrams, issue #54) ----------------------------------------

/**
 * Models of files a diagram asked about without the editor having them open: attached to their
 * server like a document (so `request` merges the Angular companion's answers), released a
 * minute after their last use, or when the file opens in the editor (`releasePeekModel`).
 */
const diagramModels = new Map<string, number>();
const DIAGRAM_MODEL_MS = 60_000;

function releaseDiagramModel(key: string) {
  if (!diagramModels.has(key)) return;
  clearTimeout(diagramModels.get(key));
  diagramModels.delete(key);
  const model = monaco.editor.getModel(monaco.Uri.parse(key));
  if (!model) return;
  detachDocument(model);
  model.dispose();
}

/** The attached document of a file of a tab, loaded for a diagram if needed. */
async function diagramDoc(tabId: string, root: string, path: string): Promise<Doc | null> {
  const uri = uriOf(tabId, path);
  const key = uri.toString();
  let model = monaco.editor.getModel(uri);
  if (!model) {
    try {
      const file = await backend.readFile(...onDisk(root, path));
      if (file.tooLarge) return null;
      model =
        monaco.editor.getModel(uri) ??
        monaco.editor.createModel(file.text, detectLanguage(path).id, uri);
      if (!diagramModels.has(key)) diagramModels.set(key, 0);
    } catch {
      return null;
    }
  }
  if (diagramModels.has(key)) {
    clearTimeout(diagramModels.get(key));
    diagramModels.set(
      key,
      window.setTimeout(() => releaseDiagramModel(key), DIAGRAM_MODEL_MS),
    );
  }
  if (!docs.has(key)) await attachDocument(tabId, root, path, model);
  const doc = docs.get(key);
  if (!doc) return null;
  // `didOpen` answered (the server may have started for it), its companion's too.
  await doc.chain;
  await companions.get(key)?.chain;
  return doc.opened ? doc : null;
}

/** Locations instead of the server's paths, everywhere in an answer (`path`, `targetPath`). */
function localPaths(language: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => localPaths(language, v));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value))
    out[k] =
      (k === 'path' || k === 'targetPath') && typeof v === 'string'
        ? fromServerKeyPath(language, v)
        : localPaths(language, v);
  return out;
}

/** Monaco's cancellation from a signal. */
function tokenOf(signal?: AbortSignal) {
  const source = new monaco.CancellationTokenSource();
  if (signal?.aborted) source.cancel();
  else signal?.addEventListener('abort', () => source.cancel(), { once: true });
  return source.token;
}

/**
 * The language servers of a tab for the diagrams (lib/diagrams/lspPort.ts): requests about a
 * file go through `request` (open document, Angular companion merged), requests about the items
 * of the type and call hierarchies straight to the server that gave the item.
 */
export function diagramPort(tabId: string, root: string): LspPort {
  return {
    async serverOf(path) {
      return (await diagramDoc(tabId, root, path))?.language ?? null;
    },
    async capabilities(server) {
      const answer = await backend.lspCapabilities(tabId, server).catch(() => null);
      return (answer as Record<string, unknown> | null) ?? null;
    },
    async file<T>(path: string, method: string, params: object, signal?: AbortSignal) {
      const doc = await diagramDoc(tabId, root, path);
      if (!doc || signal?.aborted) return null;
      const answer = await request(doc.model, method, { ...params }, tokenOf(signal));
      return localPaths(doc.language, answer) as T | null;
    },
    async item<T>(server: string, method: string, params: object, signal?: AbortSignal) {
      if (signal?.aborted) return null;
      const id = nextRequest++;
      const cancel = () => void backend.lspCancel(id);
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const answer = await backend.lspRequest(
          tabId,
          server,
          null,
          null,
          method,
          { ...params },
          id,
        );
        return localPaths(server, answer) as T | null;
      } catch {
        return null;
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    },
    async text(path) {
      const model = monaco.editor.getModel(uriOf(tabId, path));
      if (model) return model.getValue();
      try {
        return (await backend.readFile(...onDisk(root, path))).text;
      } catch {
        return null;
      }
    },
  };
}

setPortFactory(diagramPort);

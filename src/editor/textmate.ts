// Lexical highlighting by TextMate grammars (ADR 0002), tokenised in a Web Worker (issue #41):
// vscode-textmate and the Oniguruma WASM run in `tokenizer/textmate.worker.ts`, never on the
// UI thread, so typing never waits for a regular expression.
//
// How it plugs into Monaco (as VS Code's `TextMateWorkerTokenizerController` does): each
// language gets a tokenization support whose `createBackgroundTokenizer` replaces Monaco's own
// background tokenizer. For every model it sends the text and then each change to the worker,
// and applies the tokens the worker posts back (`setTokens`), mapped onto the current text when
// the model changed meanwhile. Monaco still asks the support itself for the tokens of an edited
// line (`tokenizeEncoded`, when it needs them at once: auto-closing pairs, indentation); it gets
// the line's current tokens, shifted by the edit, so nothing is ever computed here. Every line
// ends in the same state (`SAME`): an edit never makes Monaco re-tokenise the following lines;
// the worker does, and sends them.
import {
  EncodedTokenizationResult,
  TokenizationRegistry,
} from 'monaco-editor/editor/common/languages.js';
import { StandaloneServices } from 'monaco-editor/editor/standalone/browser/standaloneServices.js';
import { IStandaloneThemeService } from 'monaco-editor/editor/standalone/common/standaloneTheme.js';
import { ContiguousMultilineTokensBuilder } from 'monaco-editor/editor/common/tokens/contiguousMultilineTokensBuilder.js';
import { LANGUAGES } from './languages';
import { LANGUAGE_CONFIGS } from './languageConfig';
import { monaco } from './monaco';
import { TOKEN_TYPES } from './scopes';
import type { FromWorker, ToWorker } from './tokenizer/protocol';
import { insertIntoTokens, insertionOf, mapLine, type LineEdit } from './tokenizer/session';
import TextMateWorker from './tokenizer/textmate.worker.ts?worker';

/** The one state of every line on this side: the real states live in the worker. */
const SAME: monaco.languages.IState = {
  clone: () => SAME,
  equals: (other) => other === SAME,
};

/** Balanced brackets bit of Monaco's token metadata (`MetadataConsts.BALANCED_BRACKETS_MASK`). */
const BALANCED_BRACKETS = 1024;

// --- Worker ----------------------------------------------------------------------------------

let worker: Worker | null = null;
const controllers = new Map<number, Controller>();
const snippets = new Map<number, (lines: CodeToken[][] | null) => void>();
let nextId = 1;

/** The worker, started once: it loads the Oniguruma WASM as soon as it starts. */
function startWorker(): Worker {
  if (!worker) {
    worker = new TextMateWorker({ name: 'textmate' });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'tokens') controllers.get(data.id)?.accept(data);
      else if (data.type === 'failed') controllers.get(data.id)?.failed();
      else if (data.type === 'snippet') {
        snippets.get(data.request)?.(
          data.lines?.map((line) =>
            line.map(([text, type]) => ({ text, type: TOKEN_TYPES[type] })),
          ) ?? null,
        );
        snippets.delete(data.request);
      }
    };
  }
  return worker;
}

function send(message: ToWorker) {
  startWorker().postMessage(message);
}

// --- Theme -----------------------------------------------------------------------------------

interface TokenTheme {
  match(languageId: number, token: string): number;
}
let theme: TokenTheme | null = null;
const metadata = new Map<number, number[]>();

/**
 * Monaco's metadata of each token type (`TOKEN_TYPES` index) for a language, in the current
 * theme: colour, font style, and the standard type (comment, string) that auto-closing and
 * bracket matching read. Rebuilt after a theme change.
 */
function metadataOf(languageId: number): number[] {
  const current = StandaloneServices.get<{ getColorTheme(): { tokenTheme: TokenTheme } }>(
    IStandaloneThemeService,
  ).getColorTheme().tokenTheme;
  if (current !== theme) {
    theme = current;
    metadata.clear();
  }
  let table = metadata.get(languageId);
  if (!table) {
    table = TOKEN_TYPES.map((type) => (current.match(languageId, type) | BALANCED_BRACKETS) >>> 0);
    metadata.set(languageId, table);
  }
  return table;
}

// --- Per model -------------------------------------------------------------------------------

/** What Monaco gives a background tokenizer to store its results (`IBackgroundTokenizationStore`). */
interface TokenStore {
  setTokens(tokens: unknown[]): void;
  setEndState(lineNumber: number, state: monaco.languages.IState): void;
  backgroundTokenizationFinished(): void;
}

/** Edits since a version, to map late tokens onto the current text. */
interface History {
  version: number;
  edits: LineEdit[];
}

/** Lines of the text of a document at most remembered for `tokenizeEncoded` (see `Support`). */
const MAX_RECENT = 64;

/** Background tokenizer of one model: its document in the worker. */
class Controller {
  readonly id = nextId++;
  private readonly listeners: monaco.IDisposable[] = [];
  private history: History[] = [];
  private finished = false;
  private grammarMissing = false;
  /** Lines edited lately (current numbers), whose text `Support` remembers. */
  private edited = new Set<number>();

  constructor(
    private readonly model: monaco.editor.ITextModel,
    private readonly store: TokenStore,
    private readonly support: Support,
    scope: string,
  ) {
    controllers.set(this.id, this);
    viewportOwners.set(model, this);
    send({
      type: 'open',
      id: this.id,
      scope,
      text: model.getValue(monaco.editor.EndOfLinePreference.LF),
      // Created by the model's constructor, before its version is set (the first one is 1).
      version: model.getVersionId() ?? 1,
    });
    // Every line is up to date for Monaco: it never tokenises the file itself (its lines
    // all end in `SAME`); the worker's tokens arrive line by line.
    for (let line = 1, count = model.getLineCount(); line <= count; line++)
      store.setEndState(line, SAME);
    this.listeners.push(
      model.onDidChangeContent((e) => {
        // Flush: Monaco creates a new background tokenizer. Failed: nothing to tokenise.
        if (e.isFlush || this.grammarMissing) return;
        const edits = e.changes.map((c): LineEdit => ({
          startLine: c.range.startLineNumber,
          startColumn: c.range.startColumn,
          endLine: c.range.endLineNumber,
          endColumn: c.range.endColumn,
          text: c.text,
        }));
        this.remember(edits);
        this.history.push({ version: e.versionId, edits });
        send({ type: 'edit', id: this.id, version: e.versionId, edits });
      }),
    );
  }

  /**
   * The edited lines with the tokens they show now (Monaco shifted them with the edit), for
   * `tokenizeEncoded`: until the worker answers, a line keeps its colours. Their numbers are
   * kept (moved by the next edits) so that the worker's answer replaces those tokens.
   */
  private remember(edits: LineEdit[]) {
    const kept: number[] = [];
    for (const line of this.edited) {
      const moved = mapLine(line, edits);
      if (moved !== null) kept.push(moved);
    }
    const count = this.model.getLineCount();
    for (const edit of edits) {
      const added = Math.min(MAX_RECENT, edit.text.split(/\r\n|\r|\n/).length);
      for (let i = 0; i < added; i++) {
        const line = edit.startLine + i;
        if (line > count) break;
        this.support.remember(this.model.getLineContent(line), currentTokens(this.model, line));
        kept.push(line);
      }
    }
    this.edited = new Set(kept.slice(-MAX_RECENT));
  }

  /** Tokens posted by the worker: applied to the lines they still describe. */
  accept(message: Extract<FromWorker, { type: 'tokens' }>) {
    if (this.model.isDisposed()) return;
    const current = this.model.getVersionId();
    // Edits made after the version of these tokens (the worker has them, and will answer).
    while (this.history.length && this.history[0].version <= message.version) this.history.shift();
    const later = message.version === current ? [] : this.history.flatMap((h) => h.edits);
    const table = metadataOf(monaco.languages.getEncodedLanguageId(this.model.getLanguageId()));
    const count = this.model.getLineCount();
    // A line may come twice in one slice (provisional, then final): the last one wins, and the
    // builder takes the lines in order.
    const byLine = new Map<number, Uint32Array>();
    for (let i = 0; i < message.lines.length; i++) {
      const line = later.length ? mapLine(message.lines[i], later) : message.lines[i];
      if (line === null || line > count) continue;
      const from = message.offsets[i];
      const to = message.offsets[i + 1];
      const length = this.model.getLineLength(line);
      // Monaco stores the end offset of each token (`[end, metadata…]`).
      const tokens = new Uint32Array(to - from);
      for (let j = from; j < to; j += 2) {
        tokens[j - from] = j + 2 < to ? message.data[j + 2] : length;
        tokens[j - from + 1] = table[message.data[j + 1]] ?? table[0];
      }
      byLine.delete(line);
      byLine.set(line, tokens);
    }
    const lines = [...byLine.keys()].sort((a, b) => a - b);
    const builder = new ContiguousMultilineTokensBuilder();
    for (const line of lines) {
      const tokens = byLine.get(line)!;
      builder.add(line, tokens);
      if (this.edited.has(line)) this.support.update(this.model.getLineContent(line), tokens);
    }
    this.store.setTokens(builder.finalize());
    // A line edited since Monaco last asked for it is now up to date.
    for (const line of lines) this.store.setEndState(line, SAME);
    if (message.done && !this.finished && message.version === current) {
      this.finished = true;
      this.store.backgroundTokenizationFinished();
    }
  }

  /** The worker could not load the grammar: the text stays plain. */
  failed() {
    this.grammarMissing = true;
    this.history = [];
    this.store.backgroundTokenizationFinished();
  }

  setViewport(start: number, end: number) {
    send({ type: 'viewport', id: this.id, start, end });
  }

  requestTokens(start: number, end: number) {
    send({ type: 'invalidate', id: this.id, start, end });
  }

  dispose() {
    this.listeners.forEach((l) => l.dispose());
    controllers.delete(this.id);
    if (viewportOwners.get(this.model) === this) viewportOwners.delete(this.model);
    send({ type: 'close', id: this.id });
  }
}

/** Current lexical tokens of a line (Monaco's encoded form, start offsets), without semantics. */
function currentTokens(model: monaco.editor.ITextModel, line: number): Uint32Array {
  const part = (
    model as unknown as {
      tokenization: { tokens?: { get(): { getLineTokens(line: number): LineTokensLike } } };
    }
  ).tokenization;
  const tokens = part.tokens?.get().getLineTokens(line);
  if (!tokens) return new Uint32Array(0);
  const out = new Uint32Array(tokens.getCount() * 2);
  for (let i = 0; i < tokens.getCount(); i++) {
    out[2 * i] = tokens.getStartOffset(i);
    out[2 * i + 1] = tokens.getMetadata(i);
  }
  return out;
}

interface LineTokensLike {
  getCount(): number;
  getStartOffset(index: number): number;
  getMetadata(index: number): number;
}

/** Controller of each model, for the viewport of the editor showing it. */
const viewportOwners = new WeakMap<monaco.editor.ITextModel, Controller>();

/**
 * Tells the worker which lines of a model are visible (1-based, inclusive): they are tokenised
 * first (editor views call it when they scroll or show another model).
 */
export function setViewport(model: monaco.editor.ITextModel, start: number, end: number) {
  viewportOwners.get(model)?.setViewport(start, end);
}

// --- Per language ----------------------------------------------------------------------------

/**
 * Tokenization support of one language (Monaco's `ITokenizationSupport`): the worker does the
 * work; what Monaco asks synchronously is answered from the lines last edited.
 */
class Support {
  /** Text of recently edited lines → their tokens (start offsets), most recent last. */
  private readonly recent = new Map<string, Uint32Array>();
  private last: { text: string; tokens: Uint32Array } | null = null;

  constructor(
    private readonly languageId: string,
    private readonly scope: string,
  ) {}

  remember(text: string, tokens: Uint32Array) {
    this.recent.delete(text);
    this.recent.set(text, tokens);
    this.last = { text, tokens };
    if (this.recent.size > MAX_RECENT) this.recent.delete(this.recent.keys().next().value!);
  }

  /** Tokens from the worker for a line: they replace the remembered ones of the same text. */
  update(text: string, endOffsets: Uint32Array) {
    if (!this.recent.has(text)) return;
    const tokens = new Uint32Array(endOffsets.length);
    for (let i = 0; i < endOffsets.length; i += 2) {
      tokens[i] = i === 0 ? 0 : endOffsets[i - 2];
      tokens[i + 1] = endOffsets[i + 1];
    }
    this.recent.set(text, tokens);
    if (this.last?.text === text) this.last.tokens = tokens;
  }

  getInitialState() {
    return SAME;
  }

  tokenize(_line: string, _hasEOL: boolean, state: monaco.languages.IState) {
    return { tokens: [], endState: state };
  }

  /**
   * Tokens of a line Monaco needs at once: those it shows (remembered at the edit), or, for a
   * line as it would be after typing a character (auto-closing pairs), the last edited line's
   * with the insertion; plain text otherwise. Never computed here.
   */
  tokenizeEncoded(line: string, _hasEOL: boolean, _state: monaco.languages.IState) {
    let tokens = this.recent.get(line);
    if (tokens) tokens = new Uint32Array(tokens);
    else if (this.last) {
      const { offset, length } = insertionOf(this.last.text, line);
      if (offset >= 0) tokens = insertIntoTokens(this.last.tokens, offset, length);
    }
    if (!tokens?.length) {
      const table = metadataOf(monaco.languages.getEncodedLanguageId(this.languageId));
      tokens = new Uint32Array([0, table[0]]);
    }
    return new EncodedTokenizationResult(tokens, [], SAME);
  }

  createBackgroundTokenizer(model: monaco.editor.ITextModel, store: TokenStore) {
    return new Controller(model, store, this, this.scope);
  }
}

/** A run of code of one token type (`''`: plain text), for highlighting outside Monaco. */
export interface CodeToken {
  text: string;
  /** Baku token type (scopes.ts): `keyword`, `string`…, coloured by `--syn-<colour>`. */
  type: string;
}

/**
 * Tokenises a snippet (Markdown code blocks) with the grammar of `scope`, in the worker like
 * the editor's: one array of tokens per line; `null` when the grammar is not shipped.
 */
export function tokenizeSnippet(code: string, scope: string): Promise<CodeToken[][] | null> {
  return new Promise((resolve) => {
    const request = nextId++;
    snippets.set(request, resolve);
    send({ type: 'snippet', request, scope, code });
  });
}

let registered = false;

/**
 * Declares Baku's languages in Monaco: ids, comment and bracket rules, and their tokenization
 * support. The worker starts with the first model that needs tokens, and loads the grammar of
 * a language only then: opening a C# file never loads the TypeScript grammar.
 */
export function registerLanguages() {
  if (registered) return;
  registered = true;
  // Started with the editor (whose chunk loads with the first document): the WASM loads while
  // Monaco creates its first model, not after.
  startWorker();
  for (const language of LANGUAGES) {
    monaco.languages.register({ id: language.id });
    monaco.languages.setLanguageConfiguration(language.id, LANGUAGE_CONFIGS[language.family]);
    if (language.scope)
      TokenizationRegistry.register(language.id, new Support(language.id, language.scope));
  }
}

// TextMate worker (issue #41): lexical highlighting of every open document off the UI thread,
// as VS Code does (`TextMateWorkerTokenizer`). The Oniguruma WASM and the grammars are loaded
// here only: the UI thread never compiles a regular expression. Each document is a
// `TokenizerSession` (session.ts) kept in step with the edits of its model; work runs in short
// slices (`SLICE_MS`) so that a newer edit, viewport or document is taken between two of them,
// and every slice posts the tokens it produced (visible lines first).
import onigUrl from 'vscode-oniguruma/release/onig.wasm?url';
import { createOnigScanner, createOnigString, loadWASM } from 'vscode-oniguruma';
import {
  INITIAL,
  Registry,
  type IGrammar,
  type IRawGrammar,
  type StateStack,
} from 'vscode-textmate';
import { GRAMMARS, INJECTIONS } from '../grammars';
import { tokenOfScopes, typeIndex } from '../scopes';
import type { FromWorker, ToWorker } from './protocol';
import { TokenizerSession, type LineTokens, type Tokenize } from './session';

/** Longest time spent on one line: a pathological line is left partly tokenised. */
const LINE_TIME_LIMIT_MS = 500;
/** Longest line tokenised again without time limit when the limit was hit. */
const MAX_UNLIMITED_LINE = 5_000;
/** Lines longer than this stay plain (VS Code's `editor.maxTokenizationLineLength`). */
const MAX_LINE_LENGTH = 20_000;
/** Work done before posting tokens and looking at new messages. */
const SLICE_MS = 6;
/** Shorter time per line for a snippet: a code block of a preview is never worth more. */
const SNIPPET_LINE_LIMIT_MS = 50;

// React tip: nothing React here; a worker's global scope is `self`, typed loosely so that the
// DOM types of the project apply (no separate `webworker` lib).
const scope = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

const registry = new Registry({
  onigLib: (async () => {
    const response = await fetch(onigUrl);
    await loadWASM(await response.arrayBuffer());
    return { createOnigScanner, createOnigString };
  })(),
  loadGrammar: async (scopeName) => {
    const load = GRAMMARS[scopeName];
    return load ? ((await load()).default as IRawGrammar) : null;
  },
  getInjections: (scopeName) => INJECTIONS[scopeName],
});

const grammars = new Map<string, Promise<IGrammar | null>>();
const grammarOf = (scopeName: string) => {
  let grammar = grammars.get(scopeName);
  if (!grammar) {
    grammar = registry.loadGrammar(scopeName).catch(() => null);
    grammars.set(scopeName, grammar);
  }
  return grammar;
};

/** `tokenize` of a session: TextMate tokens merged into runs of one Baku token type. */
function tokenizer(grammar: IGrammar, timeLimit = LINE_TIME_LIMIT_MS): Tokenize<StateStack> {
  return (line, state) => {
    if (line.length > MAX_LINE_LENGTH) return { tokens: [0, 0], endState: state };
    let result = grammar.tokenizeLine(line, state, timeLimit);
    // Stopped by the time limit, the rest of the line would stay uncoloured: it happens on
    // the first lines that need a not-yet-compiled rule (Angular injections in a component).
    // Normal lines are tokenised again without limit; only huge lines keep the cut.
    if (result.stoppedEarly && line.length <= MAX_UNLIMITED_LINE)
      result = grammar.tokenizeLine(line, state, 0);
    const tokens: LineTokens = [];
    for (const token of result.tokens) {
      const type = typeIndex(tokenOfScopes(token.scopes));
      // Neighbours of the same type are merged: fewer tokens to send and store.
      if (tokens.length && tokens[tokens.length - 1] === type) continue;
      tokens.push(token.startIndex, type);
    }
    return { tokens, endState: result.ruleStack };
  };
}

interface Doc {
  session: TokenizerSession<StateStack>;
  tokenize: Tokenize<StateStack> | null;
  /** The last viewport or edit: the document the user looks at, served first. */
  touched: number;
}

const docs = new Map<number, Doc>();
let clock = 0;
let scheduled = false;
const channel = new MessageChannel();

/** Runs a slice of work at the next turn of the event loop (after the pending messages). */
function schedule() {
  if (scheduled) return;
  scheduled = true;
  channel.port2.postMessage(null);
}

channel.port1.onmessage = () => {
  scheduled = false;
  // The document touched last first: its visible lines matter, the others can wait.
  let next: [number, Doc] | null = null;
  for (const entry of docs)
    if (
      entry[1].tokenize &&
      !entry[1].session.done &&
      (!next || entry[1].touched > next[1].touched)
    )
      next = entry;
  if (!next) return;
  const [id, doc] = next;
  const end = performance.now() + SLICE_MS;
  const lines = doc.session.work(doc.tokenize!, () => performance.now() >= end);
  post(id, doc.session, lines);
  schedule();
};

/** Posts the tokens of a slice in three flat arrays (transferred, not copied). */
function post(
  id: number,
  session: TokenizerSession<StateStack>,
  lines: { line: number; tokens: LineTokens }[],
) {
  const numbers = new Uint32Array(lines.length);
  const offsets = new Uint32Array(lines.length + 1);
  let size = 0;
  for (const line of lines) size += line.tokens.length;
  const data = new Uint32Array(size);
  let at = 0;
  lines.forEach((line, i) => {
    numbers[i] = line.line;
    offsets[i] = at;
    data.set(line.tokens, at);
    at += line.tokens.length;
  });
  offsets[lines.length] = at;
  scope.postMessage(
    {
      type: 'tokens',
      id,
      version: session.version,
      lines: numbers,
      offsets,
      data,
      done: session.done,
    },
    [numbers.buffer, offsets.buffer, data.buffer],
  );
}

async function open(id: number, scopeName: string, text: string, version: number) {
  const doc: Doc = {
    session: new TokenizerSession<StateStack>(text, version, INITIAL, (a, b) => a.equals(b)),
    tokenize: null,
    touched: ++clock,
  };
  docs.set(id, doc);
  const grammar = await grammarOf(scopeName);
  if (docs.get(id) !== doc) return;
  if (!grammar) {
    docs.delete(id);
    scope.postMessage({ type: 'failed', id, scope: scopeName });
    return;
  }
  doc.tokenize = tokenizer(grammar);
  schedule();
}

async function snippet(request: number, scopeName: string, code: string) {
  const grammar = await grammarOf(scopeName);
  if (!grammar) {
    scope.postMessage({ type: 'snippet', request, lines: null });
    return;
  }
  const tokenize = tokenizer(grammar, SNIPPET_LINE_LIMIT_MS);
  let state = INITIAL;
  const lines = code.split('\n').map((line) => {
    const result = tokenize(line, state);
    state = result.endState;
    const runs: [string, number][] = [];
    for (let i = 0; i < result.tokens.length; i += 2) {
      const text = line.slice(result.tokens[i], result.tokens[i + 2] ?? line.length);
      if (text) runs.push([text, result.tokens[i + 1]]);
    }
    return runs;
  });
  scope.postMessage({ type: 'snippet', request, lines });
}

scope.onmessage = ({ data: message }) => {
  switch (message.type) {
    case 'open':
      void open(message.id, message.scope, message.text, message.version);
      return;
    case 'snippet':
      void snippet(message.request, message.scope, message.code);
      return;
    case 'close':
      docs.delete(message.id);
      return;
  }
  const doc = docs.get(message.id);
  if (!doc) return;
  switch (message.type) {
    case 'edit':
      doc.session.edit(message.version, message.edits);
      doc.touched = ++clock;
      break;
    case 'viewport':
      doc.session.setViewport(message.start, message.end);
      doc.touched = ++clock;
      break;
    case 'invalidate':
      doc.session.invalidate(message.start, message.end);
      break;
  }
  if (doc.tokenize) schedule();
};

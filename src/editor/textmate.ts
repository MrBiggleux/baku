// Lexical highlighting by TextMate grammars (ADR 0002): vscode-textmate with the Oniguruma
// regular expressions compiled to WebAssembly, plugged into Monaco as a tokens provider.
// The WASM and each grammar are loaded the first time a file of their language is opened.
import onigUrl from 'vscode-oniguruma/release/onig.wasm?url';
import { createOnigScanner, createOnigString, loadWASM } from 'vscode-oniguruma';
import {
  INITIAL,
  Registry,
  type IGrammar,
  type IRawGrammar,
  type StateStack,
} from 'vscode-textmate';
import { GRAMMARS, INJECTIONS } from './grammars';
import { LANGUAGES } from './languages';
import { LANGUAGE_CONFIGS } from './languageConfig';
import { monaco } from './monaco';
import { tokenOfScopes } from './scopes';

/** Longest time spent on one line: a pathological line is left partly tokenised. */
const LINE_TIME_LIMIT_MS = 500;
/** Longest line tokenised again without time limit when the limit was hit. */
const MAX_UNLIMITED_LINE = 5_000;

let registry: Registry | undefined;

function getRegistry(): Registry {
  registry ??= new Registry({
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
  return registry;
}

/**
 * State of the tokeniser at the end of a line. React tip: nothing React, but the same idea as
 * immutable state: `StateStack` is never modified, so `clone` can share it.
 */
class TextMateState implements monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone() {
    return new TextMateState(this.stack);
  }
  equals(other: monaco.languages.IState) {
    return other instanceof TextMateState && other.stack.equals(this.stack);
  }
}

/** Monaco tokens provider of a grammar: one Baku token type per run of text (scopes.ts). */
function tokensProvider(grammar: IGrammar): monaco.languages.TokensProvider {
  return {
    getInitialState: () => new TextMateState(INITIAL),
    tokenize(line, state) {
      const stack = (state as TextMateState).stack;
      let result = grammar.tokenizeLine(line, stack, LINE_TIME_LIMIT_MS);
      // Stopped by the time limit, the rest of the line would stay uncoloured: it happens on
      // the first lines that need a not-yet-compiled rule (Angular injections in a component).
      // Normal lines are tokenised again without limit; only huge lines keep the cut.
      if (result.stoppedEarly && line.length <= MAX_UNLIMITED_LINE)
        result = grammar.tokenizeLine(line, stack, 0);
      const tokens: monaco.languages.IToken[] = [];
      for (const token of result.tokens) {
        const type = tokenOfScopes(token.scopes);
        // Neighbours of the same type are merged: fewer tokens for Monaco to store.
        if (tokens.length && tokens[tokens.length - 1].scopes === type) continue;
        tokens.push({ startIndex: token.startIndex, scopes: type });
      }
      return { tokens, endState: new TextMateState(result.ruleStack) };
    },
  };
}

/** A run of code of one token type (`''`: plain text), for highlighting outside Monaco. */
export interface CodeToken {
  text: string;
  /** Baku token type (scopes.ts): `keyword`, `string`…, coloured by `--syn-<colour>`. */
  type: string;
}

/** Shorter time per line than in the editor: a code block of a preview is never worth more. */
const SNIPPET_LINE_LIMIT_MS = 50;

/**
 * Tokenises a snippet (Markdown code blocks) with the grammar of `scope`, loaded on first use
 * like the editor's: one array of tokens per line; `null` when the grammar is not shipped.
 */
export async function tokenizeSnippet(code: string, scope: string): Promise<CodeToken[][] | null> {
  const grammar = await getRegistry().loadGrammar(scope);
  if (!grammar) return null;
  let stack = INITIAL;
  return code.split('\n').map((line) => {
    const result = grammar.tokenizeLine(line, stack, SNIPPET_LINE_LIMIT_MS);
    stack = result.ruleStack;
    const tokens: CodeToken[] = [];
    for (let i = 0; i < result.tokens.length; i++) {
      const token = result.tokens[i];
      const text = line.slice(token.startIndex, result.tokens[i + 1]?.startIndex ?? line.length);
      if (!text) continue;
      const type = tokenOfScopes(token.scopes);
      const last = tokens[tokens.length - 1];
      if (last?.type === type) last.text += text;
      else tokens.push({ text, type });
    }
    return tokens;
  });
}

let registered = false;

/**
 * Declares Baku's languages in Monaco: ids, comment and bracket rules, and a tokeniser
 * factory. Monaco calls the factory the first time a model of the language needs tokens, so
 * the grammar of a language is loaded only then: opening a C# file never loads the TypeScript
 * grammar. (A factory registered from `onLanguage` would come too late: Monaco asks for the
 * tokeniser before firing that event.)
 */
export function registerLanguages() {
  if (registered) return;
  registered = true;
  for (const language of LANGUAGES) {
    monaco.languages.register({ id: language.id });
    monaco.languages.setLanguageConfiguration(language.id, LANGUAGE_CONFIGS[language.family]);
    const scope = language.scope;
    if (!scope) continue;
    monaco.languages.registerTokensProviderFactory(language.id, {
      create: async () => {
        const grammar = await getRegistry().loadGrammar(scope);
        if (!grammar) throw new Error(`TextMate grammar not found: ${scope}`);
        return tokensProvider(grammar);
      },
    });
  }
}

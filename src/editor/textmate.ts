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
      const result = grammar.tokenizeLine(line, (state as TextMateState).stack, LINE_TIME_LIMIT_MS);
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

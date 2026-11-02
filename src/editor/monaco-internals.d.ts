// Internal modules of Monaco used by the TextMate worker bridge (textmate.ts, issue #41):
// Monaco's public API has no background tokenizer, so the bridge registers a full tokenization
// support as VS Code does. Only what the bridge calls is declared. Checked again on each
// Monaco update (the editor benchmark and the screenshots fail without highlighting).
declare module 'monaco-editor/editor/common/languages.js' {
  export const TokenizationRegistry: {
    register(languageId: string, support: object): { dispose(): void };
  };
  export class EncodedTokenizationResult {
    constructor(tokens: Uint32Array, fontInfo: unknown[], endState: unknown);
  }
}

declare module 'monaco-editor/editor/standalone/browser/standaloneServices.js' {
  export const StandaloneServices: { get<T>(id: unknown): T };
}

declare module 'monaco-editor/editor/standalone/common/standaloneTheme.js' {
  export const IStandaloneThemeService: unknown;
}

declare module 'monaco-editor/editor/common/tokens/contiguousMultilineTokensBuilder.js' {
  export class ContiguousMultilineTokensBuilder {
    add(lineNumber: number, lineTokens: Uint32Array): void;
    finalize(): unknown[];
  }
}

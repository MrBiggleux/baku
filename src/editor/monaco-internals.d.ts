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

// References peek layout (referencesPeek.ts): the widget's body and its split view.
declare module 'monaco-editor/base/browser/ui/splitview/splitview.js' {
  export class SplitView {
    addView(view: unknown, size: unknown, index?: number, skipLayout?: boolean): void;
    getViewSize(index: number): number;
    resizeView(index: number, size: number): void;
    onDidSashChange(listener: () => void): { dispose(): void };
  }
}

declare module 'monaco-editor/editor/contrib/gotoSymbol/browser/peek/referencesWidget.js' {
  import type { SplitView } from 'monaco-editor/base/browser/ui/splitview/splitview.js';
  export class ReferenceWidget {
    layoutData: { ratio: number; heightInLines: number };
    _splitView: SplitView;
    _dim: { width: number; height: number };
    _disposables: { add<T>(disposable: T): T };
    _fillBody(container: HTMLElement): void;
    _doLayoutBody(height: number, width: number): void;
  }
}

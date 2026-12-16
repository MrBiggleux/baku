// The one module that loads Monaco (ADR 0001), always through a lazy chunk (the editor area is
// `React.lazy`): the core API and a chosen set of editor features, without Monaco's own
// languages (Monarch tokenisers, TypeScript / JSON / CSS / HTML services and their workers).
// Highlighting comes from TextMate grammars (textmate.ts); language features from the language
// servers through Baku's LSP bridge (lsp.ts).
import * as monaco from 'monaco-editor/editor/editor.api.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';

// Editor features (a subset of `features/register.all`): editing, navigation and find. Left
// out: Monaco's rename (Baku has its own, rename.ts) and command palette (F1 is the help of
// Baku).
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/features/codeEditor/register.js';
import 'monaco-editor/features/codicon/register.js';
import 'monaco-editor/features/bracketMatching/register.js';
import 'monaco-editor/features/caretOperations/register.js';
import 'monaco-editor/features/clipboard/register.js';
import 'monaco-editor/features/comment/register.js';
import 'monaco-editor/features/contextmenu/register.js';
import 'monaco-editor/features/cursorUndo/register.js';
import 'monaco-editor/features/dnd/register.js';
import 'monaco-editor/features/find/register.js';
import 'monaco-editor/features/folding/register.js';
import 'monaco-editor/features/gotoLine/register.js';
// Go to symbol in the file (`editor.action.quickOutline`, keymaps of issue #28), from the
// document symbols of the language servers.
import 'monaco-editor/features/quickOutline/register.js';
import 'monaco-editor/features/hover/register.js';
import 'monaco-editor/features/indentation/register.js';
// Parameter names and inferred types from the language servers (lsp.ts).
import 'monaco-editor/features/inlayHints/register.js';
import 'monaco-editor/features/lineSelection/register.js';
import 'monaco-editor/features/linesOperations/register.js';
import 'monaco-editor/features/links/register.js';
import 'monaco-editor/features/longLinesHelper/register.js';
import 'monaco-editor/features/multicursor/register.js';
import 'monaco-editor/features/readOnlyMessage/register.js';
import 'monaco-editor/features/smartSelect/register.js';
import 'monaco-editor/features/stickyScroll/register.js';
import 'monaco-editor/features/toggleTabFocusMode/register.js';
import 'monaco-editor/features/unicodeHighlighter/register.js';
import 'monaco-editor/features/wordHighlighter/register.js';
import 'monaco-editor/features/wordOperations/register.js';
import 'monaco-editor/features/wordPartOperations/register.js';
// Language features of the LSP bridge (lsp.ts, issue #25): suggestions (and their snippets),
// signature help, go to definition / implementation and references (peek), symbols, markers
// navigation, semantic tokens.
import 'monaco-editor/features/suggest/register.js';
// The suggest widget itself: `features/suggest` only registers its inline variant (the full
// set gets it through inline completions, not loaded here).
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/features/snippet/register.js';
import 'monaco-editor/features/parameterHints/register.js';
import 'monaco-editor/features/gotoSymbol/register.js';
import 'monaco-editor/features/referenceSearch/register.js';
import 'monaco-editor/features/documentSymbols/register.js';
import 'monaco-editor/features/gotoError/register.js';
import 'monaco-editor/features/semanticTokens/register.js';
// Whole-document semantic tokens (`features/semanticTokens` only has the viewport ones).
import 'monaco-editor/editor/contrib/semanticTokens/browser/documentSemanticTokens.js';
// "Run | Debug" over the tests (tests.ts, issue #45).
import 'monaco-editor/features/codelens/register.js';
// Light bulb, quick fixes and refactorings, formatting (codeActions.ts, formatting.ts, issue #50).
import 'monaco-editor/features/codeAction/register.js';
// Colour swatches and Monaco's picker on CSS, XAML and code colours (devTools.ts).
import 'monaco-editor/features/colorPicker/register.js';
import 'monaco-editor/features/format/register.js';
import { installReferencesPeekLayout } from './referencesPeek';

// References peek: list on the left, preview on the right (referencesPeek.ts).
installReferencesPeekLayout();

// One worker only, the editor's own (links, Unicode highlighting, diffs later): no language
// service runs in a Monaco worker.
self.MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

export { monaco };

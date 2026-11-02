// The one module that loads Monaco (ADR 0001), always through a lazy chunk (the editor area is
// `React.lazy`): the core API and a chosen set of editor features, without Monaco's own
// languages (Monarch tokenisers, TypeScript / JSON / CSS / HTML services and their workers).
// Highlighting comes from TextMate grammars (textmate.ts); language features will come from
// the language servers through Baku's LSP bridge (M3).
import * as monaco from 'monaco-editor/editor/editor.api.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';

// Editor features (a subset of `features/register.all`): editing, navigation and find. Left
// out until a provider exists: suggestions, code actions, rename, symbols, formatting,
// inlay hints, code lens; and Monaco's command palette (F1 is the help of Baku).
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
import 'monaco-editor/features/hover/register.js';
import 'monaco-editor/features/indentation/register.js';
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

// One worker only, the editor's own (links, Unicode highlighting, diffs later): no language
// service runs in a Monaco worker.
self.MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

export { monaco };

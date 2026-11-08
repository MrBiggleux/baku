// Debugging in the editor (issue #42): breakpoints in the glyph margin (a click toggles one,
// a right click opens their menu, F9 / the preset's key toggles the one of the cursor's line),
// the line of the selected stack frame (the current statement when it is the top frame), and
// the value of an expression under the mouse while the program is paused (hover evaluation,
// merged with the language server's hover).
//
// Breakpoints live in store/breakpoints.ts by location; their decorations follow the edits
// (Monaco moves them with the text), and the moved lines go back to the store after a pause.
import { t } from '../i18n';
import { breakpointAt, breakpointLabel, lookOf, type Breakpoint } from '../lib/debug/breakpoints';
import { openMenu } from '../lib/contextMenu';
import { isDecompiled } from '../lib/decompiled';
import { breakpointsOf, useBreakpoints } from '../store/breakpoints';
import { focusedOf, frameLocation, useDebug } from '../store/debug';
import { notify } from '../store/toasts';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

/** Id of the "toggle breakpoint" action (keymaps: `EDITOR_COMMANDS.toggleBreakpoint`). */
export const TOGGLE_BREAKPOINT_ACTION = 'baku.toggleBreakpoint';
/** Run to cursor and set next statement (issue #73, `EDITOR_COMMANDS`). */
export const RUN_TO_CURSOR_ACTION = 'baku.runToCursor';
export const SET_NEXT_STATEMENT_ACTION = 'baku.setNextStatement';

type Model = monaco.editor.ITextModel;

/** Tab and location of a document's model (`baku://<tab id>/<path>`, editor/index.ts). */
function docOf(model: Model): { tabId: string; path: string } | null {
  if (model.uri.scheme !== 'baku') return null;
  return { tabId: model.uri.authority, path: model.uri.path.slice(1) };
}

const workspaceOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace ?? null;

/** Decoration ids of each model: its breakpoints (by breakpoint id), its frame line. */
interface ModelDecorations {
  breakpoints: Map<string, string>;
  frame: string[];
  moveTimer: ReturnType<typeof setTimeout> | null;
}
const decorations = new Map<Model, ModelDecorations>();

function stateOf(model: Model): ModelDecorations {
  let state = decorations.get(model);
  if (!state) {
    state = { breakpoints: new Map(), frame: [], moveTimer: null };
    decorations.set(model, state);
    model.onWillDispose(() => {
      if (state?.moveTimer) clearTimeout(state.moveTimer);
      decorations.delete(model);
    });
    // Edits move the decorations: the new lines go to the store once the typing pauses.
    model.onDidChangeContent(() => {
      const current = decorations.get(model);
      if (!current || !current.breakpoints.size) return;
      if (current.moveTimer) clearTimeout(current.moveTimer);
      current.moveTimer = setTimeout(() => {
        current.moveTimer = null;
        storeMovedLines(model, current);
      }, 250);
    });
  }
  return state;
}

function storeMovedLines(model: Model, state: ModelDecorations) {
  const doc = docOf(model);
  const workspace = doc && workspaceOf(doc.tabId);
  if (!doc || !workspace || model.isDisposed()) return;
  const lines = new Map<string, number>();
  for (const [id, decoration] of state.breakpoints) {
    const range = model.getDecorationRange(decoration);
    if (range) lines.set(id, range.startLineNumber);
  }
  useBreakpoints.getState().moveLines(workspace.path, lines);
}

const HOVER: Record<ReturnType<typeof lookOf>, Parameters<typeof t>[0]> = {
  breakpoint: 'debug.breakpoints.looks.breakpoint',
  conditional: 'debug.breakpoints.looks.conditional',
  logpoint: 'debug.breakpoints.looks.logpoint',
  disabled: 'debug.breakpoints.looks.disabled',
  unverified: 'debug.breakpoints.looks.unverified',
};

function hoverOf(breakpoint: Breakpoint, look: ReturnType<typeof lookOf>, message?: string) {
  const parts = [t(HOVER[look])];
  if (breakpoint.condition)
    parts.push(t('debug.breakpoints.when', { condition: breakpoint.condition }));
  if (breakpoint.hitCondition)
    parts.push(t('debug.breakpoints.hits', { hits: breakpoint.hitCondition }));
  if (breakpoint.logMessage)
    parts.push(t('debug.breakpoints.logs', { message: breakpoint.logMessage }));
  if (message) parts.push(message);
  return parts.join('\n\n');
}

/** Draws the breakpoints of a model. */
function renderBreakpoints(model: Model) {
  const doc = docOf(model);
  if (!doc || model.isDisposed()) return;
  const workspace = workspaceOf(doc.tabId);
  const state = stateOf(model);
  const list = workspace
    ? breakpointsOf(workspace.path).breakpoints.filter((b) => b.path === doc.path)
    : [];
  const { runtime } = useBreakpoints.getState();
  const old = [...state.breakpoints.values()];
  const lineCount = model.getLineCount();
  const shown = list.filter((b) => b.line <= lineCount);
  const ids = model.deltaDecorations(
    old,
    shown.map((b) => {
      const look = lookOf(b, runtime[b.id]);
      return {
        range: new monaco.Range(b.line, 1, b.line, 1),
        options: {
          glyphMarginClassName: `bp-glyph bp-${look}`,
          glyphMarginHoverMessage: { value: hoverOf(b, look, runtime[b.id]?.message) },
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          zIndex: 1,
        },
      };
    }),
  );
  state.breakpoints = new Map(shown.map((b, i) => [b.id, ids[i]]));
}

/** Draws the line of the selected frame in a model (none when it is elsewhere). */
function renderFrame(model: Model) {
  const doc = docOf(model);
  if (!doc || model.isDisposed()) return;
  const state = stateOf(model);
  const session = focusedOf(useDebug.getState().tabs[doc.tabId]);
  const frame =
    session?.status === 'stopped'
      ? session.frames.find((f) => f.id === session.frameId)
      : undefined;
  const here = frame && frameLocation(workspaceOf(doc.tabId), frame) === doc.path;
  const top = here && frame === session?.frames[0];
  state.frame = model.deltaDecorations(
    state.frame,
    here && frame.line <= model.getLineCount()
      ? [
          {
            range: new monaco.Range(frame.line, 1, frame.line, 1),
            options: {
              isWholeLine: true,
              className: top ? 'debug-current-line' : 'debug-frame-line',
              glyphMarginClassName: top ? 'debug-arrow debug-arrow-top' : 'debug-arrow',
              glyphMarginHoverMessage: {
                value: t(top ? 'debug.editor.currentLine' : 'debug.editor.frameLine'),
              },
              zIndex: 2,
            },
          },
        ]
      : [],
  );
}

const models = () => monaco.editor.getModels().filter((m) => docOf(m));

// Breakpoints changed (added, edited, verified by the session): every document again (a few
// models, a few decorations each).
useBreakpoints.subscribe((state, previous) => {
  if (state.workspaces === previous.workspaces && state.runtime === previous.runtime) return;
  for (const model of models()) renderBreakpoints(model);
});
useDebug.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  for (const model of models()) {
    const doc = docOf(model)!;
    if (focusedOf(state.tabs[doc.tabId]) !== focusedOf(previous.tabs[doc.tabId]))
      renderFrame(model);
  }
});
monaco.editor.onDidCreateModel((model) => {
  // After the facade has set its URI and text (same tick).
  queueMicrotask(() => {
    renderBreakpoints(model);
    renderFrame(model);
  });
});

/**
 * Documents of assemblies the debugger stops in (sources of generated symbols, ADR 0015), by
 * `<tab id>\0<location>`; the other decompiled documents take no breakpoint.
 */
const debuggable = new Set<string>();

/** Whether a loaded document of an assembly is a source of generated symbols. */
export function setDebuggable(tabId: string, path: string, value: boolean) {
  const key = `${tabId}\0${path}`;
  if (value) debuggable.add(key);
  else debuggable.delete(key);
}

/** Toggles the breakpoint of a line of a model. */
function toggle(model: Model, line: number) {
  const doc = docOf(model);
  const workspace = doc && workspaceOf(doc.tabId);
  if (!doc || !workspace) return;
  const adding = !breakpointAt(breakpointsOf(workspace.path).breakpoints, doc.path, line);
  // Decompiled code without generated symbols: the debugger could never stop there (its
  // lines are not the PDB's), so it tells how to get them instead.
  if (adding && isDecompiled(doc.path) && !debuggable.has(`${doc.tabId}\0${doc.path}`)) {
    notify.info(t('assemblies.symbols.hint'));
    return;
  }
  useBreakpoints.getState().toggle(workspace.path, doc.path, line);
}

/** Menu of the glyph margin of a line: add, edit, disable or remove its breakpoint. */
function gutterMenu(model: Model, line: number, event: MouseEvent) {
  const doc = docOf(model);
  const workspace = doc && workspaceOf(doc.tabId);
  if (!doc || !workspace) return;
  const store = useBreakpoints.getState();
  const existing = breakpointAt(breakpointsOf(workspace.path).breakpoints, doc.path, line);
  const edit = (focus?: 'condition' | 'hit' | 'log') =>
    store.edit({
      workspace: workspace.path,
      id: existing?.id ?? null,
      path: doc.path,
      line,
      focus,
    });
  openMenu(
    event,
    existing
      ? [
          `#${breakpointLabel(existing)}`,
          { label: t('debug.breakpoints.edit'), onClick: () => edit() },
          {
            label: t(existing.enabled ? 'debug.breakpoints.disable' : 'debug.breakpoints.enable'),
            onClick: () =>
              store.update(workspace.path, existing.id, { enabled: !existing.enabled }),
          },
          '-',
          {
            label: t('debug.breakpoints.remove'),
            danger: true,
            onClick: () => store.remove(workspace.path, [existing.id]),
          },
        ]
      : [
          {
            label: t('debug.breakpoints.add'),
            shortcut: 'toggleBreakpoint',
            onClick: () => toggle(model, line),
          },
          { label: t('debug.breakpoints.addConditional'), onClick: () => edit('condition') },
          { label: t('debug.breakpoints.addLogpoint'), onClick: () => edit('log') },
        ],
  );
}

/** Expression under the mouse: the identifier and the members before it (`order.Total`). */
export function expressionAt(
  text: string,
  column: number,
): { expression: string; start: number; end: number } | null {
  const index = column - 1;
  const isWord = (c: string | undefined) => !!c && /[\w$]/.test(c);
  if (!isWord(text[index])) return null;
  let end = index;
  while (isWord(text[end + 1])) end++;
  let start = index;
  for (;;) {
    while (isWord(text[start - 1])) start--;
    // `a.b`, `a?.b`, `this.a`: members before the word.
    if (text[start - 1] === '.' && isWord(text[start - 2])) start -= 1;
    else if (text[start - 1] === '.' && text[start - 2] === '?' && isWord(text[start - 3]))
      start -= 2;
    else break;
  }
  const expression = text.slice(start, end + 1);
  if (/^\d/.test(expression)) return null;
  return { expression, start: start + 1, end: end + 2 };
}

// Value under the mouse while paused, after the language server's hover: .NET languages, and
// JavaScript / TypeScript under js-debug (issue #43).
const HOVER_LANGUAGES = [
  'csharp',
  'fsharp',
  'vb',
  'typescript',
  'angular-ts',
  'typescriptreact',
  'javascript',
  'javascriptreact',
];
monaco.languages.registerHoverProvider(HOVER_LANGUAGES, {
  async provideHover(model, position) {
    const doc = docOf(model);

    const session = doc && focusedOf(useDebug.getState().tabs[doc.tabId]);
    if (!doc || session?.status !== 'stopped') return null;
    const found = expressionAt(model.getLineContent(position.lineNumber), position.column);
    if (!found) return null;
    try {
      const result = await useDebug.getState().evaluate(doc.tabId, found.expression, 'hover');
      const type = result.type ? `\n\n*${result.type}*` : '';
      return {
        range: new monaco.Range(position.lineNumber, found.start, position.lineNumber, found.end),
        contents: [
          { value: `\`${found.expression}\` = \`${result.result.replace(/`/g, "'")}\`${type}` },
        ],
      };
    } catch {
      return null;
    }
  },
});

// F9 (or the preset's key) in the editor; also in its context menu.
monaco.editor.addEditorAction({
  id: TOGGLE_BREAKPOINT_ACTION,
  label: t('debug.breakpoints.toggle'),
  contextMenuGroupId: '2_debug',
  contextMenuOrder: 1,
  run: (editor) => {
    const model = editor.getModel();
    const position = editor.getPosition();
    if (model && position) toggle(model, position.lineNumber);
  },
});

// Issue #73: run to the cursor's line (debugging starts first when nothing runs), and move the
// next statement there (only when the adapter supports `gotoTargets`: the store says why not).
for (const [id, label, order, run] of [
  [
    RUN_TO_CURSOR_ACTION,
    t('debug.runToCursor'),
    2,
    (tabId: string, path: string, line: number) =>
      useDebug.getState().runToCursor(tabId, path, line),
  ],
  [
    SET_NEXT_STATEMENT_ACTION,
    t('debug.setNext.title'),
    3,
    (tabId: string, path: string, line: number) =>
      useDebug.getState().setNextStatement(tabId, path, line),
  ],
] as const)
  monaco.editor.addEditorAction({
    id,
    label,
    contextMenuGroupId: '2_debug',
    contextMenuOrder: order,
    run: (editor) => {
      const model = editor.getModel();
      const doc = model && docOf(model);
      const position = editor.getPosition();
      if (doc && position) void run(doc.tabId, doc.path, position.lineNumber);
    },
  });

/** Mouse in the glyph margin of an editor: click toggles, right click opens the menu. */
export function installDebugGutter(editor: monaco.editor.IStandaloneCodeEditor) {
  const GLYPH = monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN;
  editor.onMouseDown((e) => {
    const model = editor.getModel();
    const line = e.target.position?.lineNumber;
    if (e.target.type !== GLYPH || !model || !line) return;
    if (e.event.rightButton) gutterMenu(model, line, e.event.browserEvent);
    else if (e.event.leftButton && e.event.shiftKey) {
      const doc = docOf(model);
      const workspace = doc && workspaceOf(doc.tabId);
      const existing =
        workspace && breakpointAt(breakpointsOf(workspace.path).breakpoints, doc.path, line);
      if (doc && workspace)
        useBreakpoints.getState().edit({
          workspace: workspace.path,
          id: existing?.id ?? null,
          path: doc.path,
          line,
        });
    } else if (e.event.leftButton) toggle(model, line);
  });
  // A pale dot where a click would add a breakpoint.
  let hint: { model: Model; ids: string[] } | null = null;
  const clearHint = () => {
    if (hint && !hint.model.isDisposed()) hint.model.deltaDecorations(hint.ids, []);
    hint = null;
  };
  editor.onMouseMove((e) => {
    const model = editor.getModel();
    const line = e.target.position?.lineNumber;
    if (e.target.type !== GLYPH || !model || !line) {
      clearHint();
      return;
    }
    const state = stateOf(model);
    const taken = [...state.breakpoints.values()].some(
      (id) => model.getDecorationRange(id)?.startLineNumber === line,
    );
    const ids = model.deltaDecorations(
      hint?.model === model ? hint.ids : [],
      taken
        ? []
        : [
            {
              range: new monaco.Range(line, 1, line, 1),
              options: { glyphMarginClassName: 'bp-glyph bp-hint' },
            },
          ],
    );
    if (hint && hint.model !== model) clearHint();
    hint = { model, ids };
  });
  editor.onMouseLeave(clearHint);
}

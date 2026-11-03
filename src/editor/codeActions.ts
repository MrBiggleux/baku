// Code actions (issue #50): quick fixes, refactorings and source actions of the language servers
// in Monaco's light bulb menu (Alt+Enter, `baku.codeActions`; Monaco's own Ctrl+., "Refactor…"
// and "Source Action…" too). The answer of `textDocument/codeAction` is flattened by
// lib/codeActions.ts (Roslyn's nested actions and "fix all" scopes); Monaco only gets titles and
// a command of Baku's (`baku.applyCodeAction`), so that choosing one runs Baku's own steps:
//
// 1. resolve it if the server gave it without its edit (`codeAction/resolve`, or Roslyn's
//    `codeAction/resolveFixAll`), on the version of the text it was offered for;
// 2. apply its `WorkspaceEdit`: one file directly (an open document as one undo step, another
//    file on the disk), several files through the rename preview (#41);
// 3. run its command (`workspace/executeCommand`): the edits the server applies meanwhile come
//    back with the answer and are applied the same way; a rename it asks for afterwards
//    (typescript-language-server's extractions) opens the rename dialog on the new name.
import { t } from '../i18n';
import {
  codeActionItems,
  diagnosticsIn,
  editFiles,
  isCommandResult,
  ROSLYN_FIX_ALL,
  ROSLYN_NESTED,
  type CodeActionItem,
  type CommandResult,
  type LspCodeAction,
  type LspCommand,
} from '../lib/codeActions';
import { fromServerKeyPath } from '../lib/locations';
import { lineChanges } from '../lib/rename';
import { useRename } from '../store/rename';
import { notify } from '../store/toasts';
import { capabilitiesOf, docOf, lspDiagnostics, onLanguage, request, type Doc } from './lsp';
import { toPosition, type LspDiagnostic } from './lspConvert';
import { monaco } from './monaco';
import { applyFileEdits, renameAt, textOf } from './rename';

/** Id of the "show code actions" action (keymaps: `EDITOR_COMMANDS.codeActions`). */
export const CODE_ACTIONS_ACTION = 'baku.codeActions';
const APPLY_COMMAND = 'baku.applyCodeAction';
/** Kinds of actions of the C# and TypeScript servers. */
const PROVIDED_KINDS = [
  'quickfix',
  'refactor',
  'refactor.extract',
  'refactor.inline',
  'refactor.move',
  'refactor.rewrite',
  'source',
  'source.organizeImports',
  'source.fixAll',
];
/** Actions kept for the menus shown (Monaco gives back their id when one is chosen). */
const MAX_OFFERED = 400;

const offered = new Map<
  number,
  { item: CodeActionItem; model: monaco.editor.ITextModel; version: number }
>();
let nextId = 1;

const toLspRange = (range: monaco.IRange) => ({
  start: toPosition(range.startLineNumber, range.startColumn),
  end: toPosition(range.endLineNumber, range.endColumn),
});

/** Name of a "fix all" scope of Roslyn. */
function scopeLabel(flavor: string) {
  const key = flavor.toLowerCase();
  return key === 'document' || key === 'project' || key === 'solution'
    ? t(`editor.codeActions.scopes.${key}`)
    : flavor;
}

/** The markers of a model that are the given LSP diagnostics (Monaco links them to the fix). */
function markersOf(model: monaco.editor.ITextModel, diagnostics: LspDiagnostic[]) {
  if (!diagnostics.length) return undefined;
  return monaco.editor
    .getModelMarkers({ resource: model.uri, owner: 'lsp' })
    .filter((m) =>
      diagnostics.some(
        (d) =>
          d.message === m.message &&
          d.range.start.line + 1 === m.startLineNumber &&
          d.range.start.character + 1 === m.startColumn,
      ),
    );
}

onLanguage((language) => {
  monaco.languages.registerCodeActionProvider(
    language,
    {
      async provideCodeActions(model, range, context, token) {
        const doc = docOf(model);
        if (!doc?.opened) return null;
        const version = model.getVersionId();
        const lspRange = toLspRange(range);
        const answer = await request(
          model,
          'textDocument/codeAction',
          {
            range: lspRange,
            context: {
              diagnostics: diagnosticsIn(lspDiagnostics.get(model.uri.toString()) ?? [], lspRange),
              only: context.only ? [context.only] : undefined,
              triggerKind:
                context.trigger === monaco.languages.CodeActionTriggerType.Invoke ? 1 : 2,
            },
          },
          token,
        );
        if (!answer || token.isCancellationRequested) return null;
        const provider = (await capabilitiesOf(doc))?.codeActionProvider;
        const resolvable =
          !!provider &&
          typeof provider === 'object' &&
          !!(provider as { resolveProvider?: boolean }).resolveProvider;
        const actions = codeActionItems(answer, scopeLabel, resolvable).map(
          (item): monaco.languages.CodeAction => {
            const id = nextId++;
            offered.set(id, { item, model, version });
            return {
              title: item.title,
              kind: item.kind,
              isPreferred: item.isPreferred,
              disabled: item.disabled,
              diagnostics: markersOf(model, item.diagnostics),
              command: { id: APPLY_COMMAND, title: item.title, arguments: [id] },
            };
          },
        );
        // Oldest first: a Map keeps the order of insertion.
        for (const id of offered.keys()) {
          if (offered.size <= MAX_OFFERED) break;
          offered.delete(id);
        }
        return { actions, dispose() {} };
      },
    },
    // Known before the server answers: Monaco offers "Refactor…", "Source Action…" and
    // "Organize Imports" for these kinds.
    { providedCodeActionKinds: PROVIDED_KINDS },
  );
});

/** The editor showing a model (to give the focus back, or to rename in it). */
const editorOf = (model: monaco.editor.ITextModel) =>
  monaco.editor.getEditors().find((e) => e.getModel() === model);

/**
 * Applies `WorkspaceEdit`s of the server of `doc`: one file at once, several after the preview
 * of the rename dialog. Resolves to false when nothing was applied (cancelled, failed).
 */
async function applyEdits(doc: Doc, edits: readonly unknown[], title: string): Promise<boolean> {
  const { files, outside } = editFiles(edits, doc.language);
  if (!files.length) return true;
  if (files.length === 1 && !outside) {
    const failed = await applyFileEdits(doc, files);
    if (failed.length) notify.error(t('editor.codeActions.failed', { title }), failed.join('\n'));
    return !failed.length;
  }
  const previews = await Promise.all(
    files.map(async (file) => {
      const { text, open } = await textOf(doc, file.path);
      return { ...file, open, changes: lineChanges(text, file.edits) };
    }),
  );
  return new Promise<boolean>((resolve) => {
    let applied = false;
    useRename.getState().start({
      tabId: doc.tabId,
      path: doc.path,
      placeholder: '',
      preview: { title, files: previews, outside },
      edits: async () => ({ files: previews, outside }),
      async apply(kept) {
        const failed = await applyFileEdits(doc, kept);
        applied = !failed.length;
        return failed;
      },
      done() {
        editorOf(doc.model)?.focus();
        resolve(applied);
      },
    });
  });
}

/** Runs a server command; the edits it applied come back with its answer. */
async function runCommand(doc: Doc, command: LspCommand, title: string) {
  const answer = await request<CommandResult>(doc.model, 'workspace/executeCommand', {
    command: command.command,
    arguments: command.arguments ?? [],
  });
  if (!isCommandResult(answer)) return;
  if (answer.edits.length && !(await applyEdits(doc, answer.edits, title))) return;
  const rename = answer.rename;
  const path =
    rename?.textDocument.path && fromServerKeyPath(doc.language, rename.textDocument.path);
  const editor = editorOf(doc.model);
  if (rename && path === doc.path && editor) {
    // The new symbol (extracted constant, function): renamed at once, as in VS Code.
    editor.setPosition({
      lineNumber: rename.position.line + 1,
      column: rename.position.character + 1,
    });
    await renameAt(editor);
  }
}

/** Runs the action chosen in a menu (`baku.applyCodeAction`). */
async function run(id: number) {
  const offer = offered.get(id);
  if (!offer) return;
  const { item, model, version } = offer;
  const doc = docOf(model);
  if (!doc?.opened || item.disabled) return;
  const changed = () => model.isDisposed() || model.getVersionId() !== version;
  if (changed()) {
    notify.info(t('editor.codeActions.changed'));
    return;
  }
  let { edit, command } = item;
  if (item.resolve) {
    const resolved = await request<LspCodeAction>(
      model,
      item.resolve.method,
      item.resolve.params as Record<string, unknown>,
    );
    if (!resolved) {
      notify.error(t('editor.codeActions.failed', { title: item.title }));
      return;
    }
    edit = resolved.edit;
    const next = resolved.command;
    // A resolved Roslyn action keeps its client command (nested, fix all): nothing to run.
    if (
      next &&
      typeof next === 'object' &&
      next.command !== ROSLYN_NESTED &&
      next.command !== ROSLYN_FIX_ALL
    )
      command = next;
  }
  if (changed()) {
    notify.info(t('editor.codeActions.changed'));
    return;
  }
  if (edit !== undefined && !(await applyEdits(doc, [edit], item.title))) return;
  if (command) await runCommand(doc, command, item.title);
}

monaco.editor.registerCommand(APPLY_COMMAND, (_accessor, id: number) => void run(id));

// Alt+Enter (`EDITOR_COMMANDS.codeActions`), also in the context menu: Monaco's menu of every
// kind of action at the cursor or the selection.
monaco.editor.addEditorAction({
  id: CODE_ACTIONS_ACTION,
  label: t('editor.codeActions.action'),
  contextMenuGroupId: '1_modification',
  contextMenuOrder: 1.2,
  run: (editor) => editor.trigger('keyboard', 'editor.action.quickFix', null),
});

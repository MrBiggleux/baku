// Code actions (issue #50): the answers of `textDocument/codeAction` as a flat list of actions
// to show in the light bulb menu, each with what running it takes. Pure, tested against
// answers recorded from the real servers (fixtures/, crates/baku-core/tests/{roslyn,typescript}.rs
// with `BAKU_LSP_RECORD`).
//
// - Roslyn LS gives its actions without their edit (`data` only: `codeAction/resolve` computes
//   it), groups variants under a parent whose command is `roslyn.client.nestedCodeAction`
//   (VS Code shows them in a second menu: here they are listed as "Parent › Variant"), and
//   offers "fix all" through `roslyn.client.fixAllCodeAction`, resolved for a scope
//   (`codeAction/resolveFixAll`: document, project, solution), one entry per scope.
// - typescript-language-server gives the edit with the action and a command to run afterwards
//   (`_typescript.applyCodeActionCommand`), or only a command (`_typescript.applyRefactoring`)
//   whose edit comes back through `workspace/applyEdit` (the engine collects it: `CommandResult`).
import type { LspDiagnostic } from '../editor/lspConvert';
import { workspaceEditFiles, type FileEdits } from './rename';

/** An LSP `Command`. */
export interface LspCommand {
  title?: string;
  command: string;
  arguments?: unknown[];
}

/** An LSP `CodeAction` (or a bare `Command`: `command` is then its name). */
export interface LspCodeAction {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  disabled?: { reason: string };
  diagnostics?: LspDiagnostic[];
  edit?: unknown;
  command?: LspCommand | string;
  arguments?: unknown[];
  data?: unknown;
}

/** An action of the menu and what choosing it runs: resolve, then the edit, then the command. */
export interface CodeActionItem {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  /** Why it cannot run here (shown greyed out). */
  disabled?: string;
  /** Diagnostics it fixes. */
  diagnostics: LspDiagnostic[];
  /** The `WorkspaceEdit`, when the server gave it with the action. */
  edit?: unknown;
  /** Asked for when it is chosen: the action with its edit (and maybe a command). */
  resolve?: { method: 'codeAction/resolve' | 'codeAction/resolveFixAll'; params: unknown };
  /** Run by the server after the edit (`workspace/executeCommand`). */
  command?: LspCommand;
}

export const ROSLYN_NESTED = 'roslyn.client.nestedCodeAction';
export const ROSLYN_FIX_ALL = 'roslyn.client.fixAllCodeAction';

/** Separator of a parent's title and its variant's. */
export const NESTED_SEPARATOR = ' › ';

interface RoslynData {
  NestedCodeActions?: LspCodeAction[];
  FixAllFlavors?: string[];
}

const firstArgument = (command: LspCommand) => (command.arguments?.[0] ?? {}) as RoslynData;

/**
 * The actions of an answer, in its order, flattened. `scope` names a "fix all" scope
 * (`Document`, `Project`, `Solution`); `resolvable`: the server resolves actions
 * (`codeActionProvider.resolveProvider`).
 */
export function codeActionItems(
  answer: unknown,
  scope: (flavor: string) => string,
  resolvable: boolean,
): CodeActionItem[] {
  if (!Array.isArray(answer)) return [];
  const out: CodeActionItem[] = [];
  const visit = (action: LspCodeAction, prefix: string, parentKind?: string) => {
    const title = prefix + action.title;
    const kind = action.kind ?? parentKind;
    const diagnostics = action.diagnostics ?? [];
    // A bare `Command`.
    if (typeof action.command === 'string') {
      out.push({
        title,
        kind,
        diagnostics,
        command: { command: action.command, arguments: action.arguments },
      });
      return;
    }
    const command = action.command;
    if (command?.command === ROSLYN_NESTED) {
      const children =
        firstArgument(command).NestedCodeActions ?? (action.data as RoslynData)?.NestedCodeActions;
      for (const child of children ?? []) visit(child, title + NESTED_SEPARATOR, kind);
      return;
    }
    if (command?.command === ROSLYN_FIX_ALL) {
      const data = firstArgument(command);
      for (const flavor of data.FixAllFlavors ?? [])
        out.push({
          title: title + NESTED_SEPARATOR + scope(flavor),
          kind,
          diagnostics,
          resolve: {
            method: 'codeAction/resolveFixAll',
            params: { title: action.title, data, scope: flavor },
          },
        });
      return;
    }
    out.push({
      title,
      kind,
      isPreferred: action.isPreferred,
      disabled: action.disabled?.reason,
      diagnostics,
      edit: action.edit,
      resolve:
        action.edit === undefined && action.data !== undefined && resolvable
          ? { method: 'codeAction/resolve', params: action }
          : undefined,
      command,
    });
  };
  for (const action of answer as LspCodeAction[])
    if (action && typeof action.title === 'string') visit(action, '');
  return out;
}

/** The answer of `workspace/executeCommand` through the engine: what the command asked for. */
export interface CommandResult {
  result: unknown;
  /** `workspace/applyEdit` of the server while the command ran (accepted, to apply now). */
  edits: unknown[];
  /** typescript-language-server's `_typescript.rename` after an extraction. */
  rename?: {
    textDocument: { path?: string };
    position: { line: number; character: number };
  } | null;
}

export const isCommandResult = (value: unknown): value is CommandResult =>
  !!value && typeof value === 'object' && Array.isArray((value as CommandResult).edits);

/**
 * The files of several `WorkspaceEdit`s (an action's, then its command's) of the server
 * `serverKey`, one entry per file in order of appearance; `outside`: files out of the
 * workspace (left alone).
 */
export function editFiles(
  edits: readonly unknown[],
  serverKey: string,
): { files: FileEdits[]; outside: number } {
  const files = new Map<string, FileEdits>();
  let outside = 0;
  for (const edit of edits) {
    const part = workspaceEditFiles(edit, serverKey);
    outside += part.outside;
    for (const file of part.files) {
      const existing = files.get(file.path);
      if (existing) existing.edits.push(...file.edits);
      else files.set(file.path, { path: file.path, edits: [...file.edits] });
    }
  }
  return { files: [...files.values()], outside };
}

/** The diagnostics of a document that touch a range (0-based, as LSP), sent with the request. */
export function diagnosticsIn(
  diagnostics: readonly LspDiagnostic[],
  range: { start: { line: number; character: number }; end: { line: number; character: number } },
): LspDiagnostic[] {
  const before = (a: { line: number; character: number }, b: { line: number; character: number }) =>
    a.line < b.line || (a.line === b.line && a.character < b.character);
  return diagnostics.filter(
    (d) => !before(d.range.end, range.start) && !before(range.end, d.range.start),
  );
}

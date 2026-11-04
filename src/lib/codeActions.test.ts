// Code actions against answers recorded from the real servers (Roslyn LS 5.13 and
// typescript-language-server 6.0.2 with TypeScript 6.0.3, through the engine: `path` next to
// every URI, edits as `documentChanges`). Recorded by the integration tests of baku-core with
// `BAKU_LSP_RECORD=<dir>`, then trimmed.
import { describe, expect, it } from 'vitest';
import {
  codeActionItems,
  diagnosticsIn,
  editFiles,
  isCommandResult,
  NESTED_SEPARATOR,
} from './codeActions';
import roslyn from './fixtures/roslyn-code-actions.json';
import typescript from './fixtures/typescript-code-actions.json';

const scope = (flavor: string) => flavor.toLowerCase();

describe('Roslyn code actions', () => {
  it('resolves quick fixes that come without their edit', () => {
    const items = codeActionItems(roslyn.quickFixes, scope, true);
    expect(items.map((i) => i.title)).toEqual(['using System.Text;', 'System.Text.StringBuilder']);
    expect(items[0]).toMatchObject({ kind: 'quickfix', edit: undefined });
    expect(items[0].resolve?.method).toBe('codeAction/resolve');
    expect(items[0].diagnostics[0].code).toBe('CS0246');
    // Without a resolve provider, nothing to ask: the action has nothing to apply.
    expect(codeActionItems(roslyn.quickFixes, scope, false)[0].resolve).toBeUndefined();
  });

  it('applies the edit of a resolved action', () => {
    const { files, outside } = editFiles([roslyn.resolved.edit], 'csharp');
    expect(outside).toBe(0);
    expect(files).toEqual([
      {
        path: 'Hello/Program.cs',
        edits: [
          {
            range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
            newText: 'using System.Text;\n\n',
          },
        ],
      },
    ]);
  });

  it('lists the variants of a nested action under their parent', () => {
    const items = codeActionItems(roslyn.refactors, scope, true);
    expect(items.map((i) => i.title)).toEqual([
      `Introduce local${NESTED_SEPARATOR}Introduce local for 'Answer()'`,
      `Introduce local${NESTED_SEPARATOR}Introduce local for all occurrences of 'Answer()'`,
      'Extract method',
    ]);
    // A variant is resolved by itself (its `CodeActionPath` names the parent).
    const params = items[0].resolve?.params as { data: { CodeActionPath: string[] } };
    expect(params.data.CodeActionPath).toEqual([
      'Introduce local',
      "Introduce local for 'Answer()'",
    ]);
    expect(items[0].kind).toBe('refactor');
    expect(items[2].kind).toBe('refactor.extract');
  });

  it('offers "fix all" once per scope', () => {
    const items = codeActionItems(roslyn.fixAll, scope, true);
    expect(items.map((i) => i.title)).toEqual([
      'Remove unnecessary usings',
      `Fix All: Remove unnecessary usings${NESTED_SEPARATOR}document`,
      `Fix All: Remove unnecessary usings${NESTED_SEPARATOR}project`,
      `Fix All: Remove unnecessary usings${NESTED_SEPARATOR}solution`,
    ]);
    expect(items[3].resolve).toMatchObject({
      method: 'codeAction/resolveFixAll',
      params: { title: 'Fix All: Remove unnecessary usings', scope: 'Solution' },
    });
  });
});

describe('TypeScript code actions', () => {
  it('keeps the edit and the command of a quick fix, and why an action is disabled', () => {
    const [fix, disabled] = codeActionItems(typescript.quickFixes, scope, false);
    expect(fix.title).toBe('Add import from "./util"');
    expect(fix.isPreferred).toBe(true);
    expect(fix.resolve).toBeUndefined();
    expect(fix.command?.command).toBe('_typescript.applyCodeActionCommand');
    expect(editFiles([fix.edit], 'typescript').files[0]).toMatchObject({ path: 'src/use.ts' });
    expect(disabled.disabled).toMatch(/./);
  });

  it('runs a refactoring as a command, then applies what it asked for', () => {
    const [extract] = codeActionItems(typescript.refactors, scope, false);
    expect(extract.edit).toBeUndefined();
    expect(extract.command?.command).toBe('_typescript.applyRefactoring');
    expect(isCommandResult(typescript.command)).toBe(true);
    expect(isCommandResult(null)).toBe(false);
    const { files } = editFiles(typescript.command.edits, 'typescript');
    expect(files[0].edits.map((e) => e.newText)).toEqual([
      "const newLocal = greet('Ada');\n",
      'newLocal',
    ]);
    expect(typescript.command.rename?.position).toEqual({ line: 1, character: 20 });
  });

  it('organises imports with the edit of the action', () => {
    const [organize] = codeActionItems(typescript.organize, scope, false);
    expect(organize.kind).toBe('source.organizeImports.ts');
    expect(editFiles([organize.edit], 'typescript').files[0].path).toBe('src/imports.ts');
  });

  it('merges the edits of one file and maps attached folders', () => {
    const edit = (path: string, newText: string) => ({
      documentChanges: [
        {
          textDocument: { path },
          edits: [
            {
              range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
              newText,
            },
          ],
        },
      ],
    });
    const { files, outside } = editFiles(
      [edit('src/a.ts', 'x'), edit('src/a.ts', 'y'), edit('/elsewhere/b.ts', 'z')],
      'typescript@ui',
    );
    expect(files).toEqual([{ path: '@ui/src/a.ts', edits: expect.any(Array) }]);
    expect(files[0].edits).toHaveLength(2);
    expect(outside).toBe(1);
  });
});

describe('diagnosticsIn', () => {
  it('keeps the diagnostics touching the range', () => {
    const at = (line: number, start: number, end: number) => ({
      range: { start: { line, character: start }, end: { line, character: end } },
      message: `${line}:${start}`,
    });
    const all = [at(1, 0, 4), at(2, 5, 9), at(4, 0, 1)];
    const range = { start: { line: 2, character: 9 }, end: { line: 3, character: 0 } };
    expect(diagnosticsIn(all, range).map((d) => d.message)).toEqual(['2:5']);
  });
});

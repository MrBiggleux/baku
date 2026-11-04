import { describe, expect, it } from 'vitest';
import { applyEdits, lineChanges, workspaceEditFiles, type LspTextEdit } from './rename';

const edit = (line: number, start: number, end: number, newText: string): LspTextEdit => ({
  range: { start: { line, character: start }, end: { line, character: end } },
  newText,
});

describe('rename edits', () => {
  it('reads the files of a WorkspaceEdit, one entry per file', () => {
    const { files, outside } = workspaceEditFiles(
      {
        documentChanges: [
          { textDocument: { path: 'src/A.cs', version: 1 }, edits: [edit(0, 0, 1, 'B')] },
          { textDocument: { path: '/elsewhere/C.cs' }, edits: [edit(0, 0, 1, 'B')] },
          { textDocument: { path: 'src/A.cs' }, edits: [edit(2, 0, 1, 'B')] },
          { kind: 'rename', oldUri: 'x', newUri: 'y' },
          { textDocument: { path: 'src/Empty.cs' }, edits: [] },
        ],
      },
      'csharp',
    );
    expect(files).toEqual([{ path: 'src/A.cs', edits: [edit(0, 0, 1, 'B'), edit(2, 0, 1, 'B')] }]);
    expect(outside).toBe(1);
    expect(workspaceEditFiles(null, 'csharp')).toEqual({ files: [], outside: 0 });
  });

  it('applies edits from the end, whatever their order', () => {
    const text = 'var order = new Order();\r\nreturn order;\n';
    const edits = [edit(1, 7, 12, 'purchase'), edit(0, 4, 9, 'purchase')];
    expect(applyEdits(text, edits)).toBe('var purchase = new Order();\r\nreturn purchase;\n');
  });

  it('shows each changed line before and after', () => {
    const text = 'var order = new Order();\norder.Add(order);\nreturn order;';
    const edits = [
      edit(0, 4, 9, 'o'),
      edit(1, 0, 5, 'o'),
      edit(1, 10, 15, 'o'),
      edit(2, 7, 12, 'o'),
    ];
    expect(lineChanges(text, edits)).toEqual([
      { line: 1, before: 'var order = new Order();', after: 'var o = new Order();' },
      { line: 2, before: 'order.Add(order);', after: 'o.Add(o);' },
      { line: 3, before: 'return order;', after: 'return o;' },
    ]);
  });
});

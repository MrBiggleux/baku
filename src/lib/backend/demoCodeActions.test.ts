import { describe, expect, it } from 'vitest';
import { codeActionItems, editFiles } from '../codeActions';
import { applyEdits } from '../rename';
import { demoCodeActions, demoFormat } from './demoCodeActions';

const ORDER = `public class Order
{
    public static Order Create(Guid customerId) => new(Guid.NewGuid(), customerId);
}
`;
const CONTROLLER = `public class OrdersController
{
    public void Post() { var order = Order.Create(request.CustomerId); }
}
`;

const context = (text: string) => ({
  root: '/demo',
  path: 'Order.cs',
  text,
  typescript: false,
  sources: async () => [
    { path: 'Order.cs', text },
    { path: 'OrdersController.cs', text: CONTROLLER },
  ],
});
const range = (text: string, needle: string) => {
  const at = text.indexOf(needle);
  const line = text.slice(0, at).split('\n').length - 1;
  const character = at - text.lastIndexOf('\n', at - 1) - 1;
  return {
    start: { line, character },
    end: { line, character: character + needle.length },
  };
};

describe('demo code actions', () => {
  it('nests the refactorings of a selection as Roslyn does, and resolves them', async () => {
    const answer = await demoCodeActions(context(ORDER), 'textDocument/codeAction', {
      range: range(ORDER, 'Guid.NewGuid()'),
      context: { diagnostics: [] },
    });
    const items = codeActionItems(answer, (s) => s, true);
    const parameter = items.find((i) => i.title.endsWith('and update call sites directly'))!;
    expect(parameter.resolve?.method).toBe('codeAction/resolve');
    const resolved = (await demoCodeActions(
      context(ORDER),
      'codeAction/resolve',
      parameter.resolve!.params,
    )) as { edit: unknown };
    const { files } = editFiles([resolved.edit], 'csharp');
    expect(files.map((f) => f.path)).toEqual(['Order.cs', 'OrdersController.cs']);
    expect(applyEdits(ORDER, files[0].edits)).toContain(
      'Create(Guid customerId, Guid newGuid) => new(newGuid, customerId)',
    );
    expect(applyEdits(CONTROLLER, files[1].edits)).toContain(
      'Order.Create(request.CustomerId, Guid.NewGuid())',
    );
  });

  it('formats the lines of code, never strings', () => {
    const text = 'int   x = Foo( ) ;  \nvar s = "a   b";  \n';
    expect(applyEdits(text, demoFormat(text))).toBe('int x = Foo();\nvar s = "a   b";\n');
  });
});

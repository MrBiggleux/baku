import { describe, expect, it } from 'vitest';
import { firstLine, foldStack, parseException } from './exception';
import { bestSuffixMatch, fileNameOf } from './source';

const DOTNET = [
  'System.InvalidOperationException: Payment refused',
  '   at System.ThrowHelper.Throw()',
  '   at Contoso.Shop.Services.PaymentService.Pay(Order order) in /src/Contoso.Shop/Services/PaymentService.cs:line 42',
  '   at lambda_method42(Closure, Object, Object[])',
  '   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.Execute(ActionContext context)',
  '   at Microsoft.AspNetCore.Routing.EndpointMiddleware.Invoke(HttpContext context)',
  '   --- End of stack trace from previous location ---',
].join('\n');

describe('stack traces', () => {
  it('finds the frames and their locations', () => {
    const lines = parseException(DOTNET);
    expect(lines[0]).toMatchObject({ frame: false, external: false });
    expect(lines[1]).toMatchObject({ frame: true, external: true });
    expect(lines[2]).toMatchObject({ frame: true, external: false });
    expect(lines[2].location).toMatchObject({
      path: '/src/Contoso.Shop/Services/PaymentService.cs',
      line: 42,
    });
    expect(lines[6].frame).toBe(false);

    const node = parseException(
      'TypeError: x is undefined\n    at handler (/srv/app/routes.js:12:9)\n    at Layer.handle (/srv/app/node_modules/express/lib/router/layer.js:95:5)\n    at node:internal/process/task_queues:95:5',
    );
    expect(node[1]).toMatchObject({ external: false, location: { line: 12, column: 9 } });
    expect(node[2].external).toBe(true);
    expect(node[3].external).toBe(true);
  });

  it('folds the runs of framework frames', () => {
    const lines = parseException(DOTNET);
    const folded = foldStack(lines);
    expect(folded.map((i) => i.kind)).toEqual(['line', 'line', 'line', 'fold', 'line']);
    expect(folded[3]).toEqual({ kind: 'fold', start: 3, count: 3 });
    expect(foldStack(lines, true)).toHaveLength(lines.length);
    expect(firstLine('one\ntwo')).toBe('one');
  });

  it('brings a location of another machine back to the workspace', () => {
    const candidates = [
      'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      'tests/Fakes/OrdersController.cs',
      'src/Contoso.Shop.Api/Program.cs',
    ];
    expect(
      bestSuffixMatch('/src/Contoso.Shop.Api/Controllers/OrdersController.cs', candidates),
    ).toBe('src/Contoso.Shop.Api/Controllers/OrdersController.cs');
    expect(bestSuffixMatch('C:\\build\\Other\\Program.cs', candidates)).toBe(
      'src/Contoso.Shop.Api/Program.cs',
    );
    expect(bestSuffixMatch('/x/Missing.cs', candidates)).toBeNull();
    expect(fileNameOf('C:\\a\\b.cs')).toBe('b.cs');
  });
});

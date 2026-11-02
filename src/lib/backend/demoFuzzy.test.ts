// The same cases as the engine's (crates/baku-core/src/fuzzy.rs): both must rank alike.
import { describe, expect, it } from 'vitest';
import { bestPaths, scorePath } from './demoFuzzy';

const PATHS = [
  'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
  'src/Contoso.Shop.Api/Program.cs',
  'src/Contoso.Shop.Domain/Orders/Order.cs',
  'src/Contoso.Shop.Domain/Orders/OrderLine.cs',
  'src/Contoso.Shop.Web/src/app/orders/orders.component.ts',
  'docs/ordering.md',
  'README.md',
];
const rank = (query: string) => bestPaths(PATHS, query, 100).map((m) => m.path);

describe('fuzzy paths (demo mirror of baku_core::fuzzy)', () => {
  it('prefers the file name', () => {
    expect(rank('order')[0]).toBe('src/Contoso.Shop.Domain/Orders/Order.cs');
    expect(rank('program')[0]).toBe('src/Contoso.Shop.Api/Program.cs');
    expect(rank('readme')[0]).toBe('README.md');
  });

  it('camel humps and word starts', () => {
    expect(rank('oc')[0]).toBe('src/Contoso.Shop.Api/Controllers/OrdersController.cs');
    expect(rank('ol')[0]).toBe('src/Contoso.Shop.Domain/Orders/OrderLine.cs');
    expect(rank('ordcomp')[0]).toBe('src/Contoso.Shop.Web/src/app/orders/orders.component.ts');
  });

  it('path segments and several words', () => {
    expect(rank('domain/line')).toEqual(['src/Contoso.Shop.Domain/Orders/OrderLine.cs']);
    expect(rank('api orders')).toEqual(['src/Contoso.Shop.Api/Controllers/OrdersController.cs']);
    expect(rank('zzz')).toEqual([]);
  });

  it('positions in UTF-16', () => {
    expect(scorePath('ab', 'é/😀ab.txt')?.positions).toEqual([4, 5]);
    expect(scorePath('oc', 'OrdersController.cs')?.positions).toEqual([0, 6]);
    expect(scorePath('', 'x')).toEqual({ score: 0, positions: [] });
  });

  it('scores like the engine', () => {
    // Values of `score_path` for the same inputs (crates/baku-core/src/fuzzy.rs).
    expect(scorePath('oc', 'src/Api/OrdersController.cs')).toEqual({
      score: 43,
      positions: [8, 14],
    });
    expect(scorePath('order', 'src/Contoso.Shop.Domain/Orders/Order.cs')?.score).toBe(120);
    expect(scorePath('api orders', PATHS[0])?.score).toBe(97);
  });
});

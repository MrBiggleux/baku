import { describe, expect, it } from 'vitest';
import { buildClassGraph } from './classes';
import { demoPort, replayPort, type Log } from './fixtures/ports';

const ORDERS = 'src/Contoso.Shop.Domain/Orders';
const short = (id: string) => id.split('#').pop();

describe('class diagram with a type hierarchy (Roslyn shapes, demo server)', () => {
  it('draws the Orders domain: members, implementation, associations', async () => {
    const log: Log = [];
    const paths = ['Order.cs', 'OrderLine.cs', 'IOrderRepository.cs', 'OrderService.cs'].map(
      (f) => `${ORDERS}/${f}`,
    );
    const graph = await buildClassGraph(
      demoPort(log),
      { kind: 'files', title: 'Orders', paths },
      { hierarchy: true },
    );
    expect(graph.nodes.map((n) => [n.label, n.kind]).sort()).toEqual([
      ['IOrderRepository', 'interface'],
      ['Order', 'class'],
      ['OrderLine', 'class'],
      ['OrderLineRequest', 'record'],
      // A subtype in another project, through `typeHierarchy/subtypes`.
      ['OrderRepository', 'class'],
      ['OrderService', 'class'],
      ['OrderStatus', 'enum'],
    ]);
    const order = graph.nodes.find((n) => n.label === 'Order')!;
    expect(order.detail).toBe('Contoso.Shop.Domain.Orders');
    expect(order.members?.find((m) => m.name === 'Create')).toMatchObject({
      kind: 'method',
      visibility: 'public',
      isStatic: true,
      params: 'Guid customerId',
      type: 'Order',
      place: { path: `${ORDERS}/Order.cs` },
    });
    expect(order.members?.find((m) => m.name === '_lines')).toMatchObject({
      kind: 'field',
      visibility: 'private',
      type: 'List<OrderLine>',
    });
    expect(graph.nodes.find((n) => n.label === 'OrderLine')?.badges).toEqual(['sealed']);
    expect(
      graph.nodes.find((n) => n.label === 'OrderLineRequest')?.members?.map((m) => m.name),
    ).toEqual(['ProductId', 'Quantity', 'UnitPrice']);
    const edges = graph.edges.map((e) =>
      `${e.kind} ${short(e.from)} ${short(e.to)} ${e.label ?? ''}${e.many ? '*' : ''}`.trim(),
    );
    expect(edges.sort()).toEqual([
      'association Order OrderLine Lines*',
      'association Order OrderLine _lines*',
      'association Order OrderStatus Status',
      // C# primary constructor parameter.
      'association OrderService IOrderRepository orders',
      'implements OrderRepository IOrderRepository',
    ]);
    // Namespaces as groups (the subtype is in Contoso.Shop.Infrastructure).
    expect(graph.groups.map((g) => g.label).sort()).toEqual([
      'Contoso.Shop.Domain.Orders',
      'Contoso.Shop.Infrastructure',
    ]);
    expect(log.filter((r) => r.startsWith('typeHierarchy/'))).not.toHaveLength(0);
    // The type hierarchy replaces the definitions of the base list.
    expect(log.some((r) => r.startsWith('textDocument/definition'))).toBe(false);
  });

  it('draws one type with its supertypes, external ones included', async () => {
    const path = 'src/Contoso.Shop.Infrastructure/ShopDbContext.cs';
    const text = (await demoPort().text(path))!;
    const line = text.split('\n').findIndex((l) => l.includes('class ShopDbContext'));
    const graph = await buildClassGraph(
      demoPort(),
      {
        kind: 'types',
        title: 'ShopDbContext',
        types: [{ path, at: { line, character: text.split('\n')[line].indexOf('ShopDbContext') } }],
      },
      { hierarchy: true },
    );
    expect(graph.nodes.map((n) => [n.label, n.kind, !!n.root])).toEqual([
      ['ShopDbContext', 'class', true],
      ['DbContext', 'external-type', false],
    ]);
    expect(graph.edges[0]).toMatchObject({ kind: 'inherits', to: 'external:DbContext' });
  });

  it('stops when the signal aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      buildClassGraph(
        demoPort(),
        { kind: 'files', title: 'x', paths: [`${ORDERS}/Order.cs`] },
        { hierarchy: true },
        controller.signal,
      ),
    ).rejects.toThrow('cancelled');
  });
});

describe('class diagram without a type hierarchy (typescript-language-server, recorded)', () => {
  it('reads the base lists and resolves them with definitions and implementations', async () => {
    const log: Log = [];
    const graph = await buildClassGraph(
      replayPort(log),
      { kind: 'files', title: 'shapes', paths: ['src/shapes.ts'] },
      { hierarchy: true },
    );
    expect(graph.nodes.map((n) => [n.label, n.kind, n.badges ?? []])).toEqual([
      ['Base', 'class', ['abstract']],
      ['Circle', 'class', []],
      ['Shape', 'interface', []],
      ['Square', 'class', []],
    ]);
    // Transitive implementations (`Circle → Shape`) are left out.
    expect(graph.edges.map((e) => `${e.kind} ${short(e.from)} ${short(e.to)}`).sort()).toEqual([
      'implements Base Shape',
      'inherits Circle Base',
      'inherits Square Base',
    ]);
    expect(graph.nodes[0].members).toEqual([
      expect.objectContaining({ name: 'area', isAbstract: true, type: 'number' }),
      expect.objectContaining({ name: 'describe', type: 'string', params: '' }),
    ]);
    // The parameter property of the constructor and an inferred field.
    expect(graph.nodes[1].members?.find((m) => m.name === 'radius')).toMatchObject({
      type: 'number',
    });
    expect(graph.nodes[3].members?.find((m) => m.name === 'side')).toMatchObject({
      type: 'number',
    });
    expect(log).toContain('textDocument/definition src/shapes.ts');
    expect(log.some((r) => r.startsWith('typeHierarchy/'))).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { demoPort, replayPort } from './fixtures/ports';
import type { LspPort } from './lspPort';
import type { DiagramGraph } from './model';
import { buildUsageGraph, expandUsages } from './usages';

const SERVICE = 'src/Contoso.Shop.Domain/Orders/OrderService.cs';
const projectOf = (path: string) => {
  const name = path.split('/')[1];
  return name ? { id: name, label: name } : null;
};
const calls = (graph: DiagramGraph) => {
  const label = new Map(
    graph.nodes.map((n) => [n.id, `${n.detail ? `${n.detail}.` : ''}${n.label}`]),
  );
  return graph.edges.map((e) => `${label.get(e.from)} ${e.kind} ${label.get(e.to)}`).sort();
};

async function placeOrder(port: LspPort) {
  const text = (await port.text(SERVICE))!;
  const line = text.split('\n').findIndex((l) => l.includes('PlaceOrder('));
  return { line, character: text.split('\n')[line].indexOf('PlaceOrder') + 3 };
}

describe('usage diagram with a call hierarchy (Roslyn shapes, demo server)', () => {
  it('shows the callers and callees of OrderService.PlaceOrder, grouped by type and project', async () => {
    const port = demoPort();
    const state = await buildUsageGraph(port, SERVICE, await placeOrder(port), projectOf);
    expect(state!.graph.title).toBe('OrderService.PlaceOrder');
    expect(calls(state!.graph)).toEqual([
      'CheckoutController.Checkout calls OrderService.PlaceOrder',
      'OrderService.PlaceOrder calls IOrderRepository.AddAsync',
      'OrderService.PlaceOrder calls Order.AddLine',
      'OrderService.PlaceOrder calls Order.Create',
      'OrderService.PlaceOrder calls Order.Place',
      'OrderService.Reorder calls OrderService.PlaceOrder',
    ]);
    const root = state!.graph.nodes.find((n) => n.root)!;
    expect(root).toMatchObject({
      label: 'PlaceOrder',
      kind: 'method',
      expandable: { incoming: false, outgoing: false },
    });
    const groups = new Map(state!.graph.groups.map((g) => [g.id, g]));
    expect(groups.get(root.group!)).toMatchObject({
      label: 'OrderService',
      parent: 'project:Contoso.Shop.Domain',
    });
    const caller = state!.graph.nodes.find((n) => n.label === 'Checkout')!;
    expect(groups.get(groups.get(caller.group!)!.parent!)?.label).toBe('Contoso.Shop.Api');
    // The call site of an edge.
    const edge = state!.graph.edges.find((e) => e.from === caller.id)!;
    expect(edge.places?.[0]).toMatchObject({
      path: 'src/Contoso.Shop.Api/Controllers/CheckoutController.cs',
    });
  });

  it('expands a node level by level', async () => {
    const port = demoPort();
    const state = await buildUsageGraph(port, SERVICE, await placeOrder(port), projectOf);
    const reorder = state!.graph.nodes.find((n) => n.label === 'Reorder')!;
    expect(reorder.expandable).toEqual({ incoming: true, outgoing: true });
    const next = await expandUsages(port, state!, reorder.id, 'incoming', projectOf);
    expect(calls(next.graph)).toContain('CheckoutController.Again calls OrderService.Reorder');
    expect(next.graph.nodes.find((n) => n.id === reorder.id)?.expandable).toEqual({
      incoming: false,
      outgoing: true,
    });
    // The state it came from is unchanged.
    expect(state!.graph.nodes.some((n) => n.label === 'Again')).toBe(false);
  });

  it('falls back to the references without a call hierarchy', async () => {
    const port = demoPort();
    const noHierarchy: LspPort = { ...port, capabilities: async () => ({}) };
    const state = await buildUsageGraph(noHierarchy, SERVICE, await placeOrder(port), projectOf);
    expect(calls(state!.graph)).toEqual([
      'CheckoutController.Checkout references OrderService.PlaceOrder',
      'OrderService.Reorder references OrderService.PlaceOrder',
    ]);
    expect(state!.graph.nodes.find((n) => n.root)?.expandable).toEqual({
      incoming: false,
      outgoing: false,
    });
  });
});

describe('usage diagram from typescript-language-server (recorded)', () => {
  it('shows the callers of a function, then the callees of one of them', async () => {
    const port = replayPort();
    const state = await buildUsageGraph(
      port,
      'src/main.ts',
      { line: 2, character: 17 },
      () => null,
    );
    expect(state!.graph.title).toBe('total');
    // `reduce` is in TypeScript's library, outside the workspace: not drawn.
    expect(calls(state!.graph)).toEqual(['run calls total', 'total calls Shape.area']);
    const run = state!.graph.nodes.find((n) => n.label === 'run')!;
    const next = await expandUsages(port, state!, run.id, 'outgoing', () => null);
    expect(calls(next.graph)).toEqual(
      expect.arrayContaining(['run calls Circle', 'run calls Square', 'run calls total']),
    );
    // The call to `total`, seen from both ends, keeps its one call site.
    expect(
      next.graph.edges.find(
        (e) => e.from === run.id && e.to === state!.graph.nodes.find((n) => n.root)!.id,
      )?.places,
    ).toHaveLength(1);
  });
});

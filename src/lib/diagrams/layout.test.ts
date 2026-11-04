import { describe, expect, it } from 'vitest';
import { layoutGraph, layoutInput, measureNode, type NodeBox } from './layout';
import type { DiagramGraph } from './model';

const overlap = (a: NodeBox, b: NodeBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const contains = (outer: NodeBox, inner: NodeBox) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

const projects: DiagramGraph = {
  kind: 'projects',
  title: 'Shop',
  nodes: [
    { id: 'api', label: 'Contoso.Shop.Api', kind: 'project', detail: 'net9.0', group: 'sf:src' },
    { id: 'infra', label: 'Contoso.Shop.Infrastructure', kind: 'project', group: 'sf:src' },
    { id: 'domain', label: 'Contoso.Shop.Domain', kind: 'project', group: 'sf:src' },
    { id: 'tests', label: 'Contoso.Shop.Tests', kind: 'project', group: 'sf:tests' },
  ],
  edges: [
    { id: 'e1', from: 'api', to: 'infra', kind: 'reference' },
    { id: 'e2', from: 'api', to: 'domain', kind: 'reference' },
    { id: 'e3', from: 'infra', to: 'domain', kind: 'reference' },
    { id: 'e4', from: 'tests', to: 'domain', kind: 'reference' },
  ],
  groups: [
    { id: 'sf:src', label: 'src', kind: 'solution-folder' },
    { id: 'sf:tests', label: 'tests', kind: 'solution-folder' },
  ],
};

describe('layered layout', () => {
  it('measures the nodes from their texts and members', () => {
    const small = measureNode({ id: 'a', label: 'A', kind: 'class' });
    const big = measureNode({
      id: 'b',
      label: 'Order',
      kind: 'class',
      members: [
        {
          name: 'AddLine',
          kind: 'method',
          params: 'Guid productId, int quantity, decimal unitPrice',
          type: 'void',
        },
        { name: 'Id', kind: 'property', type: 'Guid' },
      ],
    });
    expect(small).toEqual({ w: 120, h: 30 });
    expect(big.w).toBe(360);
    expect(big.h).toBeGreaterThan(small.h + 2 * 17);
    expect(
      measureNode(
        { id: 'b', label: 'Order', kind: 'class', members: [{ name: 'Id', kind: 'property' }] },
        false,
      ).h,
    ).toBe(30);
  });

  it('places referencing projects above the referenced ones, in their folders', () => {
    const layout = layoutGraph(layoutInput(projects));
    const box = new Map(layout.nodes.map((b) => [b.id, b]));
    expect(box.get('api')!.y).toBeLessThan(box.get('infra')!.y);
    expect(box.get('infra')!.y).toBeLessThan(box.get('domain')!.y);
    for (const a of layout.nodes)
      for (const b of layout.nodes) if (a !== b) expect(overlap(a, b)).toBe(false);
    const src = layout.groups.find((g) => g.id === 'sf:src')!;
    for (const id of ['api', 'infra', 'domain']) expect(contains(src, box.get(id)!)).toBe(true);
    expect(contains(src, box.get('tests')!)).toBe(false);
    expect(layout.edges).toHaveLength(4);
    for (const e of layout.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
    for (const b of [...layout.nodes, ...layout.groups]) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(layout.width);
      expect(b.y + b.h).toBeLessThanOrEqual(layout.height);
    }
  });

  it('lays usages out left to right and base types above their subtypes', () => {
    const usages = layoutGraph({
      kind: 'usages',
      nodes: ['caller', 'root', 'callee'].map((id) => ({ id, w: 120, h: 30 })),
      groups: [],
      edges: [
        { id: 'a', from: 'caller', to: 'root' },
        { id: 'b', from: 'root', to: 'callee' },
      ],
    });
    const [caller, root, callee] = usages.nodes;
    expect(caller.x).toBeLessThan(root.x);
    expect(root.x).toBeLessThan(callee.x);
    const classes = layoutGraph({
      kind: 'classes',
      nodes: ['Circle', 'Base'].map((id) => ({ id, w: 120, h: 60 })),
      groups: [],
      edges: [{ id: 'i', from: 'Circle', to: 'Base' }],
    });
    expect(classes.nodes[1].y).toBeLessThan(classes.nodes[0].y);
  });

  it('lays out 600 nodes in groups quickly enough for the worker', () => {
    const count = 600;
    const input = {
      kind: 'projects' as const,
      nodes: Array.from({ length: count }, (_, i) => ({
        id: `p${i}`,
        w: 180,
        h: 44,
        group: `g${i % 12}`,
      })),
      groups: Array.from({ length: 12 }, (_, i) => ({ id: `g${i}` })),
      edges: Array.from({ length: count - 1 }, (_, i) => ({
        id: `e${i}`,
        from: `p${i + 1}`,
        to: `p${Math.floor(i / 3)}`,
      })),
    };
    const start = performance.now();
    const layout = layoutGraph(input);
    const elapsed = performance.now() - start;
    console.info(
      `dagre: ${count} nodes, ${count - 1} edges, 12 groups in ${Math.round(elapsed)} ms`,
    );
    expect(layout.nodes).toHaveLength(count);
    expect(elapsed).toBeLessThan(20_000);
  });
});

import { describe, expect, it } from 'vitest';
import { closure, clusterGraph, findCycles, markCycles, mergeGraphs } from './graph';
import type { DiagramEdge, DiagramGraph } from './model';

const edge = (from: string, to: string): DiagramEdge => ({
  id: `${from}->${to}`,
  from,
  to,
  kind: 'reference',
});
const graphOf = (ids: string[], edges: DiagramEdge[]): DiagramGraph => ({
  kind: 'projects',
  title: 'test',
  nodes: ids.map((id) => ({ id, label: id, kind: 'project' })),
  edges,
  groups: [],
});

describe('dependency cycles', () => {
  it('finds none in a layered graph', () => {
    expect(findCycles(['a', 'b', 'c'], [edge('a', 'b'), edge('b', 'c'), edge('a', 'c')])).toEqual(
      [],
    );
  });

  it('finds each cycle, from the first node in the order given', () => {
    const cycles = findCycles(
      ['api', 'domain', 'infra', 'tests', 'x'],
      [
        edge('api', 'domain'),
        edge('domain', 'infra'),
        edge('infra', 'domain'),
        edge('tests', 'tests'),
        edge('api', 'x'),
      ],
    );
    expect(cycles).toEqual([['domain', 'infra'], ['tests']]);
  });

  it('gives a path through a longer cycle and stays iterative on a deep chain', () => {
    expect(
      findCycles(
        ['a', 'b', 'c', 'd'],
        [edge('a', 'b'), edge('b', 'c'), edge('c', 'a'), edge('c', 'd')],
      ),
    ).toEqual([['a', 'b', 'c']]);
    const ids = Array.from({ length: 20_000 }, (_, i) => `p${i}`);
    const chain = ids.slice(1).map((id, i) => edge(ids[i], id));
    expect(findCycles(ids, [...chain, edge(ids.at(-1)!, ids[0])])[0]).toHaveLength(20_000);
  });

  it('marks the nodes and every edge inside a cycle', () => {
    const marked = markCycles(
      graphOf(['a', 'b', 'c'], [edge('a', 'b'), edge('b', 'a'), edge('b', 'c')]),
    );
    expect(marked.cycles).toEqual([['a', 'b']]);
    expect(marked.nodes.filter((n) => n.cyclic).map((n) => n.id)).toEqual(['a', 'b']);
    expect(marked.edges.filter((e) => e.cyclic).map((e) => e.id)).toEqual(['a->b', 'b->a']);
  });
});

describe('graph helpers', () => {
  const edges = [
    edge('api', 'domain'),
    edge('infra', 'domain'),
    edge('api', 'infra'),
    edge('tests', 'domain'),
  ];

  it('follows dependencies and dependents transitively', () => {
    expect([...closure(edges, 'api', 'dependencies')].sort()).toEqual(['api', 'domain', 'infra']);
    expect([...closure(edges, 'infra', 'dependents')].sort()).toEqual(['api', 'infra']);
    expect([...closure(edges, 'domain', 'dependents')].sort()).toEqual([
      'api',
      'domain',
      'infra',
      'tests',
    ]);
  });

  it('merges an expansion without duplicates', () => {
    const first = graphOf(
      ['a', 'b'],
      [{ ...edge('a', 'b'), places: [{ path: 'a.cs', line: 1, column: 1 }] }],
    );
    const second = graphOf(
      ['b', 'c'],
      [
        {
          ...edge('a', 'b'),
          places: [
            { path: 'a.cs', line: 1, column: 1 },
            { path: 'a.cs', line: 9, column: 2 },
          ],
        },
        edge('b', 'c'),
      ],
    );
    second.nodes[0].expandable = { incoming: false, outgoing: false };
    const merged = mergeGraphs(first, second);
    expect(merged.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(merged.nodes[1].expandable).toEqual({ incoming: false, outgoing: false });
    expect(merged.edges[0].places).toHaveLength(2);
  });

  it('folds the biggest groups of a big graph', () => {
    const graph: DiagramGraph = {
      kind: 'usages',
      title: 'big',
      nodes: [
        { id: 'root', label: 'root', kind: 'method', root: true, group: 'g1' },
        ...Array.from({ length: 30 }, (_, i) => ({
          id: `a${i}`,
          label: `a${i}`,
          kind: 'method' as const,
          group: 'g1',
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          id: `b${i}`,
          label: `b${i}`,
          kind: 'method' as const,
          group: 'g2',
        })),
      ],
      edges: [
        ...Array.from({ length: 30 }, (_, i) => ({
          ...edge(`a${i}`, 'root'),
          kind: 'calls' as const,
        })),
        { ...edge('b0', 'a1'), kind: 'calls' },
      ],
      groups: [
        { id: 'g1', label: 'Group 1', kind: 'type' },
        { id: 'g2', label: 'Group 2', kind: 'type' },
      ],
    };
    const folded = clusterGraph(graph, 10);
    expect(folded.nodes.map((n) => n.id).sort()).toEqual([
      'b0',
      'b1',
      'b2',
      'b3',
      'b4',
      'folded:g1',
      'root',
    ]);
    expect(folded.nodes.find((n) => n.id === 'folded:g1')?.folded).toEqual({
      group: 'g1',
      count: 30,
    });
    // 30 calls become one, `b0 → a1` goes to the folded group.
    expect(folded.edges.map((e) => `${e.from}->${e.to}`).sort()).toEqual([
      'b0->folded:g1',
      'folded:g1->root',
    ]);
    expect(folded.edges.find((e) => e.to === 'root')?.places).toEqual([]);
    // Unfolded on demand: the other group is folded instead.
    const opened = clusterGraph(graph, 10, new Set(['g1']));
    expect(opened.nodes).toHaveLength(32);
    expect(opened.nodes.map((n) => n.id)).toContain('folded:g2');
    expect(opened.nodes.map((n) => n.id)).not.toContain('folded:g1');
  });
});

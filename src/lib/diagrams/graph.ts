// Graph algorithms of the diagrams (issue #54), pure and tested: dependency cycles (Tarjan's
// strongly connected components, iterative), transitive dependencies and dependents for the
// highlight, merging of expansions (usages expanded level by level), and folding of the groups
// of a big graph so that the layout and the drawing stay fast.
import type { DiagramEdge, DiagramGraph, DiagramNode } from './model';

/** Outgoing neighbours of each node (edges in their order). */
export function successors(edges: readonly DiagramEdge[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const edge of edges) {
    const list = out.get(edge.from);
    if (list) list.push(edge.to);
    else out.set(edge.from, [edge.to]);
  }
  return out;
}

/**
 * Cycles of a directed graph: each strongly connected component of more than one node, or a
 * node with an edge to itself, as one cycle through its nodes (a → b → … → a, starting from the
 * first node of `ids` in it). Iterative, so a deep chain of 10 000 projects does not overflow.
 */
export function findCycles(ids: readonly string[], edges: readonly DiagramEdge[]): string[][] {
  const next = successors(edges);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;
  for (const start of ids) {
    if (index.has(start)) continue;
    const work: { id: string; i: number }[] = [{ id: start, i: 0 }];
    index.set(start, counter);
    low.set(start, counter++);
    stack.push(start);
    onStack.add(start);
    while (work.length) {
      const frame = work[work.length - 1];
      const children = next.get(frame.id) ?? [];
      if (frame.i < children.length) {
        const child = children[frame.i++];
        if (!index.has(child)) {
          index.set(child, counter);
          low.set(child, counter++);
          stack.push(child);
          onStack.add(child);
          work.push({ id: child, i: 0 });
        } else if (onStack.has(child)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, index.get(child)!));
        }
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(frame.id)!));
      }
      if (low.get(frame.id) === index.get(frame.id)) {
        const component: string[] = [];
        let id: string;
        do {
          id = stack.pop()!;
          onStack.delete(id);
          component.push(id);
        } while (id !== frame.id);
        const selfLoop = component.length === 1 && children.includes(frame.id);
        if (component.length > 1 || selfLoop) components.push(component);
      }
    }
  }
  // A readable cycle through each component: a path that comes back to its first node.
  const order = new Map(ids.map((id, i) => [id, i]));
  return components.map((component) => {
    const members = new Set(component);
    const first = [...component].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))[0];
    return cycleThrough(first, members, next);
  });
}

/** A shortest cycle from `first` back to itself inside `members` (breadth first). */
function cycleThrough(first: string, members: Set<string>, next: Map<string, string[]>) {
  const previous = new Map<string, string>();
  const queue = [first];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const child of next.get(id) ?? []) {
      if (!members.has(child)) continue;
      if (child === first) {
        const path = [id];
        for (let at = id; at !== first; ) {
          at = previous.get(at)!;
          path.push(at);
        }
        return path.reverse();
      }
      if (!previous.has(child)) {
        previous.set(child, id);
        queue.push(child);
      }
    }
  }
  return [first];
}

/** Marks the nodes and edges of the cycles (`cyclic`) and lists the cycles on the graph. */
export function markCycles(graph: DiagramGraph): DiagramGraph {
  const cycles = findCycles(
    graph.nodes.map((n) => n.id),
    graph.edges,
  );
  if (!cycles.length) return { ...graph, cycles: [] };
  const component = new Map<string, number>();
  cycles.forEach((cycle, i) => cycle.forEach((id) => component.set(id, i)));
  // Every edge inside a component is part of some cycle, not only those of the path shown.
  const inCycle = (e: DiagramEdge) =>
    component.has(e.from) && component.get(e.from) === component.get(e.to);
  return {
    ...graph,
    cycles,
    nodes: graph.nodes.map((n) => (component.has(n.id) ? { ...n, cyclic: true } : n)),
    edges: graph.edges.map((e) => (inCycle(e) ? { ...e, cyclic: true } : e)),
  };
}

/** Nodes reachable from `id` (dependencies), or that reach it (dependents), `id` included. */
export function closure(
  edges: readonly DiagramEdge[],
  id: string,
  direction: 'dependencies' | 'dependents',
): Set<string> {
  const next =
    direction === 'dependencies'
      ? successors(edges)
      : successors(edges.map((e) => ({ ...e, from: e.to, to: e.from })));
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    for (const child of next.get(queue.pop()!) ?? [])
      if (!seen.has(child)) {
        seen.add(child);
        queue.push(child);
      }
  }
  return seen;
}

/**
 * Adds the nodes, edges and groups of `extra` (an expansion) to `graph`; a node already there
 * keeps its data, with the expansion flags of the newer one.
 */
export function mergeGraphs(graph: DiagramGraph, extra: DiagramGraph): DiagramGraph {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const node of extra.nodes) {
    const known = nodes.get(node.id);
    nodes.set(
      node.id,
      known ? { ...known, expandable: node.expandable ?? known.expandable } : node,
    );
  }
  const edges = new Map(graph.edges.map((e) => [e.id, e]));
  for (const edge of extra.edges) {
    const known = edges.get(edge.id);
    edges.set(
      edge.id,
      known
        ? { ...known, places: uniquePlaces([...(known.places ?? []), ...(edge.places ?? [])]) }
        : edge,
    );
  }
  const groups = new Map(graph.groups.map((g) => [g.id, g]));
  for (const group of extra.groups) if (!groups.has(group.id)) groups.set(group.id, group);
  return {
    ...graph,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    groups: [...groups.values()],
    partial: graph.partial || extra.partial,
  };
}

const uniquePlaces = <T extends { path: string; line: number; column: number }>(places: T[]) => {
  const seen = new Set<string>();
  return places.filter((p) => {
    const key = `${p.path}:${p.line}:${p.column}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Nodes of a graph by id. */
export const nodeIndex = (graph: DiagramGraph) => new Map(graph.nodes.map((n) => [n.id, n]));

/**
 * Keeps the graph under `max` nodes by folding its biggest groups (not in `open`) into one node
 * each (`folded`: the group and its node count); edges are redirected to the folded node and
 * merged. Groups are folded biggest first until the graph fits; a graph without groups is
 * returned as is (the viewer only draws what is in view).
 */
export function clusterGraph(
  graph: DiagramGraph,
  max: number,
  open: ReadonlySet<string> = new Set(),
): DiagramGraph {
  if (graph.nodes.length <= max) return graph;
  const sizes = new Map<string, number>();
  for (const node of graph.nodes)
    if (node.group && !node.root) sizes.set(node.group, (sizes.get(node.group) ?? 0) + 1);
  const candidates = [...sizes]
    .filter(([group, size]) => size > 1 && !open.has(group))
    .sort((a, b) => b[1] - a[1]);
  const folded = new Set<string>();
  let count = graph.nodes.length;
  for (const [group, size] of candidates) {
    if (count <= max) break;
    folded.add(group);
    count -= size - 1;
  }
  if (!folded.size) return graph;
  const target = new Map<string, string>();
  const nodes: DiagramNode[] = [];
  const labels = new Map(graph.groups.map((g) => [g.id, g]));
  for (const group of folded) {
    const info = labels.get(group);
    nodes.push({
      id: `folded:${group}`,
      label: info?.label ?? group,
      kind: 'folder',
      group: info?.parent,
      folded: { group, count: sizes.get(group)! },
    });
  }
  for (const node of graph.nodes) {
    if (node.group && folded.has(node.group) && !node.root)
      target.set(node.id, `folded:${node.group}`);
    else nodes.push(node);
  }
  const edges = new Map<string, DiagramEdge>();
  for (const edge of graph.edges) {
    const from = target.get(edge.from) ?? edge.from;
    const to = target.get(edge.to) ?? edge.to;
    if (from === to) continue;
    const id = from === edge.from && to === edge.to ? edge.id : `${edge.kind}:${from}->${to}`;
    const known = edges.get(id);
    if (known) {
      known.places = [...(known.places ?? []), ...(edge.places ?? [])];
      known.cyclic ||= edge.cyclic;
    } else edges.set(id, { ...edge, id, from, to, places: edge.places && [...edge.places] });
  }
  return {
    ...graph,
    nodes,
    edges: [...edges.values()],
    groups: graph.groups.filter((g) => !folded.has(g.id)),
  };
}

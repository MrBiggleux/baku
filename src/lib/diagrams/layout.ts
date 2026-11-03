// Layered layout of the diagrams (issue #54) with dagre (MIT, docs/licenses.md): ranks, crossing
// reduction and coordinates, groups as compound nodes (solution folders, namespaces, types inside
// their projects). Runs in a worker (layout.worker.ts) so that the UI thread never waits for it;
// pure and synchronous here, tested. Makeneko's diagram layout (`lib/diagram/layout.ts`) places a
// structured flowchart by blocks, not a general graph: it does not apply to dependencies.
import { graphlib, layout as dagreLayout } from '@dagrejs/dagre';
import type { DiagramGraph, DiagramKind, DiagramNode, Member } from './model';

/** Sizes of the drawing, shared by the measure here and the viewer's CSS (`diagrams.css`). */
export const METRICS = {
  /** Average width of a character of the UI font at 12 px, and of the code font at 11.5 px. */
  char: 6.9,
  codeChar: 6.9,
  padX: 12,
  title: 22,
  detail: 16,
  member: 17,
  section: 8,
  minWidth: 120,
  maxWidth: 360,
  groupPad: 18,
  groupHead: 22,
};

export interface NodeBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EdgePath {
  id: string;
  points: [number, number][];
}

export interface LayoutResult {
  width: number;
  height: number;
  nodes: NodeBox[];
  groups: NodeBox[];
  edges: EdgePath[];
}

/** What the worker needs: no labels, only sizes and links. */
export interface LayoutInput {
  kind: DiagramKind;
  nodes: { id: string; w: number; h: number; group?: string }[];
  groups: { id: string; parent?: string }[];
  edges: { id: string; from: string; to: string }[];
}

const RANKDIR: Record<DiagramKind, 'TB' | 'BT' | 'LR'> = {
  // Applications at the top, the libraries they reference below.
  projects: 'TB',
  // Base types above their subtypes (UML).
  classes: 'BT',
  // Callers on the left, callees on the right.
  usages: 'LR',
};

export const memberText = (m: Member) => {
  const params = m.kind === 'method' || m.kind === 'constructor' ? `(${m.params ?? ''})` : '';
  return `${m.name}${params}${m.type ? `: ${m.type}` : ''}`;
};

/** Size of a node, from its texts (estimated: the worker cannot measure the DOM). */
export function measureNode(node: DiagramNode, showMembers = true): { w: number; h: number } {
  const { char, codeChar, padX, title, detail, member, section, minWidth, maxWidth } = METRICS;
  const badges = (node.badges ?? []).join('  ').length;
  let w = (node.label.length + (badges ? badges + 3 : 0)) * char + 2 * padX + 8;
  let h = title + 8;
  if (node.detail) {
    w = Math.max(w, node.detail.length * char * 0.92 + 2 * padX);
    h += detail;
  }
  if (node.folded) h += detail;
  const members = showMembers ? (node.members ?? []) : [];
  if (members.length) {
    for (const m of members) w = Math.max(w, (memberText(m).length + 2) * codeChar + 2 * padX);
    const fields = members.filter((m) => m.kind !== 'method' && m.kind !== 'constructor').length;
    const sections = (fields ? 1 : 0) + (members.length - fields ? 1 : 0);
    h += members.length * member + sections * section;
  }
  return {
    w: Math.round(Math.min(maxWidth, Math.max(minWidth, w))),
    h: Math.round(h),
  };
}

/** The layout input of a graph (sizes measured here, on the UI thread: cheap). */
export function layoutInput(graph: DiagramGraph, showMembers = true): LayoutInput {
  const groups = new Set(graph.groups.map((g) => g.id));
  return {
    kind: graph.kind,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      ...measureNode(n, showMembers),
      group: n.group && groups.has(n.group) ? n.group : undefined,
    })),
    groups: graph.groups.map((g) => ({
      id: g.id,
      parent: g.parent && groups.has(g.parent) ? g.parent : undefined,
    })),
    edges: graph.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
  };
}

/** Lays a graph out (synchronous: call it in the worker). */
export function layoutGraph(input: LayoutInput): LayoutResult {
  const { groupPad, groupHead } = METRICS;
  const compound = input.groups.length > 0;
  const g = new graphlib.Graph({ multigraph: true, compound });
  const horizontal = RANKDIR[input.kind] === 'LR';
  g.setGraph({
    rankdir: RANKDIR[input.kind],
    // Groups need room for their frame and title (drawn around their nodes after the layout).
    nodesep: (horizontal ? 24 : 36) + (compound ? groupPad : 0),
    ranksep: (horizontal ? 80 : 64) + (compound ? groupHead : 0),
    edgesep: 14,
    marginx: 24,
    marginy: 24,
  });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(input.nodes.map((n) => n.id));
  // Groups as compound nodes: dagre keeps their nodes together.
  for (const group of input.groups) g.setNode(group.id, { width: 0, height: 0 });
  for (const group of input.groups) if (group.parent) g.setParent(group.id, group.parent);
  for (const node of input.nodes) {
    g.setNode(node.id, { width: node.w, height: node.h });
    if (node.group) g.setParent(node.id, node.group);
  }
  for (const edge of input.edges)
    if (ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to)
      g.setEdge(edge.from, edge.to, { id: edge.id }, edge.id);
  // Empty groups (their nodes folded or filtered out) would be laid out as points.
  for (const group of input.groups) if (!g.children(group.id)?.length) g.removeNode(group.id);
  dagreLayout(g);

  const box = (id: string): NodeBox => {
    const n = g.node(id) as { x: number; y: number; width: number; height: number };
    return { id, x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height };
  };
  const nodes = input.nodes.map((n) => box(n.id));
  // Frames of the groups: around their nodes and inner groups, with a title band.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const frames = new Map<string, NodeBox>();
  const frame = (id: string): NodeBox | null => {
    if (frames.has(id)) return frames.get(id)!;
    const inside = (g.children(id) ?? [])
      .map((child) => byId.get(child) ?? (g.children(child)?.length ? frame(child) : null))
      .filter((b): b is NodeBox => !!b);
    if (!inside.length) return null;
    const x = Math.min(...inside.map((b) => b.x)) - groupPad;
    const y = Math.min(...inside.map((b) => b.y)) - groupPad - groupHead;
    const right = Math.max(...inside.map((b) => b.x + b.w)) + groupPad;
    const bottom = Math.max(...inside.map((b) => b.y + b.h)) + groupPad;
    const result = { id, x, y, w: right - x, h: bottom - y };
    frames.set(id, result);
    return result;
  };
  const groups = input.groups
    .filter((gr) => g.hasNode(gr.id))
    .map((gr) => frame(gr.id))
    .filter((b): b is NodeBox => !!b);
  const edges: EdgePath[] = g.edges().map((e) => {
    const label = g.edge(e) as { id: string; points?: { x: number; y: number }[] };
    return {
      id: label.id,
      points: (label.points ?? []).map((p) => [Math.round(p.x), Math.round(p.y)] as [number, number]),
    };
  });
  // Frames may reach above or left of the margin: everything is moved into view.
  const all = [...nodes, ...groups];
  const dx = 24 - Math.min(24, ...all.map((b) => b.x));
  const dy = 24 - Math.min(24, ...all.map((b) => b.y));
  const move = (b: NodeBox) => ({ ...b, x: b.x + dx, y: b.y + dy });
  const placed = { nodes: nodes.map(move), groups: groups.map(move) };
  let width = 0;
  let height = 0;
  for (const b of [...placed.nodes, ...placed.groups]) {
    width = Math.max(width, b.x + b.w);
    height = Math.max(height, b.y + b.h);
  }
  return {
    width: Math.ceil(width + 24),
    height: Math.ceil(height + 24),
    ...placed,
    edges: edges.map((e) => ({
      ...e,
      points: e.points.map(([x, y]) => [x + dx, y + dy] as [number, number]),
    })),
  };
}

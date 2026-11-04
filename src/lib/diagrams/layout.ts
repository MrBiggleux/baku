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
  /** Bold title: wider. */
  titleChar: 7.6,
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
/**
 * Whether the second line of a node is drawn: not when it repeats the title of its group (the
 * type of a member drawn inside that type's frame).
 */
export const showsDetail = (node: DiagramNode, groupLabel?: string) =>
  !!node.detail && node.detail !== groupLabel;

export function measureNode(
  node: DiagramNode,
  showMembers = true,
  groupLabel?: string,
): { w: number; h: number } {
  const { char, codeChar, padX, title, detail, member, section, minWidth, maxWidth } = METRICS;
  // Icon, title, then each badge (text and frame).
  const badges = (node.badges ?? []).reduce((sum, b) => sum + b.length * 6.2 + 16, 0);
  // The expand buttons of a usage, on each side of the title.
  const buttons = (node.expandable?.incoming ? 18 : 0) + (node.expandable?.outgoing ? 18 : 0);
  let w = 13 + 6 + node.label.length * METRICS.titleChar + badges + buttons + 2 * padX + 4;
  let h = title + 8;
  if (showsDetail(node, groupLabel)) {
    w = Math.max(w, node.detail!.length * char * 0.92 + 2 * padX);
    h += detail;
  }
  if (node.folded) h += detail;
  const members = showMembers ? (node.members ?? []) : [];
  if (members.length) {
    for (const m of members)
      w = Math.max(
        w,
        (memberText(m).length + 2) * codeChar +
          // The visibility mark and the gap after it.
          12 +
          (m.tags ?? []).reduce((sum, tag) => sum + tag.length * 6.2 + 18, 0) +
          2 * padX,
      );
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
  const labels = new Map(graph.groups.map((g) => [g.id, g.label]));
  const groups = new Set(graph.groups.map((g) => g.id));
  return {
    kind: graph.kind,
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      ...measureNode(n, showMembers, labels.get(n.group ?? '')),
      group: n.group && groups.has(n.group) ? n.group : undefined,
    })),
    groups: graph.groups.map((g) => ({
      id: g.id,
      parent: g.parent && groups.has(g.parent) ? g.parent : undefined,
    })),
    edges: graph.edges.map((e) => ({ id: e.id, from: e.from, to: e.to })),
  };
}

/**
 * Lays a graph out (synchronous: call it in the worker). Groups are compound nodes; dagre's
 * compound layout fails on some graphs (two nodes of different groups placed at the same point:
 * "Not possible to find intersection inside of the rectangle"), which are then laid out flat,
 * keeping the frames of the groups that still hold only their own nodes.
 */
export function layoutGraph(input: LayoutInput): LayoutResult {
  if (input.groups.length)
    try {
      return layoutOnce(input, true);
    } catch {
      // Flat below.
    }
  return layoutOnce(input, false);
}

function layoutOnce(input: LayoutInput, compound: boolean): LayoutResult {
  const { groupPad, groupHead } = METRICS;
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
  const groupIds = new Set(input.groups.map((gr) => gr.id));
  if (compound) {
    for (const group of input.groups) g.setNode(group.id, { width: 0, height: 0 });
    for (const group of input.groups) if (group.parent) g.setParent(group.id, group.parent);
  }
  for (const node of input.nodes) {
    g.setNode(node.id, { width: node.w, height: node.h });
    if (compound && node.group) g.setParent(node.id, node.group);
  }
  for (const edge of input.edges)
    if (ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to)
      g.setEdge(edge.from, edge.to, { id: edge.id }, edge.id);
  // Empty groups (their nodes folded or filtered out) would be laid out as points.
  if (compound)
    for (const group of input.groups) if (!g.children(group.id)?.length) g.removeNode(group.id);
  dagreLayout(g);

  const box = (id: string): NodeBox => {
    const n = g.node(id) as { x: number; y: number; width: number; height: number };
    return { id, x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height };
  };
  const nodes = input.nodes.map((n) => box(n.id));
  // Frames of the groups: around their nodes and inner groups, with a title band.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  for (const n of input.nodes)
    if (n.group && groupIds.has(n.group))
      children.set(n.group, [...(children.get(n.group) ?? []), n.id]);
  for (const gr of input.groups)
    if (gr.parent && groupIds.has(gr.parent))
      children.set(gr.parent, [...(children.get(gr.parent) ?? []), gr.id]);
  const frames = new Map<string, NodeBox>();
  const frame = (id: string): NodeBox | null => {
    if (frames.has(id)) return frames.get(id)!;
    const inside = (children.get(id) ?? [])
      .map((child) => byId.get(child) ?? (groupIds.has(child) ? frame(child) : null))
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
  // Members of each group, inner groups included (a flat layout keeps only clean frames).
  const members = (id: string, out = new Set<string>()) => {
    for (const child of children.get(id) ?? [])
      if (groupIds.has(child)) members(child, out);
      else out.add(child);
    return out;
  };
  const clean = (b: NodeBox) => {
    const own = members(b.id);
    return nodes.every(
      (n) =>
        own.has(n.id) ||
        n.x >= b.x + b.w ||
        n.x + n.w <= b.x ||
        n.y >= b.y + b.h ||
        n.y + n.h <= b.y,
    );
  };
  const groups = input.groups
    .map((gr) => frame(gr.id))
    .filter((b): b is NodeBox => !!b && (compound || clean(b)));
  const edges: EdgePath[] = g.edges().map((e) => {
    const label = g.edge(e) as { id: string; points?: { x: number; y: number }[] };
    return {
      id: label.id,
      points: (label.points ?? []).map(
        (p) => [Math.round(p.x), Math.round(p.y)] as [number, number],
      ),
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

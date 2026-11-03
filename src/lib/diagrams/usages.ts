// Usage diagrams (issue #54): who calls a member and what it calls, from the call hierarchy of
// the server (`textDocument/prepareCallHierarchy`, `callHierarchy/incomingCalls|outgoingCalls`),
// with its other usages from `textDocument/references` (a method group passed along, a
// property read: no call). A server without a call hierarchy, or a symbol it has none for (a
// type, a field), falls back to the references alone, each one shown as the member it is in.
// Nodes are grouped by type, inside their project; the diagram starts one level deep and each
// node is expanded on demand (`expandUsages`).
import type { DiagramEdge, DiagramGraph, DiagramGroup, DiagramNode, NodeKind } from './model';
import {
  bareName,
  CALLABLE_KINDS,
  checkSignal,
  inWorkspace,
  locationOf,
  mapLimit,
  placeOf,
  rangeContains,
  SK,
  symbolTree,
  TYPE_KINDS,
  type HierarchyItem,
  type LspLocation,
  type LspPort,
  type LspPosition,
  type LspRange,
  type LspSymbol,
} from './lspPort';

export type UsageDirection = 'incoming' | 'outgoing';

/** Project (or attached folder) of a file, for the outer groups. */
export type ProjectOf = (path: string) => { id: string; label: string } | null;

/** What expanding a node needs: its hierarchy item (or its place, for references). */
export interface UsageHandle {
  server: string;
  item?: HierarchyItem;
  path: string;
  at: LspPosition;
}

/** A usage diagram and the handles of its nodes (kept by the viewer for the expansions). */
export interface UsageState {
  graph: DiagramGraph;
  handles: Map<string, UsageHandle>;
}

interface Context {
  port: LspPort;
  projectOf: ProjectOf;
  signal?: AbortSignal;
  symbols: Map<string, Promise<LspSymbol[]>>;
}

const KIND_OF: Record<number, NodeKind> = {
  [SK.method]: 'method',
  [SK.constructor]: 'constructor',
  [SK.property]: 'property',
  [SK.field]: 'field',
  [SK.function]: 'function',
  [SK.event]: 'field',
  [SK.variable]: 'field',
  [SK.constant]: 'field',
  // `new Circle()` in TypeScript's call hierarchy: the class itself.
  [SK.class]: 'class',
  [SK.struct]: 'struct',
};

const nodeId = (path: string, at: LspPosition) => `${path}:${at.line}:${at.character}`;

function symbolsOf(ctx: Context, path: string) {
  let found = ctx.symbols.get(path);
  if (!found) {
    found = ctx.port
      .file(path, 'textDocument/documentSymbol', {}, ctx.signal)
      .then((a) => symbolTree(a));
    ctx.symbols.set(path, found);
  }
  return found;
}

/** Innermost callable symbol containing `at`, with the type that contains it. */
async function enclosing(ctx: Context, path: string, at: LspPosition) {
  let member: LspSymbol | null = null;
  let type: LspSymbol | null = null;
  const visit = (symbols: LspSymbol[], owner: LspSymbol | null) => {
    for (const s of symbols) {
      if (!s.range || !rangeContains(s.range, at)) continue;
      if (TYPE_KINDS.has(s.kind)) {
        type = s;
        visit(s.children ?? [], s);
      } else if (CALLABLE_KINDS.has(s.kind)) {
        member = s;
        type = owner ?? type;
        visit(s.children ?? [], owner);
      } else visit(s.children ?? [], owner);
    }
  };
  visit(await symbolsOf(ctx, path), null);
  return { member: member as LspSymbol | null, type: type as LspSymbol | null };
}

interface Built {
  nodes: Map<string, DiagramNode>;
  edges: Map<string, DiagramEdge>;
  groups: Map<string, DiagramGroup>;
  handles: Map<string, UsageHandle>;
}

const emptyBuilt = (): Built => ({
  nodes: new Map(),
  edges: new Map(),
  groups: new Map(),
  handles: new Map(),
});

/** Groups of a node: its type inside its project. */
function groupFor(ctx: Context, built: Built, path: string, typeName: string | null) {
  const project = ctx.projectOf(path);
  const projectId = project ? `project:${project.id}` : undefined;
  if (project && projectId && !built.groups.has(projectId))
    built.groups.set(projectId, { id: projectId, label: project.label, kind: 'project' });
  if (!typeName) return projectId;
  const id = `type:${project?.id ?? ''}:${typeName}`;
  if (!built.groups.has(id))
    built.groups.set(id, { id, label: typeName, kind: 'type', parent: projectId });
  return id;
}

/** A node for a hierarchy item (callers, callees, the subject). */
async function itemNode(ctx: Context, built: Built, server: string, item: HierarchyItem) {
  const path = item.path;
  if (!inWorkspace(path)) return null;
  const at = item.selectionRange.start;
  const id = nodeId(path, at);
  const known = built.nodes.get(id);
  if (known) return known;
  // A type itself (`new Circle()` in TypeScript): grouped by its project only.
  const isType = TYPE_KINDS.has(item.kind);
  const { type } = isType ? { type: null } : await enclosing(ctx, path, at);
  const typeName = isType ? null : type ? bareName(type.name) : detailType(item.detail);
  const node: DiagramNode = {
    id,
    label: item.kind === SK.constructor && typeName ? typeName : bareName(item.name),
    kind: KIND_OF[item.kind] ?? 'method',
    detail: typeName ?? undefined,
    group: groupFor(ctx, built, path, typeName),
    place: placeOf(path, at),
    expandable: { incoming: true, outgoing: true },
  };
  built.nodes.set(id, node);
  built.handles.set(id, { server, item, path, at });
  return node;
}

/** `Contoso.Shop.Domain.Orders.OrderService` → `OrderService`; a file name is not a type. */
function detailType(detail?: string) {
  if (!detail || /[\\/]|\.(ts|tsx|js|jsx|cs)$/.test(detail)) return null;
  return detail.split('.').pop() || null;
}

/** A node for the member a reference is in (or its file, at the top level). */
async function referenceNode(
  ctx: Context,
  built: Built,
  server: string,
  path: string,
  at: LspPosition,
) {
  const { member, type } = await enclosing(ctx, path, at);
  const typeName = type ? bareName(type.name) : null;
  if (member) {
    const start = member.selectionRange?.start ?? member.range!.start;
    const id = nodeId(path, start);
    if (!built.nodes.has(id)) {
      built.nodes.set(id, {
        id,
        label: member.kind === SK.constructor && typeName ? typeName : bareName(member.name),
        kind: KIND_OF[member.kind] ?? 'method',
        detail: typeName ?? undefined,
        group: groupFor(ctx, built, path, typeName),
        place: placeOf(path, start),
        expandable: { incoming: true, outgoing: false },
      });
      built.handles.set(id, { server, path, at: start });
    }
    return built.nodes.get(id)!;
  }
  const id = `file:${path}`;
  if (!built.nodes.has(id))
    built.nodes.set(id, {
      id,
      label: path.split('/').pop() ?? path,
      kind: 'reference',
      detail: path,
      group: groupFor(ctx, built, path, null),
      place: placeOf(path, at),
    });
  return built.nodes.get(id)!;
}

function addEdge(
  built: Built,
  from: string,
  to: string,
  kind: 'calls' | 'references',
  path: string,
  ranges: LspRange[],
) {
  if (from === to) return;
  const id = `${kind}:${from}->${to}`;
  const places = ranges.map((r) => placeOf(path, r.start));
  const known = built.edges.get(id);
  if (known) {
    // The same call seen from both ends (callers of one, callees of the other): once.
    const seen = new Set((known.places ?? []).map((p) => `${p.path}:${p.line}:${p.column}`));
    known.places = [
      ...(known.places ?? []),
      ...places.filter((p) => !seen.has(`${p.path}:${p.line}:${p.column}`)),
    ];
    known.label = known.places.length > 1 ? String(known.places.length) : undefined;
  } else
    built.edges.set(id, {
      id,
      from,
      to,
      kind,
      places,
      label: places.length > 1 ? String(places.length) : undefined,
    });
}

/** One level of calls around `node` (its handle), in `directions`. */
async function level(
  ctx: Context,
  built: Built,
  node: DiagramNode,
  handle: UsageHandle,
  directions: readonly UsageDirection[],
  withReferences: boolean,
) {
  const { port, signal } = ctx;
  const hasCalls = !!handle.item;
  if (hasCalls && directions.includes('incoming')) {
    const calls = await port.item<{ from: HierarchyItem; fromRanges: LspRange[] }[]>(
      handle.server,
      'callHierarchy/incomingCalls',
      { item: handle.item },
      signal,
    );
    for (const call of calls ?? []) {
      const caller = await itemNode(ctx, built, handle.server, call.from);
      if (caller) addEdge(built, caller.id, node.id, 'calls', call.from.path!, call.fromRanges);
    }
  }
  if (hasCalls && directions.includes('outgoing')) {
    const calls = await port.item<{ to: HierarchyItem; fromRanges: LspRange[] }[]>(
      handle.server,
      'callHierarchy/outgoingCalls',
      { item: handle.item },
      signal,
    );
    for (const call of calls ?? []) {
      const callee = await itemNode(ctx, built, handle.server, call.to);
      if (callee) addEdge(built, node.id, callee.id, 'calls', handle.path, call.fromRanges);
    }
  }
  if ((withReferences || !hasCalls) && directions.includes('incoming')) {
    const answer = await port.file<LspLocation[]>(
      handle.path,
      'textDocument/references',
      { position: handle.at, context: { includeDeclaration: false } },
      signal,
    );
    const locations = (answer ?? []).map(locationOf).filter((l) => !!l && inWorkspace(l.path));
    await mapLimit(
      locations,
      4,
      async (location) => {
        const { path, range } = location!;
        // A call already drawn by the hierarchy: not a second edge.
        const user = await referenceNode(ctx, built, handle.server, path, range.start);
        if (user.id === node.id) return;
        const calls = built.edges.get(`calls:${user.id}->${node.id}`);
        if (calls) return;
        addEdge(built, user.id, node.id, 'references', path, [range]);
      },
      signal,
    );
  }
  const expandable = node.expandable ?? { incoming: true, outgoing: hasCalls };
  node.expandable = {
    incoming: expandable.incoming && !directions.includes('incoming'),
    outgoing: hasCalls && expandable.outgoing && !directions.includes('outgoing'),
  };
}

const toGraph = (title: string, built: Built, partial = false): UsageState => ({
  graph: {
    kind: 'usages',
    title,
    nodes: [...built.nodes.values()],
    edges: [...built.edges.values()],
    groups: [...built.groups.values()],
    partial,
  },
  handles: built.handles,
});

/** The usage diagram of the symbol at `at` in `path`: its callers and callees, one level. */
export async function buildUsageGraph(
  port: LspPort,
  path: string,
  at: LspPosition,
  projectOf: ProjectOf,
  signal?: AbortSignal,
): Promise<UsageState | null> {
  const server = await port.serverOf(path);
  if (!server) return null;
  const ctx: Context = { port, projectOf, signal, symbols: new Map() };
  const built = emptyBuilt();
  const capabilities = await port.capabilities(server);
  const prepared = capabilities?.callHierarchyProvider
    ? await port.file<HierarchyItem[]>(
        path,
        'textDocument/prepareCallHierarchy',
        { position: at },
        signal,
      )
    : null;
  checkSignal(signal);
  const item = prepared?.find((i) => inWorkspace(i.path)) ?? null;
  let root: DiagramNode | null;
  if (item) root = await itemNode(ctx, built, server, item);
  else {
    // References only: the symbol under the cursor, shown as the member it names.
    const { member, type } = await enclosing(ctx, path, at);
    const named = member && member.selectionRange && rangeContains(member.selectionRange, at);
    const typeAtCursor =
      !named && type?.selectionRange && rangeContains(type.selectionRange, at) ? type : null;
    const symbol = named ? member : typeAtCursor;
    const start = symbol?.selectionRange?.start ?? at;
    const id = nodeId(path, start);
    const typeName = type ? bareName(type.name) : null;
    root = {
      id,
      label: symbol ? bareName(symbol.name) : (await wordAt(port, path, at)) || path,
      kind: symbol
        ? (KIND_OF[symbol.kind] ?? (TYPE_KINDS.has(symbol.kind) ? 'class' : 'method'))
        : 'reference',
      detail: symbol === typeAtCursor ? undefined : (typeName ?? undefined),
      group: groupFor(ctx, built, path, symbol === typeAtCursor ? null : typeName),
      place: placeOf(path, start),
    };
    built.nodes.set(id, root);
    built.handles.set(id, { server, path, at });
  }
  if (!root) return null;
  root.root = true;
  await level(ctx, built, root, built.handles.get(root.id)!, ['incoming', 'outgoing'], true);
  checkSignal(signal);
  return toGraph(root.detail ? `${root.detail}.${root.label}` : root.label, built);
}

/** One more level around `nodeId` (its callers, or its callees), merged into the state. */
export async function expandUsages(
  port: LspPort,
  state: UsageState,
  id: string,
  direction: UsageDirection,
  projectOf: ProjectOf,
  signal?: AbortSignal,
): Promise<UsageState> {
  const handle = state.handles.get(id);
  const source = state.graph.nodes.find((n) => n.id === id);
  if (!handle || !source) return state;
  const ctx: Context = { port, projectOf, signal, symbols: new Map() };
  const built: Built = {
    nodes: new Map(state.graph.nodes.map((n) => [n.id, { ...n }])),
    edges: new Map(state.graph.edges.map((e) => [e.id, { ...e }])),
    groups: new Map(state.graph.groups.map((g) => [g.id, g])),
    handles: new Map(state.handles),
  };
  const node = built.nodes.get(id)!;
  await level(ctx, built, node, handle, [direction], false);
  // What the expansion did not ask keeps its flag.
  node.expandable = {
    incoming: direction === 'incoming' ? false : !!source.expandable?.incoming,
    outgoing: direction === 'outgoing' ? false : !!source.expandable?.outgoing,
  };
  return toGraph(state.graph.title, built, state.graph.partial);
}

async function wordAt(port: LspPort, path: string, at: LspPosition) {
  const text = await port.text(path);
  const line = text?.split('\n')[at.line] ?? '';
  let start = at.character;
  let end = at.character;
  while (start > 0 && /[\w$]/.test(line[start - 1])) start--;
  while (end < line.length && /[\w$]/.test(line[end])) end++;
  return line.slice(start, end);
}

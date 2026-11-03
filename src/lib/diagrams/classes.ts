// Class diagrams (issue #54) of a file, a folder, a namespace or a selection of types, from the
// language servers:
// - the types and their members: `textDocument/documentSymbol` of each file, completed by the
//   declarations of the text (visibility, static, abstract, types: declarations.ts) and, for a
//   member whose type is not written (TypeScript inference), `textDocument/hover`, batched;
// - inheritance and implementation: `textDocument/prepareTypeHierarchy` +
//   `typeHierarchy/supertypes|subtypes` when the server has them (Roslyn LS); otherwise the base
//   list of the declaration resolved with `textDocument/definition`, and the subtypes with
//   `textDocument/implementation` (typescript-language-server has no type hierarchy);
// - associations: field and property types (and C# primary constructor parameters) that name a
//   type of the diagram.
// Every request goes through `LspPort`, a few at a time, and stops when the signal aborts.
import {
  associationTargets,
  declarationAt,
  languageOfPath,
  offsetOf,
  parseMember,
  parseTypeDeclaration,
  typeFromHover,
} from './declarations';
import {
  bareName,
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
  type LspSymbol,
} from './lspPort';
import type { DiagramEdge, DiagramGraph, DiagramNode, Member, NodeKind } from './model';

/** What a class diagram shows. */
export type ClassScope =
  | { kind: 'files'; title: string; paths: string[] }
  /** Types picked one by one (editor, "add a type"): file and position of each name. */
  | { kind: 'types'; title: string; types: { path: string; at: LspPosition }[] };

export interface ClassOptions {
  /** Also the direct supertypes and subtypes of the types of the scope. */
  hierarchy: boolean;
  /** At most this many files are read (a big folder: the first ones, `partial`). */
  maxFiles?: number;
  /** At most this many hovers for the types not written in the text. */
  maxHovers?: number;
}

interface TypeInfo {
  id: string;
  path: string;
  symbol: LspSymbol;
  node: DiagramNode;
  /** Server of its file. */
  server: string | null;
}

const MEMBER_KINDS: Record<number, Member['kind']> = {
  [SK.field]: 'field',
  [SK.property]: 'property',
  [SK.method]: 'method',
  [SK.constructor]: 'constructor',
  [SK.enumMember]: 'enum-member',
  [SK.constant]: 'constant',
  [SK.event]: 'event',
  [SK.function]: 'method',
  [SK.variable]: 'field',
};

function nodeKind(symbol: LspSymbol, keyword?: string): NodeKind {
  if (symbol.kind === SK.interface) return 'interface';
  if (symbol.kind === SK.enum) return 'enum';
  if (symbol.kind === SK.struct) return keyword === 'record' ? 'record' : 'struct';
  return keyword === 'record' ? 'record' : 'class';
}

const typeId = (path: string, name: string) => `${path}#${name}`;

/** Types of a symbol tree, nested types and namespaces included, with their container names. */
function typesOf(symbols: LspSymbol[], container = ''): { symbol: LspSymbol; container: string }[] {
  return symbols.flatMap((s) => {
    const name = bareName(s.name);
    if (TYPE_KINDS.has(s.kind))
      return [
        { symbol: s, container },
        ...typesOf(s.children ?? [], container ? `${container}.${name}` : name),
      ];
    if (s.kind === SK.namespace || s.kind === SK.module || s.kind === SK.package)
      return typesOf(s.children ?? [], container ? `${container}.${name}` : name);
    return [];
  });
}

/** Builds a class diagram (see the module comment). */
export async function buildClassGraph(
  port: LspPort,
  scope: ClassScope,
  options: ClassOptions,
  signal?: AbortSignal,
): Promise<DiagramGraph> {
  const maxFiles = options.maxFiles ?? 80;
  const symbolsCache = new Map<string, Promise<LspSymbol[]>>();
  const textCache = new Map<string, Promise<string | null>>();
  const serverCache = new Map<string, Promise<string | null>>();
  const symbolsOf = (path: string) => {
    let found = symbolsCache.get(path);
    if (!found) {
      found = port.file(path, 'textDocument/documentSymbol', {}, signal).then((a) => symbolTree(a));
      symbolsCache.set(path, found);
    }
    return found;
  };
  const textOf = (path: string) => {
    let found = textCache.get(path);
    if (!found) textCache.set(path, (found = port.text(path)));
    return found;
  };
  const serverOf = (path: string) => {
    let found = serverCache.get(path);
    if (!found) serverCache.set(path, (found = port.serverOf(path)));
    return found;
  };
  let partial = false;
  const types = new Map<string, TypeInfo>();
  const edges = new Map<string, DiagramEdge>();
  const hoverWanted: { info: TypeInfo; member: Member; at: LspPosition }[] = [];

  /** Adds the type whose symbol is `symbol` in `path` (members read from the text). */
  const addType = async (path: string, symbol: LspSymbol, container: string, root: boolean) => {
    const name = bareName(symbol.name);
    const id = typeId(path, container ? `${container}.${name}` : name);
    const known = types.get(id);
    if (known) {
      if (root) known.node.root = true;
      return known;
    }
    const text = (await textOf(path)) ?? '';
    const language = languageOfPath(path);
    const at = symbol.selectionRange?.start ?? symbol.range?.start ?? { line: 0, character: 0 };
    const declaration = text
      ? parseTypeDeclaration(language, text, offsetOf(text, at.line, at.character))
      : { bases: [] };
    const kind = nodeKind(symbol, declaration.keyword);
    const isInterface = kind === 'interface';
    const members: Member[] = [];
    const wanted: { member: Member; at: LspPosition }[] = [];
    for (const child of symbol.children ?? []) {
      const memberKind = MEMBER_KINDS[child.kind];
      if (!memberKind) continue;
      const start = child.selectionRange?.start ?? child.range?.start;
      const offset = start && text ? offsetOf(text, start.line, start.character) : -1;
      const parsed =
        offset >= 0
          ? parseMember(language, declarationAt(text, offset), memberKind, isInterface)
          : {};
      const member: Member = {
        name: memberKind === 'constructor' ? name : bareName(child.name),
        kind: memberKind,
        ...parsed,
        place: start ? placeOf(path, start) : undefined,
      };
      // TypeScript's `constructor` symbol is named after the keyword.
      if (memberKind === 'constructor' && language === 'typescript') member.name = 'constructor';
      members.push(member);
      if (!member.type && start && (memberKind === 'field' || memberKind === 'property'))
        wanted.push({ member, at: start });
    }
    // Positional records (`record OrderLineRequest(Guid ProductId, …)`): their properties.
    if (kind === 'record' && declaration.primary && !members.some((m) => m.kind === 'property'))
      for (const param of declaration.primary.split(',')) {
        const m = /^\s*(?:\[[^\]]*\]\s*)*(.+?)\s+(\w+)\s*(=.*)?$/.exec(param);
        if (m) members.push({ name: m[2], kind: 'property', type: m[1], visibility: 'public' });
      }
    const badges = [
      declaration.isAbstract && kind !== 'interface' ? 'abstract' : null,
      declaration.isStatic ? 'static' : null,
      declaration.isSealed ? 'sealed' : null,
    ].filter((b): b is string => !!b);
    // C#: the namespace, from the container symbol or the qualified name in `detail`.
    const qualified = symbol.detail?.endsWith(`.${name}`)
      ? symbol.detail.slice(0, -name.length - 1)
      : '';
    const namespace = container || (/^[\w.]+$/.test(qualified) ? qualified : '');
    const info: TypeInfo = {
      id,
      path,
      symbol,
      server: await serverOf(path),
      node: {
        id,
        label: name,
        kind,
        detail: namespace || undefined,
        badges: badges.length ? badges : undefined,
        members,
        place: placeOf(path, at),
        root: root || undefined,
      },
    };
    hoverWanted.push(...wanted.map((w) => ({ ...w, info })));
    types.set(id, info);
    return info;
  };

  /** The type of a file containing `at` (a definition or an implementation), added if new. */
  const typeAt = async (path: string, at: LspPosition): Promise<TypeInfo | null> => {
    // The innermost type whose range contains the place (a nested type before its container).
    const innermost = <T extends { symbol: LspSymbol }>(list: T[]) =>
      list
        .filter((t) => t.symbol.range && rangeContains(t.symbol.range, at))
        .reduce<T | null>(
          (best, t) =>
            !best || rangeContains(best.symbol.range!, t.symbol.range!.start) ? t : best,
          null,
        );
    const known = innermost([...types.values()].filter((t) => t.path === path));
    if (known) return known;
    const found = innermost(typesOf(await symbolsOf(path)));
    return found ? addType(path, found.symbol, found.container, false) : null;
  };

  const external = (name: string, kind: number): string => {
    const id = `external:${name}`;
    if (!types.has(id))
      types.set(id, {
        id,
        path: '',
        symbol: { name, kind },
        server: null,
        node: {
          id,
          label: name,
          kind: 'external-type',
          detail: kind === SK.interface ? 'interface' : undefined,
        },
      });
    return id;
  };

  const relate = (sub: TypeInfo, superId: string, superKind: number, where?: LspPosition) => {
    if (sub.id === superId) return;
    const target = types.get(superId);
    const interfaceTarget =
      superKind === SK.interface ||
      target?.node.kind === 'interface' ||
      (target?.node.kind === 'external-type' && target.node.detail === 'interface');
    const kind = interfaceTarget && sub.node.kind !== 'interface' ? 'implements' : 'inherits';
    const id = `${kind}:${sub.id}->${superId}`;
    if (!edges.has(id))
      edges.set(id, {
        id,
        from: sub.id,
        to: superId,
        kind,
        places: where ? [placeOf(sub.path, where)] : undefined,
      });
  };

  // 1. The types of the scope.
  if (scope.kind === 'files') {
    const paths = scope.paths.slice(0, maxFiles);
    if (scope.paths.length > maxFiles) partial = true;
    await mapLimit(
      paths,
      4,
      async (path) => {
        for (const { symbol, container } of typesOf(await symbolsOf(path)))
          // Every type of the files is the subject: none is marked (`root` is for types picked one by one).
          await addType(path, symbol, container, false);
      },
      signal,
    );
  } else {
    await mapLimit(
      scope.types,
      4,
      async ({ path, at }) => {
        const info = await typeAt(path, at);
        if (info) info.node.root = true;
      },
      signal,
    );
  }
  checkSignal(signal);
  const roots = [...types.values()];

  // 2. Inheritance and implementation.
  const hierarchyServers = new Map<string, Promise<boolean>>();
  const hasTypeHierarchy = (server: string | null) => {
    if (!server) return Promise.resolve(false);
    let found = hierarchyServers.get(server);
    if (!found) {
      found = port.capabilities(server).then((c) => !!c?.typeHierarchyProvider);
      hierarchyServers.set(server, found);
    }
    return found;
  };
  const fromItem = async (item: HierarchyItem): Promise<{ id: string; kind: number }> => {
    if (inWorkspace(item.path)) {
      const info = await typeAt(item.path, item.selectionRange.start);
      if (info) return { id: info.id, kind: item.kind };
    }
    return { id: external(bareName(item.name), item.kind), kind: item.kind };
  };
  await mapLimit(
    roots,
    4,
    async (info) => {
      if (!info.path) return;
      const at = info.symbol.selectionRange?.start ?? info.symbol.range?.start;
      if (!at) return;
      if (info.server && (await hasTypeHierarchy(info.server))) {
        const prepared = await port.file<HierarchyItem[]>(
          info.path,
          'textDocument/prepareTypeHierarchy',
          { position: at },
          signal,
        );
        const item = prepared?.[0];
        if (!item) return;
        const supers = await port.item<HierarchyItem[]>(
          info.server,
          'typeHierarchy/supertypes',
          { item },
          signal,
        );
        for (const s of supers ?? []) {
          // `object` / `System.Object` is the base of everything: not drawn.
          if (/^(object|Object)$/.test(bareName(s.name))) continue;
          const target = await fromItem(s);
          relate(info, target.id, target.kind);
        }
        if (options.hierarchy) {
          const subs = await port.item<HierarchyItem[]>(
            info.server,
            'typeHierarchy/subtypes',
            { item },
            signal,
          );
          for (const s of subs ?? []) {
            const sub = await fromItem(s);
            const subInfo = types.get(sub.id);
            if (subInfo) relate(subInfo, info.id, info.symbol.kind);
          }
        }
        return;
      }
      // Fallback: the base list of the declaration, each name resolved by its definition.
      const text = (await textOf(info.path)) ?? '';
      const declaration = parseTypeDeclaration(
        languageOfPath(info.path),
        text,
        offsetOf(text, at.line, at.character),
      );
      for (const base of declaration.bases) {
        const position = positionOf(text, base.offset);
        const answer = await port.file<LspLocation[] | LspLocation>(
          info.path,
          'textDocument/definition',
          { position },
          signal,
        );
        const list = Array.isArray(answer) ? answer : answer ? [answer] : [];
        const location = list.map(locationOf).find((l) => !!l);
        const target =
          location && inWorkspace(location.path)
            ? await typeAt(location.path, location.range.start)
            : null;
        const kind =
          base.clause === 'implements'
            ? SK.interface
            : base.clause === 'extends'
              ? SK.class
              : /^I[A-Z]/.test(base.name)
                ? SK.interface
                : SK.class;
        if (target)
          relate(info, target.id, target.node.kind === 'interface' ? SK.interface : kind, position);
        else relate(info, external(base.name, kind), kind, position);
      }
      if (options.hierarchy && (info.node.kind === 'class' || info.node.kind === 'interface')) {
        const answer = await port.file<LspLocation[]>(
          info.path,
          'textDocument/implementation',
          { position: at },
          signal,
        );
        for (const location of (answer ?? []).map(locationOf)) {
          if (!location || !inWorkspace(location.path)) continue;
          const sub = await typeAt(location.path, location.range.start);
          if (sub && sub.id !== info.id) relate(sub, info.id, info.symbol.kind);
        }
      }
    },
    signal,
  );

  // 3. Types not written in the text (TypeScript inference): asked to the server, batched.
  const hovers = hoverWanted.filter((w) => w.info).slice(0, options.maxHovers ?? 60);
  await mapLimit(
    hovers,
    4,
    async ({ info, member, at }) => {
      const answer = await port.file<{ contents?: unknown }>(
        info.path,
        'textDocument/hover',
        { position: at },
        signal,
      );
      const type = answer ? typeFromHover(answer.contents, member.name) : undefined;
      if (type) member.type = type;
    },
    signal,
  );

  // 4. Associations: member types (and primary constructor parameters) naming a shown type.
  const byName = new Map<string, TypeInfo>();
  for (const info of types.values())
    if (!byName.has(info.node.label)) byName.set(info.node.label, info);
  for (const info of types.values()) {
    const sources: { label: string; type: string; place?: Member['place'] }[] = [];
    for (const m of info.node.members ?? [])
      if ((m.kind === 'field' || m.kind === 'property') && m.type)
        sources.push({ label: m.name, type: m.type, place: m.place });
    if (info.path) {
      const text = (await textOf(info.path)) ?? '';
      const at = info.symbol.selectionRange?.start;
      if (text && at && languageOfPath(info.path) === 'csharp' && info.node.kind !== 'record') {
        const primary = parseTypeDeclaration(
          'csharp',
          text,
          offsetOf(text, at.line, at.character),
        ).primary;
        for (const param of primary?.split(',') ?? []) {
          const m = /^\s*(?:\[[^\]]*\]\s*)*(.+?)\s+(\w+)\s*(=.*)?$/.exec(param);
          if (m) sources.push({ label: m[2], type: m[1], place: info.node.place });
        }
      }
    }
    for (const source of sources)
      for (const target of associationTargets(source.type, (n) => byName.has(n))) {
        const to = byName.get(target.name)!;
        if (to.id === info.id && !target.many) continue;
        const id = `association:${info.id}->${to.id}:${source.label}`;
        edges.set(id, {
          id,
          from: info.id,
          to: to.id,
          kind: 'association',
          label: source.label,
          many: target.many || undefined,
          places: source.place ? [source.place] : undefined,
        });
      }
  }

  // `Circle → Shape` is implied by `Circle → Base → Shape` (TypeScript's implementations are
  // transitive): only the direct relations are drawn.
  const hierarchy = [...edges.values()].filter(
    (e) => e.kind === 'inherits' || e.kind === 'implements',
  );
  const supers = new Map<string, string[]>();
  for (const e of hierarchy) supers.set(e.from, [...(supers.get(e.from) ?? []), e.to]);
  const reaches = (from: string, to: string, skip: string) => {
    const seen = new Set<string>();
    const stack = (supers.get(from) ?? []).filter((s) => s !== skip);
    while (stack.length) {
      const id = stack.pop()!;
      if (id === to) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(supers.get(id) ?? []));
    }
    return false;
  };
  for (const e of hierarchy) if (reaches(e.from, e.to, e.to)) edges.delete(e.id);

  // Groups: the namespace (C#) or the folder (TypeScript) of the types.
  const groups = new Map<string, { id: string; label: string; kind: 'namespace' }>();
  const nodes = [...types.values()].map((info) => {
    const label =
      info.node.detail ?? (info.path ? info.path.split('/').slice(0, -1).join('/') : '');
    if (!info.path || !label) return info.node;
    const id = `ns:${label}`;
    if (!groups.has(id)) groups.set(id, { id, label, kind: 'namespace' });
    return { ...info.node, group: id };
  });
  return {
    kind: 'classes',
    title: scope.title,
    nodes,
    edges: [...edges.values()],
    groups: [...groups.values()],
    partial,
  };
}

function positionOf(text: string, offset: number): LspPosition {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { line, character: offset - (before.lastIndexOf('\n') + 1) };
}

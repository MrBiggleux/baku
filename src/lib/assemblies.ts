// Assembly explorer (ADR 0015, P2-M8): the rows of its tree, built from the assemblies loaded,
// the nodes expanded and the filter. Pure, tested (assemblies.test.ts); the panel virtualises
// the rows (components/assemblies/AssembliesPanel.tsx).
import type { AssemblyInfo, AssemblyMember, AssemblySearchHit, AssemblyType } from './types';

/** An assembly of the list: loaded, loading, or failed (its error, translated by the panel). */
export type AssemblyEntry =
  | { path: string; state: 'loading' }
  | { path: string; state: 'loaded'; info: AssemblyInfo }
  | { path: string; state: 'failed'; error: unknown };

/** Members of a type, by `typeKey`: loading, loaded or failed. */
export type MembersEntry =
  | { state: 'loading' }
  | { state: 'loaded'; members: AssemblyMember[] }
  | { state: 'failed'; error: unknown };

export type AssemblyRow =
  | { kind: 'assembly'; key: string; depth: number; entry: AssemblyEntry; expanded: boolean }
  | { kind: 'namespace'; key: string; depth: number; path: string; name: string; expanded: boolean }
  | {
      kind: 'type';
      key: string;
      depth: number;
      path: string;
      type: AssemblyType;
      expanded: boolean;
      /** Shown when the filter flattens the tree: the type's namespace. */
      detail?: string;
    }
  | {
      kind: 'member';
      key: string;
      depth: number;
      path: string;
      type: AssemblyType;
      member: AssemblyMember;
      /** A member found by the search: its type's name. */
      detail?: string;
    }
  | { kind: 'status'; key: string; depth: number; state: 'loading' | 'failed'; error?: unknown };

export const namespaceKey = (path: string, namespace: string) =>
  `${path}\u0000ns\u0000${namespace}`;
export const typeKey = (path: string, fullName: string) => `${path}\u0000t\u0000${fullName}`;

/** File name of an assembly path (`/x/bin/Shop.Api.dll` → `Shop.Api.dll`). */
export const assemblyFile = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** `.NETCoreApp,Version=v8.0` → `net8.0`, `.NETFramework,Version=v4.8` → `net48`. */
export function shortFramework(framework: string): string {
  const version = /Version=v(\d+(?:\.\d+)*)/.exec(framework)?.[1];
  if (!version) return framework;
  if (framework.startsWith('.NETCoreApp'))
    return Number(version.split('.')[0]) >= 5 ? `net${version}` : `netcoreapp${version}`;
  if (framework.startsWith('.NETStandard')) return `netstandard${version}`;
  if (framework.startsWith('.NETFramework')) return `net${version.replace(/\./g, '')}`;
  return framework;
}

/** A type matches the filter by its name, or its full name when the filter has a dot. */
export function typeMatches(type: AssemblyType, filter: string): boolean {
  const query = filter.trim().toLowerCase();
  if (!query) return true;
  const haystack = query.includes('.') ? `${type.namespace}.${type.name}` : type.name;
  return haystack.toLowerCase().includes(query);
}

const KIND_ORDER: Record<AssemblyMember['kind'], number> = {
  constant: 0,
  field: 1,
  constructor: 2,
  property: 3,
  event: 4,
  method: 5,
  operator: 6,
};

/** Members as the tree shows them: constants, fields, constructors, properties, events, methods. */
export function sortMembers(members: readonly AssemblyMember[]): AssemblyMember[] {
  return [...members].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name),
  );
}

/**
 * The visible rows. With a filter, each assembly lists its matching types flat (namespace as
 * detail), the members of an expanded type still shown, then the members the search found
 * (`hits`, their type as detail); without, assembly › namespace › type (nested types under
 * theirs) › members.
 */
export function buildRows(
  entries: readonly AssemblyEntry[],
  expanded: ReadonlySet<string>,
  members: Readonly<Record<string, MembersEntry>>,
  filter: string,
  hits: readonly AssemblySearchHit[] = [],
): AssemblyRow[] {
  const rows: AssemblyRow[] = [];
  const filtering = filter.trim() !== '';
  const memberRows = (path: string, type: AssemblyType, depth: number) => {
    const key = typeKey(path, type.fullName);
    const entry = members[key];
    if (!entry || entry.state === 'loading')
      rows.push({ kind: 'status', key: `${key}\u0000loading`, depth, state: 'loading' });
    else if (entry.state === 'failed')
      rows.push({
        kind: 'status',
        key: `${key}\u0000failed`,
        depth,
        state: 'failed',
        error: entry.error,
      });
    else
      for (const member of sortMembers(entry.members))
        rows.push({
          kind: 'member',
          key: `${key}\u0000${member.token}`,
          depth,
          path,
          type,
          member,
        });
  };
  for (const entry of entries) {
    const open = filtering || expanded.has(entry.path);
    rows.push({ kind: 'assembly', key: entry.path, depth: 0, entry, expanded: open });
    if (!open) continue;
    if (entry.state !== 'loaded') {
      rows.push({
        kind: 'status',
        key: `${entry.path}\u0000status`,
        depth: 1,
        state: entry.state,
        error: entry.state === 'failed' ? entry.error : undefined,
      });
      continue;
    }
    const { path } = entry;
    const types = entry.info.types;
    if (filtering) {
      for (const type of types) {
        if (!typeMatches(type, filter)) continue;
        const key = typeKey(path, type.fullName);
        const isOpen = expanded.has(key);
        rows.push({
          kind: 'type',
          key,
          depth: 1,
          path,
          type,
          expanded: isOpen,
          detail: type.namespace || undefined,
        });
        if (isOpen) memberRows(path, type, 2);
      }
      for (const hit of hits)
        if (hit.path === path)
          rows.push({
            kind: 'member',
            key: `${typeKey(path, hit.type.fullName)}\u0000hit\u0000${hit.member.token}`,
            depth: 1,
            path,
            type: hit.type,
            member: hit.member,
            detail: hit.type.name,
          });
      continue;
    }
    const nested = new Map<string, AssemblyType[]>();
    for (const type of types)
      if (type.declaringType)
        nested.set(type.declaringType, [...(nested.get(type.declaringType) ?? []), type]);
    const typeRows = (type: AssemblyType, depth: number) => {
      const key = typeKey(path, type.fullName);
      const isOpen = expanded.has(key);
      rows.push({ kind: 'type', key, depth, path, type, expanded: isOpen });
      if (!isOpen) return;
      for (const child of nested.get(type.fullName) ?? []) typeRows(child, depth + 1);
      memberRows(path, type, depth + 1);
    };
    const namespaces = new Map<string, AssemblyType[]>();
    for (const type of types)
      if (!type.declaringType)
        namespaces.set(type.namespace, [...(namespaces.get(type.namespace) ?? []), type]);
    for (const [namespace, list] of [...namespaces].sort(([a], [b]) => a.localeCompare(b))) {
      const key = namespaceKey(path, namespace);
      const isOpen = expanded.has(key);
      rows.push({ kind: 'namespace', key, depth: 1, path, name: namespace, expanded: isOpen });
      if (!isOpen) continue;
      for (const type of [...list].sort((a, b) => a.name.localeCompare(b.name))) typeRows(type, 2);
    }
  }
  return rows;
}

/** Index of the row a key goes to (`ArrowLeft` on a child: its parent). */
export function parentIndex(rows: readonly AssemblyRow[], index: number): number {
  const depth = rows[index]?.depth ?? 0;
  for (let i = index - 1; i >= 0; i--) if (rows[i].depth < depth) return i;
  return -1;
}

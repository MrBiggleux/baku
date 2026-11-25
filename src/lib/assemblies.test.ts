import { describe, expect, it } from 'vitest';
import {
  buildRows,
  namespaceKey,
  parentIndex,
  shortFramework,
  sortMembers,
  typeKey,
  typeMatches,
  type AssemblyEntry,
} from './assemblies';
import type { AssemblyMember, AssemblyType } from './types';

const type = (fullName: string, extra: Partial<AssemblyType> = {}): AssemblyType => {
  const dot = fullName.lastIndexOf('.');
  return {
    fullName,
    namespace: fullName.slice(0, dot),
    name: fullName
      .slice(dot + 1)
      .split('+')
      .pop()!,
    kind: 'class',
    visibility: 'public',
    ...extra,
  };
};

const PATH = '/w/bin/Shop.dll';
const entry: AssemblyEntry = {
  path: PATH,
  state: 'loaded',
  info: {
    path: PATH,
    name: 'Shop',
    version: '1.0.0.0',
    fullName: 'Shop, Version=1.0.0.0',
    metadataVersion: 'v4.0.30319',
    targetFramework: '.NETCoreApp,Version=v8.0',
    references: [],
    types: [
      type('Shop.Orders.Order'),
      type('Shop.Orders.Order+Line', { declaringType: 'Shop.Orders.Order', name: 'Line' }),
      type('Shop.Pricing.Calculator'),
      type('Shop.Orders.Cart'),
    ],
  },
};

const member = (token: number, name: string, kind: AssemblyMember['kind']): AssemblyMember => ({
  token,
  name,
  signature: name,
  kind,
  visibility: 'public',
  isStatic: false,
});

describe('assembly explorer tree', () => {
  it('nests namespaces, types, nested types and members', () => {
    const order = typeKey(PATH, 'Shop.Orders.Order');
    const expanded = new Set([PATH, namespaceKey(PATH, 'Shop.Orders'), order]);
    const rows = buildRows(
      [entry],
      expanded,
      {
        [order]: {
          state: 'loaded',
          members: [member(2, 'Place', 'method'), member(1, '.ctor', 'constructor')],
        },
      },
      '',
    );
    expect(rows.map((r) => `${r.depth}:${r.kind}`)).toEqual([
      '0:assembly',
      '1:namespace',
      '2:type',
      '2:type',
      '3:type',
      '3:member',
      '3:member',
      '1:namespace',
    ]);
    const names = rows.map((r) =>
      r.kind === 'type' ? r.type.name : r.kind === 'member' ? r.member.name : r.kind,
    );
    expect(names.slice(2, 7)).toEqual(['Cart', 'Order', 'Line', '.ctor', 'Place']);
    expect(parentIndex(rows, 4)).toBe(3);
  });

  it('flattens the matching types when filtering, and shows loading members', () => {
    const order = typeKey(PATH, 'Shop.Orders.Order');
    const rows = buildRows([entry], new Set([order]), {}, 'ord');
    expect(rows.map((r) => (r.kind === 'type' ? `${r.type.name}@${r.detail}` : r.kind))).toEqual([
      'assembly',
      'Order@Shop.Orders',
      'status',
    ]);
    expect(typeMatches(type('Shop.Pricing.Calculator'), 'pricing.calc')).toBe(true);
    expect(typeMatches(type('Shop.Pricing.Calculator'), 'pricing')).toBe(false);
  });

  it('lists the members the search found under their assembly, their type as detail', () => {
    const hit = {
      path: PATH,
      type: type('Shop.Pricing.Calculator'),
      member: member(7, 'Compute', 'method'),
    };
    const rows = buildRows([entry], new Set(), {}, 'compute', [hit]);
    expect(rows.at(-1)).toMatchObject({ kind: 'member', depth: 1, detail: 'Calculator' });
    // Without a filter, the search's results are not shown.
    expect(buildRows([entry], new Set(), {}, '', [hit]).some((r) => r.kind === 'member')).toBe(
      false,
    );
  });

  it('shows a loading or failed assembly', () => {
    const rows = buildRows(
      [{ path: '/x.dll', state: 'failed', error: { code: 'x' } }],
      new Set(['/x.dll']),
      {},
      '',
    );
    expect(rows[1]).toMatchObject({ kind: 'status', state: 'failed' });
  });

  it('names frameworks and orders members', () => {
    expect(shortFramework('.NETCoreApp,Version=v8.0')).toBe('net8.0');
    expect(shortFramework('.NETCoreApp,Version=v3.1')).toBe('netcoreapp3.1');
    expect(shortFramework('.NETFramework,Version=v4.7.2')).toBe('net472');
    expect(shortFramework('.NETStandard,Version=v2.0')).toBe('netstandard2.0');
    expect(
      sortMembers([
        member(1, 'B', 'method'),
        member(2, 'A', 'property'),
        member(3, 'C', 'field'),
      ]).map((m) => m.name),
    ).toEqual(['C', 'A', 'B']);
  });
});

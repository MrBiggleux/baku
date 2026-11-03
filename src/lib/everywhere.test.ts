import { describe, expect, it } from 'vitest';
import {
  isType,
  mergeSymbols,
  recentFirst,
  recentMatches,
  TAB_KINDS,
  textRows,
} from './everywhere';
import type { RecentItem } from '../store/searchEverywhere';

const recent: RecentItem[] = [
  { kind: 'file', key: 'src/Order.cs', label: 'Order.cs' },
  { kind: 'action', key: 'view.toggleSidebar', label: 'Toggle the Explorer' },
  { kind: 'symbol', key: 'src/Order.cs:12:5:Order', label: 'Order', symbolKind: 5 },
];

describe('search everywhere', () => {
  it('puts the recent items first, most recent first, the others in their order', () => {
    const items = [
      { kind: 'file' as const, key: 'src/A.cs', label: 'A.cs' },
      { kind: 'symbol' as const, key: 'src/Order.cs:12:5:Order', label: 'Order' },
      { kind: 'file' as const, key: 'src/B.cs', label: 'B.cs' },
      { kind: 'file' as const, key: 'src/Order.cs', label: 'Order.cs' },
    ];
    expect(recentFirst(items, recent).map((i) => i.key)).toEqual([
      'src/Order.cs',
      'src/Order.cs:12:5:Order',
      'src/A.cs',
      'src/B.cs',
    ]);
  });

  it('lists the recent items of a tab that match the query', () => {
    expect(recentMatches(recent, '', TAB_KINDS.all).map((r) => r.label)).toEqual([
      'Order.cs',
      'Toggle the Explorer',
      'Order',
    ]);
    expect(recentMatches(recent, 'ord', TAB_KINDS.files)).toEqual([
      { ...recent[0], labelMatches: [0, 1, 2] },
    ]);
    expect(recentMatches(recent, 'zz', TAB_KINDS.all)).toEqual([]);
  });

  it('tells types from other symbols, and merges the servers once', () => {
    expect(isType({ kind: 5 })).toBe(true);
    expect(isType({ kind: 11 })).toBe(true);
    expect(isType({ kind: 6 })).toBe(false);
    const symbol = { name: 'Order', kind: 5, container: '', path: 'a.cs', line: 1, column: 1 };
    expect(mergeSymbols([[symbol], [symbol, { ...symbol, line: 2 }]])).toHaveLength(2);
  });

  it('flattens the text matches, at most a limit', () => {
    const match = (line: number) => ({ line, column: 3, length: 2, text: 'a bc d', start: 2 });
    const rows = textRows(
      [
        { path: 'a.ts', matches: [match(1), match(4)] },
        { path: 'b.ts', matches: [match(2)] },
      ],
      2,
    );
    expect(rows.map((r) => `${r.path}:${r.line}`)).toEqual(['a.ts:1', 'a.ts:4']);
  });
});

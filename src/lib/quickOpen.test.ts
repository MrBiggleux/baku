import { describe, expect, it } from 'vitest';
import {
  highlightRuns,
  matchPositions,
  parseQuickQuery,
  prefixOf,
  rankSymbols,
  splitPathMatch,
  type SymbolEntry,
} from './quickOpen';

describe('quick open queries', () => {
  it('reads the kind from the first character', () => {
    expect(parseQuickQuery('orders')).toEqual({ kind: 'files', text: 'orders' });
    expect(parseQuickQuery('>build')).toEqual({ kind: 'commands', text: 'build' });
    expect(parseQuickQuery('@ Get')).toEqual({ kind: 'symbols', text: 'Get' });
    expect(parseQuickQuery('#Order')).toEqual({ kind: 'workspaceSymbols', text: 'Order' });
    expect(prefixOf('workspaceSymbols')).toBe('#');
    expect(prefixOf('files')).toBe('');
  });

  it('highlights matched characters', () => {
    expect(highlightRuns('Order.cs', [0, 1, 6])).toEqual([
      { text: 'Or', match: true },
      { text: 'der.', match: false },
      { text: 'c', match: true },
      { text: 's', match: false },
    ]);
  });

  it('splits a file match into name and folder', () => {
    expect(splitPathMatch('src/Api/OrdersController.cs', [0, 8, 14])).toEqual({
      name: 'OrdersController.cs',
      nameMatches: [0, 6],
      dir: 'src/Api',
      dirMatches: [0],
    });
    expect(splitPathMatch('README.md', [0])).toEqual({
      name: 'README.md',
      nameMatches: [0],
      dir: '',
      dirMatches: [],
    });
  });

  it('matches symbol names on word starts', () => {
    expect(matchPositions('gao', 'GetAllOrders')).toEqual([0, 3, 6]);
    expect(matchPositions('order', 'GetAllOrders')).toEqual([6, 7, 8, 9, 10]);
    expect(matchPositions('xyz', 'GetAllOrders')).toBeNull();
    expect(matchPositions('', 'x')).toEqual([]);
  });

  it('ranks symbols, file order without a query', () => {
    const symbol = (name: string, line: number): SymbolEntry => ({
      name,
      kind: 6,
      container: 'OrdersController',
      path: 'src/A.cs',
      line,
      column: 5,
    });
    const symbols = [symbol('Get', 10), symbol('GetAll', 20), symbol('Post', 30)];
    expect(rankSymbols(symbols, '').map((s) => s.name)).toEqual(['Get', 'GetAll', 'Post']);
    expect(rankSymbols(symbols, 'getall').map((s) => s.name)).toEqual(['GetAll']);
    expect(rankSymbols(symbols, 'get').map((s) => s.name)).toEqual(['Get', 'GetAll']);
  });
});

import { describe, expect, it } from 'vitest';
import type { DumpNode } from '../types';
import { gridText, isNumeric, stackFrames, summary } from './dump';

const s = (v: string, t = 'String'): DumpNode => ({ k: 's', t, v });

describe('scratch results', () => {
  const grid: DumpNode = {
    k: 'l',
    t: 'List<Product>',
    count: 2,
    more: true,
    cols: ['Id', 'Name'],
    rows: [
      [s('1', 'Int32'), s('Tea, green')],
      [s('2', 'Int32'), { k: 'null' }],
    ],
  };

  it('summarises nodes', () => {
    expect(summary(grid)).toBe('List<Product> (2+)');
    expect(summary({ k: 'x', t: 'InvalidOperationException', message: 'boom', stack: '' })).toBe(
      'InvalidOperationException: boom',
    );
    expect(isNumeric(s('3', 'Decimal'))).toBe(true);
    expect(isNumeric(s('3'))).toBe(false);
  });

  it('copies a grid as TSV or CSV', () => {
    expect(gridText(grid, 'tsv')).toBe('Id\tName\n1\tTea, green\n2\t');
    expect(gridText(grid, 'csv')).toBe('Id,Name\n1,"Tea, green"\n2,');
  });

  it('finds the locations of the stack frames', () => {
    const frames = stackFrames(
      'System.InvalidOperationException: boom\n   at Shop.Order.Total() in /src/Order.cs:line 42\n   à Shop.Api.Run() dans C:\\src\\Api.cs:ligne 7\n   at System.Linq.Enumerable.Sum()',
    );
    expect(frames.map((f) => [f.file, f.line])).toEqual([
      [undefined, undefined],
      ['/src/Order.cs', 42],
      ['C:\\src\\Api.cs', 7],
      [undefined, undefined],
    ]);
  });
});

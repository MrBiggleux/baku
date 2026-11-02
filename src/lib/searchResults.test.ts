import { describe, expect, it } from 'vitest';
import { mergeFiles, previewParts, searchRows, splitGlobs } from './searchResults';
import type { FileMatches } from './types';

const file = (path: string, count = 1): FileMatches => ({
  path,
  matches: Array.from({ length: count }, (_, i) => ({
    line: i + 1,
    column: 1,
    length: 5,
    text: 'Order x',
    start: 0,
  })),
});

describe('search results', () => {
  it('merges batches sorted by path, keeping the file objects', () => {
    const a = file('src/a.cs');
    const c = file('src/c.cs');
    const merged = mergeFiles([a, c], [file('z.md'), file('src/b.cs'), file('README.md')]);
    expect(merged.map((f) => f.path)).toEqual([
      'README.md',
      'src/a.cs',
      'src/b.cs',
      'src/c.cs',
      'z.md',
    ]);
    expect(merged[1]).toBe(a);
    const same: FileMatches[] = [a];
    expect(mergeFiles(same, [])).toBe(same);
  });

  it('builds file and match rows, stable while results stream in', () => {
    const a = file('src/Orders/Order.cs', 2);
    const b = file('README.md');
    const rows = searchRows([b, a], new Set());
    expect(rows.map((r) => r.key)).toEqual([
      'f:README.md',
      'm:README.md:0',
      'f:src/Orders/Order.cs',
      'm:src/Orders/Order.cs:0',
      'm:src/Orders/Order.cs:1',
    ]);
    expect(rows[2]).toMatchObject({ name: 'Order.cs', dir: 'src/Orders', count: 2 });
    // Same row objects for the same file: memoised rows do not re-render.
    const again = searchRows([b, a, file('z.md')], new Set());
    expect(again[2]).toBe(rows[2]);
    expect(again[3]).toBe(rows[3]);
    const collapsed = searchRows([b, a], new Set(['src/Orders/Order.cs']));
    expect(collapsed.map((r) => r.key)).toEqual(['f:README.md', 'm:README.md:0', rows[2].key]);
    expect(collapsed[2]).toMatchObject({ expanded: false });
  });

  it('splits globs and the preview around the match', () => {
    expect(splitGlobs(' *.cs, src/** ,, ')).toEqual(['*.cs', 'src/**']);
    expect(
      previewParts({ line: 1, column: 7, length: 5, text: 'class Order {', start: 6 }),
    ).toEqual(['class ', 'Order', ' {']);
    // Match cut by the preview: highlighted up to the end.
    expect(previewParts({ line: 1, column: 1, length: 9, text: 'abcd', start: 2 })).toEqual([
      'ab',
      'cd',
      '',
    ]);
  });
});

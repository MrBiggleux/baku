import { describe, expect, it } from 'vitest';
import { demoApplyEdits, demoDigest, demoOccurrences } from './backend/demoReplace';
import { applyEdits } from './rename';
import {
  fromLspEdit,
  keptEdits,
  occurrenceChange,
  occurrenceKey,
  replaceFiles,
  toLspEdit,
} from './replace';
import type { ReplaceOccurrence, SearchOptions } from './types';

const occurrence = (line: number, column: number, length: number, text: string, lineText: string) =>
  ({ line, column, length, text, lineText, lineStart: 0 }) satisfies ReplaceOccurrence;

const search = (query: string, regex = false): SearchOptions => ({
  query,
  regex,
  caseSensitive: false,
  wholeWord: false,
  include: [],
  exclude: [],
  includeIgnored: false,
});

describe('replace in files', () => {
  it('shows each occurrence alone on its line, line breaks as ↵', () => {
    const line = 'var order = GetOrder(order);';
    expect(occurrenceChange(occurrence(3, 5, 5, 'item', line))).toEqual({
      line: 3,
      before: line,
      after: 'var item = GetOrder(order);',
    });
    expect(occurrenceChange(occurrence(3, 22, 5, 'a\r\nb', line)).after).toBe(
      'var order = GetOrder(a ↵ b);',
    );
    // A cut line: the column is counted from the start of the cut.
    expect(
      occurrenceChange({ ...occurrence(1, 105, 3, 'B', 'xxAAAyy'), lineStart: 102 }).after,
    ).toBe('xxByy');
  });

  it('turns the engine files into preview files and keeps the chosen occurrences', () => {
    const files = replaceFiles(
      [
        {
          path: 'src/Order.cs',
          digest: '1',
          occurrences: [
            occurrence(1, 7, 5, 'Item', 'class Order : Order'),
            occurrence(1, 15, 5, 'Item', 'class Order : Order'),
          ],
        },
      ],
      (path) => `@ui/${path}`,
      (location) => location === '@ui/src/Order.cs',
    );
    expect(files[0]).toMatchObject({ path: '@ui/src/Order.cs', open: true, occurrences: true });
    expect(files[0].changes.map((c) => c.after)).toEqual([
      'class Item : Order',
      'class Order : Item',
    ]);
    expect(applyEdits('class Order : Order', files[0].edits)).toBe('class Item : Item');
    const kept = keptEdits(files[0], new Set([occurrenceKey('@ui/src/Order.cs', 0)]));
    expect(applyEdits('class Order : Order', kept.edits)).toBe('class Order : Item');
    expect(keptEdits(files[0], new Set())).toBe(files[0]);
    // Engine edits ↔ LSP edits.
    const edit = { line: 2, column: 3, endLine: 2, endColumn: 8, text: 'x' };
    expect(fromLspEdit(toLspEdit(edit))).toEqual(edit);
  });

  it('demo engine: regex groups, digests and undo as the engine', () => {
    const text = 'GetTotal(order)\r\nGetCount(items)\r\n';
    const found = demoOccurrences(
      text,
      search('Get(?<what>\\w+)\\((\\w+)\\)', true),
      '${what}Of($2)$$\\n',
    );
    expect(found.map((o) => o.text)).toEqual(['TotalOf(order)$\r\n', 'CountOf(items)$\r\n']);
    expect(demoOccurrences('a.b', search('.'), 'x')).toHaveLength(1);
    const edits = found.map((o) => ({
      line: o.line,
      column: o.column,
      endLine: o.line,
      endColumn: o.column + o.length,
      text: o.text,
    }));
    const applied = demoApplyEdits(text, edits);
    expect(applied.text).toBe('TotalOf(order)$\r\n\r\nCountOf(items)$\r\n\r\n');
    expect(demoApplyEdits(applied.text, applied.undo).text).toBe(text);
    // FNV-1a 64 of the UTF-8 bytes, as `baku_core::replace::digest`.
    expect(demoDigest('')).toBe('cbf29ce484222325');
    expect(demoDigest('a')).toBe('af63dc4c8601ec8c');
  });
});

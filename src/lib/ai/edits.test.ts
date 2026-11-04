import { describe, expect, it } from 'vitest';
import { applyEdits } from '../rename';
import {
  applyHunks,
  applySnippets,
  changeCounts,
  diffHunks,
  hunkEdits,
  proposedFile,
  resultOf,
  segments,
  withLineEnds,
} from './edits';

const BEFORE = ['class A', '{', '    int x;', '    int y;', '}', ''].join('\n');
const AFTER = ['class A', '{', '    long x;', '    int y;', '    int z;', '}', ''].join('\n');

describe('AI edits', () => {
  it('cuts a text into lines with their line ends', () => {
    expect(segments('')).toEqual([]);
    expect(segments('a\r\nb\nc')).toEqual(['a\r\n', 'b\n', 'c']);
    expect(segments('a\n\n')).toEqual(['a\n', '\n']);
  });

  it('applies snippets that appear once, and says why otherwise', () => {
    expect(applySnippets(BEFORE, [{ oldText: 'int x;', newText: 'long x;' }])).toEqual({
      text: BEFORE.replace('int x;', 'long x;'),
    });
    expect(applySnippets(BEFORE, [{ oldText: 'nothing', newText: '' }])).toEqual({
      problem: { kind: 'not-found', index: 0 },
    });
    expect(
      applySnippets(BEFORE, [
        { oldText: 'class A', newText: 'class B' },
        { oldText: '    int', newText: '' },
      ]),
    ).toEqual({ problem: { kind: 'ambiguous', index: 1, count: 2 } });
    // A new file: an empty snippet on an empty text.
    expect(applySnippets('', [{ oldText: '', newText: 'new' }])).toEqual({ text: 'new' });
  });

  it('keeps the CRLF line ends of a file', () => {
    const crlf = 'a\r\nb\r\nc\r\n';
    expect(applySnippets(crlf, [{ oldText: 'a\nb', newText: 'x\ny' }])).toEqual({
      text: 'x\r\ny\r\nc\r\n',
    });
    expect(withLineEnds('x\ny\n', crlf)).toBe('x\r\ny\r\n');
    expect(withLineEnds('x\ny\n', 'a\n')).toBe('x\ny\n');
  });

  it('finds the changed lines as hunks', () => {
    const hunks = diffHunks(BEFORE, AFTER);
    expect(hunks).toEqual([
      {
        oldStart: 2,
        oldCount: 1,
        newStart: 2,
        newCount: 1,
        removed: ['    int x;'],
        added: ['    long x;'],
      },
      { oldStart: 4, oldCount: 0, newStart: 4, newCount: 1, removed: [], added: ['    int z;'] },
    ]);
    expect(diffHunks(BEFORE, BEFORE)).toEqual([]);
    expect(changeCounts({ hunks, accepted: [0, 1] })).toEqual({ added: 2, removed: 1 });
  });

  it('applies every hunk, some of them, or none', () => {
    const hunks = diffHunks(BEFORE, AFTER);
    expect(applyHunks(BEFORE, AFTER, hunks, [0, 1])).toBe(AFTER);
    expect(applyHunks(BEFORE, AFTER, hunks, [1])).toBe(BEFORE.replace('}', '    int z;\n}'));
    expect(applyHunks(BEFORE, AFTER, hunks, [])).toBe(BEFORE);
  });

  it('gives the hunks as LSP edits that the editor applies the same way', () => {
    const cases: [string, string][] = [
      [BEFORE, AFTER],
      ['a\nb', 'a\nb\nc'],
      ['a\nb\n', 'a'],
      ['', 'new file\n'],
      ['x\r\ny\r\n', 'x\r\nz\r\ny\r\n'],
      ['one\ntwo\nthree', 'zero\ntwo\nfour'],
    ];
    for (const [before, after] of cases) {
      const hunks = diffHunks(before, after);
      const all = hunks.map((_, i) => i);
      expect(applyEdits(before, hunkEdits(before, after, hunks, all)), after).toBe(after);
      expect(applyHunks(before, after, hunks, all)).toBe(after);
    }
  });

  it('builds a proposed file with every hunk accepted', () => {
    const file = proposedFile('src/A.cs', BEFORE, AFTER);
    expect(file.accepted).toEqual([0, 1]);
    expect(resultOf(file)).toBe(AFTER);
    expect(resultOf({ ...file, accepted: [0] })).toBe(BEFORE.replace('int x;', 'long x;'));
  });
});

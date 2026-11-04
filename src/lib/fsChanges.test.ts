import { describe, expect, it } from 'vitest';
import {
  diskChangeAction,
  hashText,
  listingsToReload,
  minimalEdit,
  sameListing,
  touches,
} from './fsChanges';
import type { DirListings } from './explorerTree';
import type { FileEntry } from './types';

const entry = (path: string, isDir = false): FileEntry => ({
  name: path.split('/').pop()!,
  path,
  isDir,
  ignored: false,
});

describe('explorer invalidation', () => {
  const dirs: DirListings = {
    '': [entry('src', true), entry('README.md')],
    src: [entry('src/Program.cs')],
    'src/gen': 'loading',
  };

  it('reloads only the loaded listings of the changed directories', () => {
    expect(listingsToReload(dirs, ['src', 'docs'])).toEqual(['src']);
    expect(listingsToReload(dirs, [''])).toEqual(['']);
    // Being loaded: its answer comes anyway.
    expect(listingsToReload(dirs, ['src/gen'])).toEqual([]);
    expect(listingsToReload(dirs, [])).toEqual([]);
  });

  it('reloads every loaded listing when everything may have changed', () => {
    expect(listingsToReload(dirs, null).sort()).toEqual(['', 'src']);
  });

  it('keeps a listing that did not change', () => {
    const a = [entry('src', true), entry('a.cs')];
    expect(sameListing(a, [entry('src', true), entry('a.cs')])).toBe(true);
    expect(sameListing(a, [entry('src', true)])).toBe(false);
    expect(sameListing(a, [entry('src', true), { ...entry('a.cs'), ignored: true }])).toBe(false);
  });
});

describe('open documents', () => {
  it('finds the documents touched by a batch', () => {
    expect(touches(['src/a.cs'], 'src/a.cs')).toBe(true);
    expect(touches(['src/a.cs'], 'src/b.cs')).toBe(false);
    expect(touches(null, 'src/b.cs')).toBe(true);
  });

  it('reloads, asks or does nothing', () => {
    const saved = hashText('class A {}');
    expect(diskChangeAction(false, saved, hashText('class A {}'))).toBe('none');
    expect(diskChangeAction(true, saved, hashText('class A {}'))).toBe('none');
    expect(diskChangeAction(false, saved, hashText('class B {}'))).toBe('reload');
    expect(diskChangeAction(true, saved, hashText('class B {}'))).toBe('conflict');
  });

  it('fingerprints texts', () => {
    expect(hashText('abc')).toBe(hashText('abc'));
    expect(hashText('abc')).not.toBe(hashText('abd'));
    expect(hashText('a\r\nb')).not.toBe(hashText('a\nb'));
    expect(Number.isSafeInteger(hashText('x'.repeat(10_000)))).toBe(true);
  });

  it('replaces only the changed part of a text', () => {
    const apply = (before: string, after: string) => {
      const edit = minimalEdit(before, after);
      return edit ? before.slice(0, edit.start) + edit.text + before.slice(edit.end) : before;
    };
    expect(minimalEdit('same', 'same')).toBeNull();
    expect(minimalEdit('let a = 1;\nlet b = 2;\n', 'let a = 1;\nlet b = 3;\n')).toEqual({
      start: 19,
      end: 20,
      text: '3',
    });
    expect(minimalEdit('abc', 'abXc')).toEqual({ start: 2, end: 2, text: 'X' });
    expect(minimalEdit('aaa', 'aa')).toEqual({ start: 2, end: 3, text: '' });
    // Neither a surrogate pair nor a CRLF is split.
    const emoji = minimalEdit('a😀b', 'a😃b')!;
    expect(emoji.start).toBe(1);
    expect(emoji.end).toBe(3);
    const crlf = minimalEdit('a\r\nb', 'a\nb')!;
    expect(crlf.start).toBeLessThanOrEqual(1);
    for (const [before, after] of [
      ['a\r\nb', 'a\nb'],
      ['x\r\ny', 'x\r\n\r\ny'],
      ['😀😀', '😀😃'],
      ['', 'new'],
      ['old', ''],
    ])
      expect(apply(before, after)).toBe(after);
  });
});

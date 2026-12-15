import { describe, expect, it } from 'vitest';
import {
  clipboardSide,
  clipboardText,
  comparePath,
  comparesDocument,
  isClipboardSide,
  isCompare,
  outsideFile,
  parseCompare,
  sideNames,
  swappedCompare,
} from './documents';

describe('comparison documents', () => {
  it('round-trips the sides, special characters included', () => {
    const path = comparePath('src/a|b.cs', 'C:\\Users\\me\\x y%.json');
    expect(isCompare(path)).toBe(true);
    expect(parseCompare(path)).toEqual({ left: 'src/a|b.cs', right: 'C:\\Users\\me\\x y%.json' });
    expect(parseCompare('compare:a')).toBeNull();
    expect(parseCompare('compare:|b')).toBeNull();
    expect(parseCompare('compare:%E0|b')).toBeNull();
    expect(parseCompare('src/a.cs')).toBeNull();
  });

  it('swaps the sides and finds a document in them', () => {
    const path = comparePath('a.cs', 'note:n-1');
    expect(parseCompare(swappedCompare(path)!)).toEqual({ left: 'note:n-1', right: 'a.cs' });
    expect(comparesDocument(path, 'note:n-1')).toBe(true);
    expect(comparesDocument(path, 'b.cs')).toBe(false);
  });

  it('keeps clipboard texts in memory', () => {
    const side = clipboardSide('{"a":1}');
    expect(isClipboardSide(side)).toBe(true);
    expect(clipboardText(side)).toBe('{"a":1}');
    expect(clipboardSide('x')).not.toBe(side);
    expect(clipboardText('clipboard:unknown')).toBeUndefined();
  });

  it('names the sides, with folders only to tell them apart', () => {
    const none = () => null;
    expect(sideNames({ left: 'src/A.cs', right: 'src/B.cs' }, none)).toEqual(['A.cs', 'B.cs']);
    expect(
      sideNames({ left: 'old/conf/appsettings.json', right: 'new/conf/appsettings.json' }, none),
    ).toEqual(['old/conf/appsettings.json', 'new/conf/appsettings.json']);
    expect(sideNames({ left: 'a/x.ts', right: 'C:\\b\\x.ts' }, none)).toEqual(['a/x.ts', 'b/x.ts']);
    expect(
      sideNames({ left: 'src/A.cs', right: 'clipboard:1' }, (s) =>
        s.startsWith('clipboard:') ? 'Clipboard' : null,
      ),
    ).toEqual(['A.cs', 'Clipboard']);
  });

  it('reads a side outside the workspace against its folder', () => {
    expect(outsideFile('src/a.cs')).toBeNull();
    expect(outsideFile('/home/me/a.json')).toEqual(['/home/me', 'a.json']);
    expect(outsideFile('/a.json')).toEqual(['/', 'a.json']);
    expect(outsideFile('C:\\a.json')).toEqual(['C:\\', 'a.json']);
    expect(outsideFile('C:/x/y.cs')).toEqual(['C:/x', 'y.cs']);
  });
});

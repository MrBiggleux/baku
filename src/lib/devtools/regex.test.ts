import { describe, expect, it } from 'vitest';
import { captureNames, csharpRegex, dotnetDifferences, dotnetReplacement, runRegex } from './regex';

describe('regex tester', () => {
  it('lists matches, groups and replacements', () => {
    const run = runRegex('(?<key>\\w+)=(\\d+)?', '', 'a=1 b= c=3', '${key}:$2');
    expect(run.matches.map((m) => [m.index, m.value])).toEqual([
      [0, 'a=1'],
      [4, 'b='],
      [7, 'c=3'],
    ]);
    expect(run.matches[1].groups).toEqual([
      { name: 'key', value: 'b', index: 4 },
      { name: '2', value: null, index: null },
    ]);
    expect(captureNames('(a)(?:b)(?<x>c)[(](?<=d)(?<y>e)\\(')).toEqual([undefined, 'x', 'y']);
    expect(run.replaced).toBe('a:1 b: c:3');
    expect(runRegex('x*', '', 'ab').matches).toHaveLength(3);
    expect(() => runRegex('(', '', '')).toThrow();
    expect(dotnetReplacement('$0-${name}')).toBe('$&-$<name>');
  });

  it('warns about .NET constructs and writes the C# code', () => {
    expect(dotnetDifferences('(?i)\\Aab(?>c)d++(?#note)')).toEqual([
      'inline-options',
      'atomic-group',
      'possessive',
      'anchors',
      'comment',
    ]);
    expect(dotnetDifferences('\\\\A(?<x>a)')).toEqual([]);
    expect(csharpRegex('"(\\w+)"', 'im')).toBe(
      'var regex = new Regex(@"""(\\w+)""", RegexOptions.IgnoreCase | RegexOptions.Multiline);',
    );
  });
});

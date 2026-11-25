import { describe, expect, it } from 'vitest';
import { explainRegex } from './explain';
import { dotnetOptions, jsOptions, parseRegex } from './parse';

const errors = (pattern: string, flavour: 'dotnet' | 'js' = 'dotnet', flags = '') =>
  parseRegex(pattern, flavour, flavour === 'js' ? jsOptions(flags) : {}).errors.map((e) => [
    e.code,
    e.start,
    e.severity,
  ]);

describe('regex parser', () => {
  it('reads a .NET pattern into a tree, groups numbered as .NET does', () => {
    const parsed = parseRegex('^(?<year>\\d{4})-(\\d{2})(?:-(?<day>\\d{2}))?$', 'dotnet');
    expect(parsed.errors).toEqual([]);
    // .NET: unnamed groups first (1), then the named ones (2, 3).
    expect(parsed.groups).toEqual([
      { index: 1, start: 16 },
      { index: 2, name: 'year', start: 1 },
      { index: 3, name: 'day', start: 27 },
    ]);
    // JavaScript: in order.
    expect(parseRegex('(?<year>\\d{4})-(\\d{2})', 'js').groups.map((g) => g.index)).toEqual([1, 2]);
    expect(parseRegex('(a)(?<n>b)', 'dotnet', dotnetOptions(['ExplicitCapture'])).groups).toEqual([
      { index: 1, name: 'n', start: 3 },
    ]);
  });

  it('reports faults where they are', () => {
    expect(errors('(abc')).toEqual([['unclosed-group', 0, 'error']]);
    expect(errors('abc)')).toEqual([['unmatched-paren', 3, 'error']]);
    expect(errors('*a')).toEqual([['nothing-to-repeat', 0, 'error']]);
    expect(errors('a{3,1}')).toEqual([['reversed-quantifier', 1, 'error']]);
    expect(errors('a**')).toEqual([['nested-quantifier', 2, 'error']]);
    expect(errors('a*+')).toEqual([['possessive', 1, 'error']]);
    expect(errors('[z-a]')).toEqual([['reversed-range', 1, 'error']]);
    expect(errors('[abc')).toEqual([['unclosed-class', 0, 'error']]);
    expect(errors('\\q')).toEqual([['unknown-escape', 0, 'error']]);
    expect(errors('\\q', 'js')).toEqual([]);
    expect(errors('\\q', 'js', 'u')).toEqual([['unknown-escape', 0, 'error']]);
    expect(errors('(a)\\2')).toEqual([['unknown-group', 3, 'error']]);
    expect(errors('(?<n>a)\\k<m>')).toEqual([['unknown-group', 7, 'error']]);
    expect(errors('(?<1a>x)')).toEqual([['invalid-group-name', 3, 'error']]);
    expect(errors('(?P<a>x)')).toEqual([['invalid-group', 0, 'error']]);
    expect(errors('(?q)')).toEqual([['unknown-option', 2, 'error']]);
    expect(errors('\\')).toEqual([['trailing-backslash', 0, 'error']]);
    // .NET constructs in JavaScript.
    expect(errors('\\Aa(?>b)(?i)c', 'js')).toEqual([
      ['dotnet-only', 0, 'error'],
      ['dotnet-only', 3, 'error'],
      ['dotnet-only', 8, 'error'],
    ]);
    expect(errors('\\p{L}', 'js')).toEqual([['needs-unicode-flag', 0, 'warning']]);
    expect(errors('\\p{L}', 'js', 'u')).toEqual([]);
    expect(errors('(?<a>x)(?<a>y)', 'js')).toEqual([['duplicate-group-name', 7, 'error']]);
    expect(errors('(?<a>x)(?<a>y)')).toEqual([]);
  });

  it('knows each flavour: .NET classes, balancing groups, comments, whitespace option', () => {
    expect(errors('[]a]')).toEqual([]);
    expect(errors('[a-z-[aeiou]]')).toEqual([]);
    expect(errors('(?<open>\\()[^()]*(?<close-open>\\))')).toEqual([]);
    expect(errors('a(?#comment)b')).toEqual([]);
    const x = parseRegex(
      '\\d+ # digits\n  -  \\d+',
      'dotnet',
      dotnetOptions(['IgnorePatternWhitespace']),
    );
    expect(x.errors).toEqual([]);
    expect(explainRegex(x).map((l) => l.phrase.key)).toEqual(['digit', 'literalChar', 'digit']);
  });

  it('explains a pattern element by element', () => {
    const lines = explainRegex(
      parseRegex('^(?<year>\\d{4})-[A-Z_]+?|o.*$', 'dotnet'),
      dotnetOptions(['Multiline']),
    );
    expect(
      lines.map((l) => [
        l.depth,
        l.source,
        l.phrase.key,
        l.quantifier?.key ?? null,
        l.items?.map((i) => i.key) ?? null,
      ]),
    ).toEqual([
      [0, '|', 'alternation', null, null],
      [1, '^(?<year>\\d{4})-[A-Z_]+?', 'branch', null, null],
      [2, '^', 'lineStart', null, null],
      [2, '(?<year>…)', 'named', null, null],
      [3, '\\d{4}', 'digit', 'exactly', null],
      [2, '-', 'literalChar', null, null],
      [2, '[A-Z_]+?', 'class', 'oneOrMore', ['itemRange', 'char']],
      [1, 'o.*$', 'branch', null, null],
      [2, 'o', 'literalChar', null, null],
      [2, '.*', 'any', 'zeroOrMore', null],
      [2, '$', 'lineEnd', null, null],
    ]);
    expect(lines[6].quantifier?.lazy).toBe(true);
    expect(lines[3].phrase.params).toEqual({ index: 1, name: 'year' });
    // Without Multiline, ^ is the start of the text; JavaScript's \d is ASCII.
    expect(explainRegex(parseRegex('^\\d', 'js')).map((l) => l.phrase.key)).toEqual([
      'textStartCaret',
      'digitAscii',
    ]);
    expect(explainRegex(parseRegex('Order', 'dotnet'), { ignoreCase: true })[0].phrase).toEqual({
      key: 'literalIgnoreCase',
      params: { text: 'Order' },
    });
    expect(explainRegex(parseRegex('', 'dotnet'))[0].phrase.key).toBe('empty');
  });
});

import { describe, expect, it } from 'vitest';
import { regexCompletions, replacementCompletions } from './complete';
import { parseRegex } from './parse';

const at = (pattern: string, flavour: 'dotnet' | 'js' = 'dotnet') =>
  regexCompletions(pattern, pattern.length, flavour, {}, parseRegex(pattern, flavour).groups);

describe('regex completion', () => {
  it('suggests escapes, groups, names and categories', () => {
    const escapes = at('(?<year>\\d{4})\\');
    expect(escapes.map((c) => c.label)).toContain('\\d');
    expect(escapes.map((c) => c.label)).toContain('\\A');
    expect(escapes.map((c) => c.label)).toContain('\\k<year>');
    expect(escapes[0].from).toBe(14);
    expect(at('a\\', 'js').map((c) => c.label)).not.toContain('\\A');
    // An escaped backslash does not start an escape.
    expect(at('a\\\\')).toEqual([]);
    const groups = at('a(?');
    expect(groups.map((c) => c.label)).toEqual([
      '(?<name>…)',
      '(?:…)',
      '(?=…)',
      '(?!…)',
      '(?<=…)',
      '(?<!…)',
      '(?>…)',
      '(?i:…)',
      '(?i)',
      '(?#…)',
    ]);
    expect(groups[0]).toMatchObject({
      insert: '(?<name>)',
      placeholder: { start: 3, end: 7 },
      caret: 8,
      from: 1,
    });
    expect(at('(?<y>a)\\k<').map((c) => c.label)).toEqual(['\\k<y>']);
    expect(at('\\p{').map((c) => c.label)).toContain('\\p{Lu}');
    expect(at('\\p{', 'js')[0].needsUnicode).toBe(true);
  });

  it('offers the library in an empty pattern and groups in a replacement', () => {
    expect(at('').map((c) => c.label)).toContain('email');
    expect(at('ema').every((c) => c.kind === 'library' && c.from === 0)).toBe(true);
    expect(at('^a')).toEqual([]);
    const groups = parseRegex('(?<user>\\w+)@(\\w+)', 'dotnet').groups;
    expect(replacementCompletions('to $', 4, 'dotnet', groups).map((c) => c.label)).toEqual([
      '$1',
      '${user}',
      '$0',
      '$`',
      "$'",
      '$$',
    ]);
    expect(replacementCompletions('x', 1, 'dotnet', groups)).toEqual([]);
  });
});

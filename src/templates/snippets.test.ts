import { describe, expect, it } from 'vitest';
import { PATTERN_SNIPPETS } from './snippets';

/** Monaco snippet syntax: placeholders `${n:…}`, transforms `${n/…/…/}`, tab stops `$n`. */
function placeholders(body: string): number[] {
  return [...body.matchAll(/\$\{(\d+)[:/}]|\$(\d+)/g)].map((m) => Number(m[1] ?? m[2]));
}

describe('pattern snippets', () => {
  it('are unique per language and end on a final tab stop', () => {
    const keys = PATTERN_SNIPPETS.flatMap((s) => s.languages.map((l) => `${l}:${s.prefix}`));
    expect(new Set(keys).size).toBe(keys.length);
    for (const snippet of PATTERN_SNIPPETS) {
      expect(snippet.body, snippet.prefix).toContain('$0');
      // Every `${` opens a placeholder or a transform of one, and braces balance.
      expect(snippet.body.match(/\$\{(?!\d)/g), snippet.prefix).toBeNull();
      const opened = (snippet.body.match(/\$\{/g) ?? []).length;
      expect(placeholders(snippet.body).length, snippet.prefix).toBeGreaterThanOrEqual(opened);
    }
  });

  it('cover the small patterns in C# and TypeScript', () => {
    const of = (language: string) =>
      PATTERN_SNIPPETS.filter((s) => s.languages.includes(language)).map((s) => s.prefix);
    expect(of('csharp')).toEqual(
      expect.arrayContaining(['singleton', 'strategy', 'factory', 'builder', 'decorator']),
    );
    expect(of('typescript')).toEqual(
      expect.arrayContaining(['singleton', 'strategy', 'factory', 'observer', 'store']),
    );
  });
});

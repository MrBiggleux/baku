import { describe, expect, it } from 'vitest';
import type { FileMatches, SearchOptions, SearchStats, SearchUpdate } from '../types';
import { demoSearch } from './demoSearch';

const ROOT = '/demo/contoso-shop';

const options = (query: string, patch: Partial<SearchOptions> = {}): SearchOptions => ({
  query,
  regex: false,
  caseSensitive: false,
  wholeWord: false,
  include: [],
  exclude: [],
  includeIgnored: false,
  ...patch,
});

/** Runs a demo search to its end. */
function run(o: SearchOptions) {
  return new Promise<{ files: FileMatches[]; stats?: SearchStats; error?: unknown }>((resolve) => {
    const files: FileMatches[] = [];
    demoSearch(ROOT, o, (u: SearchUpdate) => {
      if ('files' in u) files.push(...u.files);
      else resolve({ files, stats: u.stats, error: u.error });
    });
  });
}

describe('demo search', () => {
  it('finds text in the sample contents with engine-like positions', async () => {
    const { files, stats } = await run(options('order'));
    const order = files.find((f) => f.path === 'src/Contoso.Shop.Domain/Orders/Order.cs')!;
    const line = order.matches.find((m) => m.text === 'public sealed class Order')!;
    expect(line).toMatchObject({ line: 4, column: 21, length: 5, start: 20 });
    expect(stats?.matches).toBeGreaterThan(20);
    expect(stats?.files).toBe(files.length);
  });

  it('honours case, whole word, regex, globs and ignored files', async () => {
    const count = async (o: SearchOptions) => (await run(o)).stats?.matches ?? 0;
    const all = await count(options('order'));
    expect(await count(options('order', { caseSensitive: true }))).toBeLessThan(all);
    expect(await count(options('Order', { wholeWord: true }))).toBeLessThan(all);
    const cs = await run(options('Order', { include: ['*.cs'] }));
    expect(cs.files.every((f) => f.path.endsWith('.cs'))).toBe(true);
    const noTests = await run(options('Order', { exclude: ['tests/'] }));
    expect(noTests.files.some((f) => f.path.startsWith('tests/'))).toBe(false);
    expect((await run(options('Contoso.Shop.Api', { include: ['obj/'] }))).files).toEqual([]);
    const ignored = await run(options('projectName', { include: ['obj/'], includeIgnored: true }));
    expect(ignored.files.map((f) => f.path)).toEqual([
      'src/Contoso.Shop.Api/obj/project.assets.json',
    ]);
    expect(await count(options('Get\\w*Async', { regex: true }))).toBe(0);
    expect(await count(options('Find\\w*Async', { regex: true }))).toBeGreaterThan(0);
    const invalid = await run(options('(', { regex: true }));
    expect(invalid.error).toMatchObject({ code: 'invalid-pattern' });
  });

  it('stops at the limit and reports a cancellation', async () => {
    const limited = await run(options('o', { maxResults: 3 }));
    expect(limited.stats).toMatchObject({ matches: 3, limitHit: true });
    const stats = await new Promise<SearchStats | undefined>((resolve) => {
      const cancel = demoSearch(ROOT, options('order'), (u) => {
        if (!('files' in u)) resolve(u.stats);
      });
      cancel();
    });
    expect(stats).toMatchObject({ cancelled: true });
  });
});

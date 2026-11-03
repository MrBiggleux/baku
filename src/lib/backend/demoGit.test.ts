import { describe, expect, it } from 'vitest';
import { demoContent } from './demoFs';
import { demoGit, diffLines } from './demoGit';

const SHOP = '/demo/contoso-shop';
const ORDERS = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';

describe('simulated repository of the demo', () => {
  it('diffs lines as the engine reports them', () => {
    expect(diffLines('a\nb\nc\n', 'a\nb\nc\n')).toEqual([]);
    expect(diffLines('a\nb\nc\n', 'a\nB\nc\n')).toEqual([
      { kind: 'modified', start: 2, count: 1, oldLines: ['b'] },
    ]);
    expect(diffLines('a\nc\n', 'a\nb\nc\n')).toEqual([
      { kind: 'added', start: 2, count: 1, oldLines: [] },
    ]);
    expect(diffLines('a\nb\nc\n', 'a\nc\n')).toEqual([
      { kind: 'deleted', start: 2, count: 0, oldLines: ['b'] },
    ]);
  });

  it('is a repository on a feature branch, with changes in the gutter and the explorer', async () => {
    expect(await demoGit.info('/demo/fabrikam-logging')).toBeNull();
    const info = await demoGit.info(SHOP);
    expect(info).toMatchObject({ branch: 'feature/SHOP-142-order-paging', ahead: 2, behind: 1 });

    const status = await demoGit.status(SHOP, null);
    const states = Object.fromEntries(status.entries.map((e) => [e.path, e.state]));
    expect(states[ORDERS]).toBe('modified');
    expect(states['docs/adr/0001-modular-monolith.md']).toBe('untracked');
    expect(Object.values(states)).toContain('conflicted');

    const text = (await demoContent(SHOP, ORDERS))!;
    const changes = await demoGit.lineChanges(SHOP, ORDERS, text);
    expect(changes.map((c) => c.kind).sort()).toEqual(['added', 'deleted', 'modified']);
    const blame = await demoGit.blame(SHOP, ORDERS, text);
    expect(blame.unavailable).toBe(false);
    expect(blame.hunks.some((h) => h.commit === null)).toBe(true);
    expect(blame.hunks.reduce((n, h) => n + h.lines, 0)).toBe(text.split('\n').length - 1);
  });
});

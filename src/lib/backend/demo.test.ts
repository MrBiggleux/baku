import { describe, expect, it } from 'vitest';
import { demoBackend } from './demo';

describe('demo backend', () => {
  it('returns copies, never its internal state', async () => {
    const a = await demoBackend.appInfo();
    a.version = 'changed';
    expect((await demoBackend.appInfo()).version).not.toBe('changed');
  });
});

describe('demo workspaces', () => {
  it('opens a simulated solution and rejects unknown paths with an engine error', async () => {
    const shop = await demoBackend.openWorkspace('/demo/contoso-shop/Contoso.Shop.sln');
    expect(shop.kind).toBe('sln');
    expect(shop.solution.nodes.length).toBeGreaterThan(0);
    await expect(demoBackend.openWorkspace('/nowhere')).rejects.toMatchObject({
      code: 'not-found',
    });
  });
});

describe('demo files', () => {
  it('lists one level, folders first, hiding ignored entries unless asked', async () => {
    const root = '/demo/contoso-shop';
    const top = await demoBackend.listFiles(root, '', [], false);
    expect(top.slice(0, 4).map((e) => e.name)).toEqual(['.github', 'docs', 'src', 'tests']);
    const api = await demoBackend.listFiles(root, 'src/Contoso.Shop.Api', [], false);
    expect(api.some((e) => e.name === 'bin')).toBe(false);
    const all = await demoBackend.listFiles(root, 'src/Contoso.Shop.Api', [], true);
    expect(all.find((e) => e.name === 'bin')).toMatchObject({ isDir: true, ignored: true });
  });
});

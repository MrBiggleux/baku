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

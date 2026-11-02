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

describe('demo terminal', () => {
  it('runs a fake shell: prompt, echo, commands, exit', async () => {
    const shells = await demoBackend.listShells();
    expect(shells.filter((s) => s.isDefault)).toHaveLength(1);
    let output = '';
    let exit: number | null | undefined;
    const stop = demoBackend.onTerminalEvent((e) => {
      if (e.kind === 'data') output += e.data;
      else exit = e.code;
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
    const id = await demoBackend.spawnTerminal('tab-a', '', '/demo/contoso-shop', 80, 24);
    await settle();
    expect(output).toContain('/demo/contoso-shop>');
    await demoBackend.writeTerminal(id, 'dotnet --version\r');
    await demoBackend.writeTerminal(id, 'ls\r');
    await settle();
    expect(output).toContain('9.0.306');
    expect(output).toContain('Contoso.Shop.sln');
    expect(output).not.toContain('node_modules');
    await demoBackend.writeTerminal(id, 'exit\r');
    await settle();
    expect(exit).toBe(0);
    // The terminals of a closed tab end.
    await demoBackend.spawnTerminal('tab-b', 'bash', '/demo/team-notes', 80, 24);
    exit = undefined;
    await demoBackend.killTabTerminals('tab-b');
    await settle();
    expect(exit).toBeNull();
    stop();
  });
});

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

describe('demo file contents', () => {
  const root = '/demo/contoso-shop';

  it('has a content for every listed file of every workspace', async () => {
    const { DEMO_FILES } = await import('./demoData');
    for (const [workspace, files] of Object.entries(DEMO_FILES))
      for (const file of files) {
        if (file.path.endsWith('.dll')) continue;
        const read = await demoBackend.readFile(workspace, file.path);
        expect(read.text.length, `${workspace}/${file.path}`).toBeGreaterThan(0);
      }
  });

  it('keeps saved files in memory and refuses paths outside the workspace', async () => {
    await demoBackend.writeFile(root, 'README.md', '# Changed\n');
    expect((await demoBackend.readFile(root, 'README.md')).text).toBe('# Changed\n');
    for (const path of ['../secret.txt', '/etc/passwd', 'src/../../x'])
      await expect(demoBackend.readFile(root, path)).rejects.toMatchObject({
        code: 'outside-workspace',
      });
    await expect(demoBackend.readFile(root, 'nope.cs')).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('generates the 50 000-line file of the editor benchmark', async () => {
    const { text } = await demoBackend.readFile(root, 'src/Generated/Huge.cs');
    expect(text.split('\n').length - 1).toBe(50_000);
    expect(text.length).toBeLessThan(5 * 1024 * 1024);
  });
});

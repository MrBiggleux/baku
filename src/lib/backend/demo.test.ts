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
    expect(top.slice(0, 8).map((e) => e.name)).toEqual([
      '.baku',
      '.github',
      '.vscode',
      'docs',
      'lib',
      'logs',
      'src',
      'tests',
    ]);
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

describe('demo file contents', () => {
  const root = '/demo/contoso-shop';

  it('has a content for every listed file of every workspace', async () => {
    const { DEMO_FILES } = await import('./demoData');
    for (const [workspace, files] of Object.entries(DEMO_FILES))
      for (const file of files) {
        if (/\.(dll|png)$/.test(file.path)) continue;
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

describe('demo file operations', () => {
  const root = '/demo/team-notes';
  const names = async (dir: string) =>
    (await demoBackend.listFiles(root, dir, [], false)).map((e) => e.name);

  it('creates, renames, copies, moves and deletes in memory', async () => {
    await demoBackend.createFolder(root, 'drafts');
    expect(await names('')).toContain('drafts');
    await expect(demoBackend.createFolder(root, 'drafts')).rejects.toMatchObject({
      code: 'already-exists',
    });
    await demoBackend.createFile(root, 'drafts/idea.md', '# Idea\n');
    expect(await names('drafts')).toEqual(['idea.md']);
    await expect(demoBackend.createFile(root, 'drafts/a:b.md', '')).rejects.toMatchObject({
      code: 'invalid-name',
    });

    await demoBackend.renameFile(root, 'drafts/idea.md', 'drafts/Plan.md');
    expect((await demoBackend.readFile(root, 'drafts/Plan.md')).text).toBe('# Idea\n');
    await expect(demoBackend.readFile(root, 'drafts/idea.md')).rejects.toMatchObject({
      code: 'not-found',
    });

    expect(await demoBackend.transferFiles(root, ['drafts/Plan.md'], 'drafts', true)).toEqual([
      'drafts/Plan (2).md',
    ]);
    expect(await demoBackend.transferFiles(root, ['drafts'], 'meetings', false)).toEqual([
      'meetings/drafts',
    ]);
    expect(await names('meetings/drafts')).toEqual(['Plan (2).md', 'Plan.md']);
    await expect(
      demoBackend.transferFiles(root, ['meetings'], 'meetings/drafts', false),
    ).rejects.toMatchObject({ code: 'into-itself' });

    await demoBackend.trashFiles(root, ['meetings/drafts']);
    expect(await names('meetings')).toEqual(['2026-10-28.md']);
    await expect(demoBackend.trashFiles(root, ['../x'])).rejects.toMatchObject({
      code: 'outside-workspace',
    });
  });
});

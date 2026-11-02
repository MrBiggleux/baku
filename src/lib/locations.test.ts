import { afterEach, describe, expect, it } from 'vitest';
import {
  attachedFolderOf,
  displayPath,
  inAttached,
  markedId,
  newAttachedId,
  onDisk,
  onDiskAll,
  relativePath,
  relocate,
  resolveLocation,
  sameRoot,
  searchRoots,
  setKnownFolders,
  workspaceRoots,
} from './locations';
import type { AttachedFolder } from './types';

const UI: AttachedFolder = { id: 'ui', name: 'Front', path: '/work/shop-ui' };
const DOCS: AttachedFolder = { id: 'd-2', name: 'docs', path: 'C:\\work\\docs' };
const workspace = { root: '/work/shop', attached: [UI, DOCS] };

describe('locations of attached folders', () => {
  afterEach(() => setKnownFolders([]));

  it('writes and reads the `@<id>/` prefix', () => {
    expect(inAttached('ui', 'src/app.ts')).toBe('@ui/src/app.ts');
    expect(inAttached('ui', '')).toBe('@ui');
    expect(markedId('@ui/src/app.ts')).toBe('ui');
    expect(markedId('@ui')).toBe('ui');
    expect(markedId('src/@ui/a.ts')).toBeNull();
    expect(markedId('@bad id/a.ts')).toBeNull();
  });

  it('resolves only the known folders, the rest stays in the main root', () => {
    expect(resolveLocation('/work/shop', [UI], '@ui/src/app.ts')).toEqual({
      root: '/work/shop-ui',
      path: 'src/app.ts',
      folder: UI,
    });
    expect(resolveLocation('/work/shop', [UI], '@ui').path).toBe('');
    // A real `@types` folder of the workspace is not an attached folder.
    expect(resolveLocation('/work/shop', [UI], '@types/node/index.d.ts')).toEqual({
      root: '/work/shop',
      path: '@types/node/index.d.ts',
      folder: null,
    });
  });

  it('translates locations for the engine with the known folders', () => {
    expect(onDisk('/work/shop', '@ui/src/app.ts')).toEqual(['/work/shop', '@ui/src/app.ts']);
    setKnownFolders([UI, DOCS]);
    expect(attachedFolderOf('@ui/a')).toEqual(UI);
    expect(onDisk('/work/shop', '@ui/src/app.ts')).toEqual(['/work/shop-ui', 'src/app.ts']);
    expect(onDisk('/work/shop', 'src/Api/Program.cs')).toEqual([
      '/work/shop',
      'src/Api/Program.cs',
    ]);
    expect(onDiskAll('/work/shop', ['@ui', '@ui/a.ts', '@ui/b/c.ts'])).toEqual([
      '/work/shop-ui',
      ['', 'a.ts', 'b/c.ts'],
    ]);
    // A move between two roots is refused.
    expect(() => onDiskAll('/work/shop', ['src', '@ui/a.ts'])).toThrow();
    expect(sameRoot('@ui/a', '@ui')).toBe(true);
    expect(sameRoot('@ui/a', 'src')).toBe(false);
    expect(relocate('@ui/src', 'src/app')).toBe('@ui/src/app');
    expect(relocate('src', 'src/app')).toBe('src/app');
  });

  it('shows the label of the folder and copies paths relative to it', () => {
    setKnownFolders([UI]);
    expect(displayPath('@ui/src/app.ts')).toBe('Front/src/app.ts');
    expect(displayPath('@ui')).toBe('Front');
    expect(displayPath('src/a.cs')).toBe('src/a.cs');
    expect(relativePath('@ui/src/app.ts')).toBe('src/app.ts');
    expect(relativePath('src/a.cs')).toBe('src/a.cs');
  });

  it('lists the roots of a workspace, main first', () => {
    expect(workspaceRoots(workspace)).toEqual([
      { id: null, root: '/work/shop', prefix: '' },
      { id: 'ui', root: '/work/shop-ui', prefix: '@ui/' },
      { id: 'd-2', root: 'C:\\work\\docs', prefix: '@d-2/' },
    ]);
    const ids = new Set(Array.from({ length: 50 }, () => newAttachedId([UI])));
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]{6}$/);
  });

  it('splits the globs of a search between the roots', () => {
    const all = searchRoots(workspace, [], ['bin/**']);
    expect(all.map((r) => [r.root, r.include, r.exclude])).toEqual([
      ['/work/shop', [], ['bin/**']],
      ['/work/shop-ui', [], ['bin/**']],
      ['C:\\work\\docs', [], ['bin/**']],
    ]);
    // "Find in folder" on an attached folder: that folder only.
    const folder = searchRoots(workspace, ['@ui/src/**'], ['@ui/dist/**', '*.min.js']);
    expect(folder).toEqual([
      {
        id: 'ui',
        root: '/work/shop-ui',
        prefix: '@ui/',
        include: ['src/**'],
        exclude: ['dist/**', '*.min.js'],
      },
    ]);
    expect(searchRoots(workspace, ['@ui/**'], [])[0].include).toEqual(['**']);
    // A glob for every root, and one for a folder.
    const mixed = searchRoots(workspace, ['*.ts', '@d-2/guides/**'], []);
    expect(mixed.map((r) => r.include)).toEqual([['*.ts'], ['*.ts'], ['*.ts', 'guides/**']]);
  });
});

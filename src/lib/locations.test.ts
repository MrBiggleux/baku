import { afterEach, describe, expect, it } from 'vitest';
import {
  attachedFolderOf,
  displayPath,
  folderServerKey,
  fromServerKeyPath,
  fromServerPath,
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
  serverLanguage,
  serverPath,
  setKnownFolders,
  sketchOfServerKey,
  sketchServerKey,
  workspaceRoots,
} from './locations';
import type { AttachedFolder } from './types';

const UI: AttachedFolder = { id: 'ui', name: 'Front', path: '/work/shop-ui' };
const DOCS: AttachedFolder = { id: 'd-2', name: 'docs', path: 'C:\\work\\docs' };
const workspace = { root: '/work/shop', attached: [UI, DOCS] };

describe('locations of attached folders', () => {
  afterEach(() => setKnownFolders([]));

  it('gives language servers absolute paths for attached folders, and maps them back', () => {
    setKnownFolders([UI, DOCS]);
    expect(serverPath('src/App.cs')).toBe('src/App.cs');
    expect(serverPath('@ui/src/Api.cs')).toBe('/work/shop-ui/src/Api.cs');
    expect(serverPath('@d-2/a.cs')).toBe('C:\\work\\docs/a.cs');
    expect(fromServerPath('src/App.cs')).toBe('src/App.cs');
    expect(fromServerPath('/work/shop-ui/src/Api.cs')).toBe('@ui/src/Api.cs');
    // The engine writes `/` separators and an upper-case drive letter.
    expect(fromServerPath('C:/work/docs/a.cs')).toBe('@d-2/a.cs');
    expect(fromServerPath('c:\\work\\docs\\b\\c.cs')).toBe('@d-2/b/c.cs');
    // Outside every root, or a sibling with the same prefix: unchanged.
    expect(fromServerPath('/usr/lib/dotnet/x.cs')).toBe('/usr/lib/dotnet/x.cs');
    expect(fromServerPath('/work/shop-ui2/a.cs')).toBe('/work/shop-ui2/a.cs');
  });

  it('maps the paths of a server rooted in an attached folder (TypeScript)', () => {
    setKnownFolders([UI, DOCS]);
    const key = folderServerKey('typescript', 'ui');
    expect(key).toBe('typescript@ui');
    expect(serverLanguage(key)).toBe('typescript');
    expect(serverLanguage('csharp')).toBe('csharp');
    // Relative: the folder's own paths.
    expect(fromServerKeyPath(key, 'src/app/app.ts')).toBe('@ui/src/app/app.ts');
    // Absolute: in another attached folder, or outside every root.
    expect(fromServerKeyPath(key, 'C:/work/docs/a.ts')).toBe('@d-2/a.ts');
    expect(fromServerKeyPath(key, '/opt/lib.d.ts')).toBe('/opt/lib.d.ts');
    // The server of the main root: unchanged as before.
    expect(fromServerKeyPath('typescript', 'src/a.ts')).toBe('src/a.ts');
    expect(fromServerKeyPath('typescript', '/work/shop-ui/a.ts')).toBe('@ui/a.ts');
  });

  it('maps the paths of the server of an Arduino sketch to its folder', () => {
    setKnownFolders([UI, DOCS]);
    expect(sketchServerKey('Blink')).toBe('arduino@Blink');
    expect(sketchServerKey('')).toBe('arduino@.');
    expect(serverLanguage(sketchServerKey('@ui/Blink'))).toBe('arduino');
    expect(sketchOfServerKey('arduino@.')).toBe('');
    expect(sketchOfServerKey('typescript@ui')).toBeNull();
    expect(fromServerKeyPath('arduino@Blink', 'src/a.h')).toBe('Blink/src/a.h');
    expect(fromServerKeyPath('arduino@.', 'Blink.ino')).toBe('Blink.ino');
    expect(fromServerKeyPath('arduino@@ui/Blink', 'Blink.ino')).toBe('@ui/Blink/Blink.ino');
    // The core's headers: absolute, outside every root.
    expect(fromServerKeyPath('arduino@Blink', '/a15/cores/arduino/Arduino.h')).toBe(
      '/a15/cores/arduino/Arduino.h',
    );
  });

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

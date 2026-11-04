import { describe, expect, it } from 'vitest';
import { FILE_ICON_DEFAULTS } from './fileIconMap.generated';
import { fileIconName, fileIconUrl } from './fileIcons';

// Icons present in public/file-icons (paths relative to this file).
const ICONS = new Set(Object.keys(import.meta.glob('../../public/file-icons/*.svg')));

describe('file icons', () => {
  it('picks icons by file name, extension and folder name', () => {
    expect(fileIconName('Program.cs', false)).toBe('csharp');
    expect(fileIconName('Shop.Api.csproj', false)).toBe('project-csharp');
    expect(fileIconName('Shop.Web.esproj', false)).toBe('project-generic');
    expect(fileIconName('Shop.sln', false)).toBe('visualstudio');
    expect(fileIconName('package.json', false)).toBe('nodejs');
    expect(fileIconName('orders.component.ts', false)).toBe('typescript');
    expect(fileIconName('Index.cshtml', false)).toBe('razor');
    expect(fileIconName('notes.unknown', false)).toBe(FILE_ICON_DEFAULTS.file);
    expect(fileIconName('src', true)).toBe('folder-src');
    expect(fileIconName('src', true, true)).toBe('folder-src-open');
    expect(fileIconName('Controllers', true)).toBe('folder-controller');
    expect(fileIconName('random', true)).toBe(FILE_ICON_DEFAULTS.folder);
  });

  it('every mapped icon exists in public/file-icons', () => {
    for (const name of ['a.cs', 'a.ts', 'README.md', 'src', 'node_modules', 'a.sln']) {
      for (const dir of [false, true]) {
        const url = fileIconUrl(fileIconName(name, dir), false);
        expect(ICONS.has(`../../public${url}`), url).toBe(true);
      }
    }
  });
});

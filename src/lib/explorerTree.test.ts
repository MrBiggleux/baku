import { describe, expect, it } from 'vitest';
import { DEMO_WORKSPACES } from './backend/demoData';
import { explorerRows, neededDirs, type DirListings } from './explorerTree';

const shop = DEMO_WORKSPACES[0];
const labels = (rows: { label: string; depth: number }[]) =>
  rows.map((r) => `${'  '.repeat(r.depth)}${r.label}`);

describe('explorer tree', () => {
  it('shows the solution collapsed, then its folders, projects and project files', () => {
    expect(labels(explorerRows(shop, 'solution', {}, new Set()))).toEqual(['Contoso.Shop']);
    const expanded = new Set([
      'sln:',
      'sf:/src',
      'p:src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
    ]);
    const dirs: DirListings = {
      'src/Contoso.Shop.Domain': [
        { name: 'Orders', path: 'src/Contoso.Shop.Domain/Orders', isDir: true, ignored: false },
        {
          name: 'Contoso.Shop.Domain.csproj',
          path: 'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
          isDir: false,
          ignored: false,
        },
      ],
    };
    const rows = explorerRows(shop, 'solution', dirs, expanded);
    expect(labels(rows)).toEqual([
      'Contoso.Shop',
      '  Solution Items',
      '  src',
      '    Contoso.Shop.Api',
      '    Contoso.Shop.Domain',
      '      Orders',
      '    Contoso.Shop.Infrastructure',
      '    shop-web',
      '  tests',
    ]);
    expect(neededDirs(rows, 'solution', false)).toEqual(['src/Contoso.Shop.Domain']);
  });

  it('shows a loading row while a directory is listed, and the Files view from the root', () => {
    const rows = explorerRows(shop, 'files', { '': 'loading' }, new Set());
    expect(rows.map((r) => r.kind)).toEqual(['loading']);
    expect(neededDirs(rows, 'files', false)).toEqual(['']);
  });
});

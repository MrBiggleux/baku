import { describe, expect, it } from 'vitest';
import { DEMO_WORKSPACES } from './backend/demoData';
import {
  baseName,
  sortSolutionNodes,
  explorerRows,
  joinPath,
  neededDirs,
  type DependencyInfo,
  type DirListings,
} from './explorerTree';
import type { EvaluatedProject, SolutionNode } from './types';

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
      '    Contoso.Shop.AppHost',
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

  it('shows a web site project as its folder', () => {
    const site = 'Services/Orders.Service/';
    const workspace = {
      ...shop,
      solution: {
        ...shop.solution!,
        nodes: [{ type: 'project', name: 'Orders.Service', path: site, kind: 'web-site' }],
      },
    } as typeof shop;
    const dirs: DirListings = {
      'Services/Orders.Service': [
        {
          name: 'Orders.svc',
          path: 'Services/Orders.Service/Orders.svc',
          isDir: false,
          ignored: false,
        },
        {
          name: 'Web.config',
          path: 'Services/Orders.Service/Web.config',
          isDir: false,
          ignored: false,
        },
      ],
    };
    const rows = explorerRows(workspace, 'solution', dirs, new Set(['sln:', `p:${site}`]));
    expect(labels(rows)).toEqual([
      'Contoso.Shop',
      '  Orders.Service',
      '    Orders.svc',
      '    Web.config',
    ]);
    expect(neededDirs(rows, 'solution', false)).toEqual(['Services/Orders.Service']);
  });

  it('resolves relative paths', () => {
    expect(joinPath('src/A', '../B/B.csproj')).toBe('src/B/B.csproj');
    expect(joinPath('tests/T', '../../src/./A/A.csproj')).toBe('src/A/A.csproj');
    expect(joinPath('', 'a/b')).toBe('a/b');
  });
});

describe('dependencies (MSBuild evaluation)', () => {
  const api = 'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj';
  const labels = {
    dependencies: 'Dependencies',
    frameworks: 'Frameworks',
    packages: 'Packages',
    projects: 'Projects',
    assemblies: 'Assemblies',
    unavailable: 'Unavailable',
  };
  const evaluated: EvaluatedProject = {
    path: api,
    targetFrameworks: ['net9.0'],
    packageReferences: [
      { name: 'Serilog', version: '4.3.0', central: true, implicit: false },
      { name: 'dapper', version: '2.1.66', central: false, implicit: false },
      { name: 'NETStandard.Library', version: '2.0.3', central: false, implicit: true },
    ],
    projectReferences: ['../Contoso.Shop.Domain/Contoso.Shop.Domain.csproj'],
    imports: [],
    durationMs: 1,
    cached: false,
  };
  const deps = (projects: Record<string, EvaluatedProject>, pending: 'loading' | 'unavailable') =>
    ({ projects, pending, labels }) satisfies DependencyInfo;
  const tree = (info: DependencyInfo, open: string[]) =>
    explorerRows(shop, 'solution', {}, new Set(['sln:', 'sf:/src', `p:${api}`, ...open]), info);

  it('adds a Dependencies node first under evaluable projects only', () => {
    const rows = tree(deps({}, 'loading'), ['p:src/shop-web/shop-web.esproj']);
    const kinds = rows.map((r) => `${r.kind}:${r.label}`);
    expect(kinds.slice(3, 6)).toEqual([
      'project:Contoso.Shop.Api',
      'dependencies:Dependencies',
      'project:Contoso.Shop.AppHost',
    ]);
    // An Angular project (`.esproj`) has none.
    const web = rows.findIndex((r) => r.label === 'shop-web');
    expect(rows[web + 1]?.kind).not.toBe('dependencies');
    // No evaluation at all (no `deps`): the tree of the fast stage.
    const fast = explorerRows(shop, 'solution', {}, new Set(['sln:', 'sf:/src', `p:${api}`]));
    expect(fast.some((r) => r.kind === 'dependencies')).toBe(false);
  });

  it('shows loading, then unavailable, then the evaluation error', () => {
    const open = [`dp:${api}`];
    const next = (info: DependencyInfo) => {
      const rows = tree(info, open);
      return rows[rows.findIndex((r) => r.kind === 'dependencies') + 1];
    };
    expect(next(deps({}, 'loading')).kind).toBe('loading');
    expect(next(deps({}, 'unavailable'))).toMatchObject({ kind: 'dep-note', label: 'Unavailable' });
    const failed = { ...evaluated, error: 'MSB4025: bad XML' };
    expect(next(deps({ [api]: failed }, 'loading'))).toMatchObject({
      kind: 'dep-note',
      label: 'MSB4025: bad XML',
    });
  });

  it('lists frameworks, packages with versions and referenced projects', () => {
    const info = deps({ [api]: evaluated }, 'loading');
    const collapsed = tree(info, [`dp:${api}`]);
    const project = collapsed.find((r) => r.kind === 'project' && r.path === api);
    // Target framework as a discreet suffix of the project row.
    expect(project?.detail).toBe('net9.0');
    expect(
      collapsed.filter((r) => r.kind === 'dep-group').map((r) => `${r.label} ${r.detail}`),
    ).toEqual(['Frameworks 1', 'Packages 3', 'Projects 1']);

    const rows = tree(info, [
      `dp:${api}`,
      `dg:${api}|frameworks`,
      `dg:${api}|packages`,
      `dg:${api}|projects`,
    ]);
    const start = rows.findIndex((r) => r.kind === 'dependencies');
    expect(
      rows.slice(start, start + 10).map((r) => `${'  '.repeat(r.depth - 2)}${r.label}`),
    ).toEqual([
      '  Dependencies',
      '    Frameworks',
      '      net9.0',
      '    Packages',
      '      dapper',
      '      NETStandard.Library',
      '      Serilog',
      '    Projects',
      '      Contoso.Shop.Domain',
      'Contoso.Shop.AppHost',
    ]);
    const serilog = rows.find((r) => r.label === 'Serilog');
    expect(serilog).toMatchObject({ kind: 'dep-package', detail: '4.3.0' });
    expect(rows.find((r) => r.label === 'NETStandard.Library')?.ignored).toBe(true);
    expect(rows.find((r) => r.kind === 'dep-project')?.path).toBe(
      'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
    );
    // Keys stay unique.
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    // Every row of the node knows its project (what its menu edits).
    expect(rows.slice(start, start + 9).every((r) => r.project === api)).toBe(true);
  });

  it('lists the assembly and COM references (issue #65)', () => {
    const legacy: EvaluatedProject = {
      ...evaluated,
      packageReferences: [],
      projectReferences: [],
      assemblyReferences: [
        { include: 'System', com: false, inProject: true },
        {
          include: 'Vendor.Pricing, Version=2.0.0.0, Culture=neutral',
          hintPath: '../../lib/Vendor.Pricing.dll',
          com: false,
          inProject: true,
        },
        { include: 'Excel', com: true, inProject: false },
      ],
    };
    const rows = tree(deps({ [api]: legacy }, 'loading'), [`dp:${api}`, `dg:${api}|assemblies`]);
    expect(rows.filter((r) => r.kind === 'dep-group').map((r) => r.label)).toEqual([
      'Frameworks',
      'Assemblies',
    ]);
    const assemblies = rows.filter((r) => r.kind === 'dep-assembly');
    expect(assemblies.map((r) => [r.label, r.detail, r.path, r.imported])).toEqual([
      ['Excel', 'COM', undefined, true],
      ['System', undefined, undefined, undefined],
      ['Vendor.Pricing', undefined, 'lib/Vendor.Pricing.dll', undefined],
    ]);
    expect(assemblies[2]).toMatchObject({
      key: `da:${api}|Vendor.Pricing, Version=2.0.0.0, Culture=neutral`,
      include: 'Vendor.Pricing, Version=2.0.0.0, Culture=neutral',
      project: api,
    });
  });
});

describe('solution order', () => {
  it('sorts folders, then projects, then items, by natural name at every level', () => {
    const nodes = [
      { type: 'file' as const, path: 'b.md' },
      {
        type: 'project' as const,
        name: 'Project10',
        path: 'p10/Project10.csproj',
        kind: 'c-sharp' as const,
      },
      { type: 'folder' as const, name: 'tests', children: [] },
      {
        type: 'project' as const,
        name: 'project2',
        path: 'p2/project2.csproj',
        kind: 'c-sharp' as const,
      },
      {
        type: 'folder' as const,
        name: 'Src',
        children: [
          {
            type: 'project' as const,
            name: 'Zeta',
            path: 'z/Zeta.csproj',
            kind: 'c-sharp' as const,
          },
          {
            type: 'project' as const,
            name: 'alpha',
            path: 'a/alpha.csproj',
            kind: 'c-sharp' as const,
          },
        ],
      },
      { type: 'file' as const, path: 'docs/A.md' },
    ];
    const sorted: SolutionNode[] = sortSolutionNodes(nodes);
    const names = (list: SolutionNode[]): string[] =>
      list.map((n) => (n.type === 'file' ? n.path : n.name));
    expect(names(sorted)).toEqual(['Src', 'tests', 'project2', 'Project10', 'docs/A.md', 'b.md']);
    const src = sorted[0];
    expect(
      src.type === 'folder' && src.children.map((c) => (c.type === 'file' ? c.path : c.name)),
    ).toEqual(['alpha', 'Zeta']);
    // Cached: the same array gives the same result; the original is left untouched.
    expect(sortSolutionNodes(nodes)).toBe(sorted);
    expect(names(nodes)[0]).toBe('b.md');
  });

  it('keeps the solution file order on request', () => {
    const rows = explorerRows(shop, 'solution', {}, new Set(['sln:']), undefined, 'file');
    expect(rows.slice(1).map((r) => r.label)).toEqual(['Solution Items', 'src', 'tests']);
  });
});

describe('attached folders (issue #38)', () => {
  const ui = { id: 'ui', name: 'contoso-ui', path: '/demo/contoso-ui' };
  const attachedShop = { ...shop, attached: [ui] };
  const entry = (path: string, isDir: boolean) => ({
    name: path.split('/').pop()!,
    path,
    isDir,
    ignored: false,
  });
  const dirs: DirListings = {
    '': [entry('src', true), entry('README.md', false)],
    '@ui': [entry('@ui/src', true), entry('@ui/package.json', false)],
    '@ui/src': [entry('@ui/src/main.ts', false)],
  };

  it('shows them as roots next to the solution, in their order (issue #66)', () => {
    const second = { id: 'docs', name: 'design-docs', path: '/demo/design-docs' };
    const both = { ...attachedShop, attached: [ui, second] };
    const rows = explorerRows(both, 'solution', dirs, new Set(['sln:', 'd:@ui']));
    expect(labels(rows).slice(-5)).toEqual([
      '  tests',
      'contoso-ui',
      '  src',
      '  package.json',
      'design-docs',
    ]);
    const folder = rows.find((r) => r.kind === 'attached')!;
    expect(folder).toMatchObject({
      key: 'd:@ui',
      path: '@ui',
      absolute: '/demo/contoso-ui',
      depth: 0,
    });
    expect(neededDirs(rows, 'solution', false)).toEqual(['@ui']);
    // The solution collapsed: the attached folders stay, as its siblings.
    expect(explorerRows(both, 'solution', dirs, new Set()).map((r) => r.key)).toEqual([
      'sln:',
      'd:@ui',
      'd:@docs',
    ]);
  });

  it('gives the Files view one root per folder, the workspace folder first', () => {
    const expanded = new Set(['root:', 'd:@ui', 'd:@ui/src']);
    const rows = explorerRows(attachedShop, 'files', dirs, expanded);
    expect(labels(rows)).toEqual([
      'contoso-shop',
      '  src',
      '  README.md',
      'contoso-ui',
      '  src',
      '    main.ts',
      '  package.json',
    ]);
    expect(rows[0]).toMatchObject({ key: 'root:', kind: 'root', path: '' });
    expect(rows.find((r) => r.label === 'main.ts')?.key).toBe('f:@ui/src/main.ts');
    expect(neededDirs(rows, 'files', false)).toEqual(['', '@ui', '@ui/src']);
    // Workspace folder collapsed: its listing is not needed.
    const collapsed = explorerRows(attachedShop, 'files', dirs, new Set());
    expect(collapsed.map((r) => r.kind)).toEqual(['root', 'attached']);
    expect(neededDirs(collapsed, 'files', false)).toEqual([]);
    // Without attached folders, the Files view is unchanged (no root row).
    expect(explorerRows(shop, 'files', dirs, expanded)[0].kind).toBe('folder');
  });
});

describe('baseName', () => {
  it('takes the last segment with either separator', () => {
    expect(baseName('src/Shop.Api/Shop.Api.csproj')).toBe('Shop.Api.csproj');
    // The solution row of a Windows workspace: an absolute path with backslashes.
    expect(baseName('C:\\src\\Shop\\Shop.sln')).toBe('Shop.sln');
    expect(baseName('Shop.slnx')).toBe('Shop.slnx');
  });

  it('gives the solution row a path relative to the root on Windows', () => {
    const shop = structuredClone(DEMO_WORKSPACES[0]);
    shop.root = 'C:\\src\\Shop';
    shop.path = 'C:\\src\\Shop\\Contoso.Shop.sln';
    const row = explorerRows(shop, 'solution', {}, new Set())[0];
    expect(row.kind).toBe('solution');
    expect(row.path).toBe('Contoso.Shop.sln');
  });
});

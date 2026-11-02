import { describe, expect, it } from 'vitest';
import type { EvaluatedProject, LaunchProfile, Workspace } from '../types';
import {
  byFile,
  exceptionFilters,
  lookOf,
  moveLines,
  runtimeOf,
  specOf,
  toggleAt,
  type Breakpoint,
} from './breakpoints';
import {
  hitCondition,
  hitParts,
  launchConfig,
  programOf,
  resolveIn,
  startupOf,
  startupProjects,
} from './launch';
import { flatten, missing, shortName, type Children } from './variables';

const evaluation = (patch: Partial<EvaluatedProject>): EvaluatedProject => ({
  path: '',
  targetFrameworks: [],
  packageReferences: [],
  projectReferences: [],
  imports: [],
  durationMs: 0,
  cached: false,
  ...patch,
});

const SHOP: Workspace = {
  kind: 'sln',
  name: 'Shop',
  path: '/w/Shop.sln',
  root: '/w',
  attached: [],
  solution: {
    configurations: ['Debug|Any CPU'],
    nodes: [
      {
        type: 'folder',
        name: 'src',
        children: [
          {
            type: 'project',
            name: 'Shop.Domain',
            path: 'src/Domain/Shop.Domain.csproj',
            kind: 'c-sharp',
          },
          { type: 'project', name: 'Shop.Api', path: 'src/Api/Shop.Api.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'shop-web', path: 'src/web/shop-web.esproj', kind: 'other' },
        ],
      },
      { type: 'project', name: 'Shop.Tests', path: 'tests/Shop.Tests.csproj', kind: 'c-sharp' },
    ],
  },
};

describe('startup projects', () => {
  it('lists the .NET projects, executables first, without the libraries', () => {
    expect(startupProjects(SHOP).map((p) => p.name)).toEqual([
      'Shop.Domain',
      'Shop.Api',
      'Shop.Tests',
    ]);
    const evaluated = {
      'src/Domain/Shop.Domain.csproj': evaluation({ outputType: 'Library' }),
      'src/Api/Shop.Api.csproj': evaluation({ outputType: 'Exe' }),
    };
    const projects = startupProjects(SHOP, evaluated);
    expect(projects.map((p) => p.name)).toEqual(['Shop.Api', 'Shop.Tests']);
    // Not a test project by default; the chosen one when it still exists.
    expect(startupOf(startupProjects(SHOP), null)?.name).toBe('Shop.Domain');
    expect(startupOf(projects, 'tests/Shop.Tests.csproj')?.name).toBe('Shop.Tests');
    expect(startupOf(projects, 'gone.csproj')?.name).toBe('Shop.Api');
    expect(startupOf([], null)).toBeNull();
  });

  it('a project opened alone is its own startup project', () => {
    const project: Workspace = {
      ...SHOP,
      kind: 'project',
      path: '/w/App/App.csproj',
      root: '/w/App',
      solution: { configurations: [], nodes: [] },
    };
    expect(startupProjects(project)).toEqual([{ path: 'App.csproj', name: 'App' }]);
  });
});

describe('launch configuration', () => {
  it('finds the program of a project', () => {
    const file = '/w/src/Api/Shop.Api.csproj';
    expect(programOf(file, 'Debug', evaluation({ targetPath: '/out/Shop.Api.dll' }))).toBe(
      '/out/Shop.Api.dll',
    );
    expect(
      programOf(file, 'Release', evaluation({ targetFramework: 'net9.0', assemblyName: 'api' })),
    ).toBe('/w/src/Api/bin/Release/net9.0/api.dll');
    expect(programOf(file, 'Debug', evaluation({ targetFrameworks: ['net8.0', 'net9.0'] }))).toBe(
      '/w/src/Api/bin/Debug/net8.0/Shop.Api.dll',
    );
    expect(programOf(file, 'Debug')).toBeNull();
  });

  it('turns a launch profile into what the engine starts, as dotnet run', () => {
    const profile: LaunchProfile = {
      name: 'https',
      commandName: 'Project',
      commandLineArgs: '--seed "two words"',
      environmentVariables: { ASPNETCORE_ENVIRONMENT: 'Development' },
      applicationUrl: 'https://localhost:7043;http://localhost:5043',
      launchBrowser: true,
    };
    const config = launchConfig('/w/src/Api/Shop.Api.csproj', '/w/Api.dll', profile);
    expect(config).toEqual({
      name: 'https',
      request: 'launch',
      program: '/w/Api.dll',
      args: ['--seed', 'two words'],
      cwd: '/w/src/Api',
      env: {
        ASPNETCORE_ENVIRONMENT: 'Development',
        ASPNETCORE_URLS: 'https://localhost:7043;http://localhost:5043',
        DOTNET_LAUNCH_PROFILE: 'https',
      },
    });
    // The profile's own URLs win; an executable profile; a relative working directory.
    const own = launchConfig('/w/a/A.csproj', '/w/A.dll', {
      ...profile,
      commandName: 'Executable',
      executablePath: '../tools/run.exe',
      workingDirectory: '..',
      environmentVariables: { ASPNETCORE_URLS: 'http://*:80' },
    });
    expect(own.env?.ASPNETCORE_URLS).toBe('http://*:80');
    expect(own.program).toBe('/w/tools/run.exe');
    expect(own.cwd).toBe('/w');
    // No profile: the program in its project's folder.
    expect(launchConfig('C:\\w\\A\\A.csproj', 'C:\\w\\A\\A.dll', null)).toMatchObject({
      name: 'A',
      cwd: 'C:\\w\\A',
      args: [],
      env: {},
    });
    expect(resolveIn('/w/a', '/abs')).toBe('/abs');
    expect(resolveIn('C:\\w', 'D:\\x')).toBe('D:\\x');
  });

  it('reads and writes hit conditions', () => {
    expect(hitCondition('equal', 5)).toBe('5');
    expect(hitCondition('atLeast', 2)).toBe('>= 2');
    expect(hitCondition('multiple', 3)).toBe('% 3');
    expect(hitCondition('equal', 0)).toBeNull();
    expect(hitParts('>= 2')).toEqual({ kind: 'atLeast', count: 2 });
    expect(hitParts('%3')).toEqual({ kind: 'multiple', count: 3 });
    expect(hitParts(' 7 ')).toEqual({ kind: 'equal', count: 7 });
    expect(hitParts('> 2')).toBeNull();
    expect(hitParts(undefined)).toBeNull();
  });
});

describe('breakpoints', () => {
  const bp = (line: number, patch: Partial<Breakpoint> = {}): Breakpoint => ({
    id: `b${line}`,
    path: 'src/A.cs',
    line,
    enabled: true,
    ...patch,
  });

  it('toggles, looks and becomes what the engine takes', () => {
    const one = toggleAt([], 'src/A.cs', 12);
    expect(one).toHaveLength(1);
    expect(toggleAt(one, 'src/A.cs', 12)).toEqual([]);
    expect(lookOf(bp(1))).toBe('breakpoint');
    expect(lookOf(bp(1, { condition: 'x > 1' }))).toBe('conditional');
    expect(lookOf(bp(1, { hitCondition: '2' }))).toBe('conditional');
    expect(lookOf(bp(1, { logMessage: 'x={x}' }))).toBe('logpoint');
    expect(lookOf(bp(1, { enabled: false, logMessage: 'x' }))).toBe('disabled');
    expect(lookOf(bp(1), { verified: false })).toBe('unverified');
    expect(specOf(bp(3, { condition: ' ', hitCondition: '>= 2', logMessage: 'm' }))).toEqual({
      line: 3,
      hitCondition: '>= 2',
      logMessage: 'm',
    });
  });

  it('groups enabled breakpoints by file in line order, and reads the answers', () => {
    const list = [bp(20), bp(3), bp(7, { enabled: false }), bp(5, { path: 'B.cs' })];
    const files = byFile(list);
    expect([...files.keys()]).toEqual(['src/A.cs', 'B.cs']);
    expect(files.get('src/A.cs')!.map((b) => b.line)).toEqual([3, 20]);
    expect(
      runtimeOf(files.get('src/A.cs')!, [{ id: 1, verified: false, line: 4 }, { verified: true }]),
    ).toEqual({
      b3: { adapterId: 1, verified: false, line: 4, message: undefined },
      b20: { adapterId: undefined, verified: true, line: undefined, message: undefined },
    });
    expect(exceptionFilters({ thrown: true, userUnhandled: true })).toEqual([
      'all',
      'user-unhandled',
    ]);
    expect(exceptionFilters({ thrown: false, userUnhandled: false })).toEqual([]);
  });

  it('follows the lines moved by edits', () => {
    const list = [bp(3), bp(9)];
    expect(moveLines(list, new Map([['b3', 3]]))).toBe(list);
    expect(moveLines(list, new Map([['b3', 5]])).map((b) => b.line)).toEqual([5, 9]);
    // Two on one line (the lines between them deleted): the first stays.
    expect(moveLines(list, new Map([['b9', 3]])).map((b) => b.id)).toEqual(['b3']);
  });
});

describe('trees of values', () => {
  const v = (name: string, ref = 0, value = '1') => ({ name, value, variablesReference: ref });

  it('flattens the expanded nodes, depth first', () => {
    const children = new Map<number, Children>([
      [1, [v('order', 2, '{Order}'), v('total', 0, '7')]],
      [2, [v('Id', 0, '42'), v('Lines', 3, '{List}')]],
      [3, 'loading'],
    ]);
    const roots = [
      { key: 's:Locals', name: 'Locals', ref: 1, open: true },
      { key: 's:Statics', name: 'Statics', ref: 9 },
    ];
    let rows = flatten(roots, children, new Set());
    expect(rows.map((r) => `${r.depth}:${r.name}`)).toEqual([
      '0:Locals',
      '1:order',
      '1:total',
      '0:Statics',
    ]);
    rows = flatten(roots, children, new Set(['s:Locals/order', 's:Locals/order/Lines']));
    expect(rows.map((r) => `${r.depth}:${r.name}`)).toEqual([
      '0:Locals',
      '1:order',
      '2:Id',
      '2:Lines',
      '1:total',
      '0:Statics',
    ]);
    expect(rows[3].loading).toBe(true);
    // A root closed by the user stays closed.
    expect(flatten(roots, children, new Set(), new Set(['s:Locals']))).toHaveLength(2);
    // Expanded but not asked for yet.
    expect(missing(flatten(roots, children, new Set(['s:Statics'])), children)).toEqual([9]);
    const failed = new Map<number, Children>([[1, { error: 'gone' }]]);
    expect(flatten(roots, failed, new Set())[0].error).toBe('gone');
  });
});

describe('frame names', () => {
  it('keeps the class, the method and the simple names of the parameters', () => {
    expect(
      shortName(
        'Contoso.Shop.Api.Controllers.OrdersController.Create(Contoso.Shop.Api.Controllers.CreateOrderRequest request, System.Threading.CancellationToken cancellationToken)',
      ),
    ).toBe(
      'OrdersController.Create(CreateOrderRequest request, CancellationToken cancellationToken)',
    );
    expect(shortName('Hello.Program.Main()')).toBe('Program.Main()');
    expect(shortName('Main')).toBe('Main');
  });
});

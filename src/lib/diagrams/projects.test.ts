import { describe, expect, it } from 'vitest';
import type { EvaluatedProject, ProjectFacts, Workspace } from '../types';
import { buildProjectGraph, resolveReference, solutionFolders } from './projects';

const workspace: Workspace = {
  kind: 'sln',
  name: 'Shop',
  path: '/w/Shop.sln',
  root: '/w',
  solution: {
    configurations: ['Debug|Any CPU'],
    nodes: [
      {
        type: 'folder',
        name: 'src',
        children: [
          { type: 'project', name: 'Api', path: 'src/Api/Api.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'Domain', path: 'src/Domain/Domain.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'Infra', path: 'src/Infra/Infra.csproj', kind: 'c-sharp' },
        ],
      },
      {
        type: 'folder',
        name: 'tests',
        children: [
          { type: 'project', name: 'Tests', path: 'tests/Tests/Tests.csproj', kind: 'c-sharp' },
        ],
      },
    ],
  },
  attached: [{ id: 'ui', name: 'shop-ui', path: '/ui' }],
};

const fact = (
  path: string,
  references: string[],
  extra: Partial<ProjectFacts> = {},
): ProjectFacts => ({
  path,
  sdk: 'Microsoft.NET.Sdk',
  targetFrameworks: ['net8.0'],
  outputType: null,
  references,
  packages: [],
  error: null,
  ...extra,
});

const facts = [
  fact('src/Api/Api.csproj', ['src/Domain/Domain.csproj', 'src/Infra/Infra.csproj'], {
    sdk: 'Microsoft.NET.Sdk.Web',
    outputType: 'Exe',
    packages: [{ name: 'Serilog', version: '4.1.0' }],
  }),
  fact('src/Domain/Domain.csproj', []),
  fact('src/Infra/Infra.csproj', ['src/Domain/Domain.csproj']),
  fact('tests/Tests/Tests.csproj', ['src/Domain/Domain.csproj', '../Shared/Shared.csproj']),
];

const options = { packages: false, folders: false, folder: null };

describe('project dependency graph', () => {
  it('resolves references against the project folder', () => {
    expect(resolveReference('src/Api/Api.csproj', '..\\Domain\\Domain.csproj')).toBe(
      'src/Domain/Domain.csproj',
    );
    expect(resolveReference('tests/T/T.csproj', '../../src/D/D.csproj')).toBe('src/D/D.csproj');
    expect(solutionFolders(workspace.solution.nodes)).toEqual(['src', 'tests']);
  });

  it('draws the projects in their solution folders, with an outside project', () => {
    const graph = buildProjectGraph({ workspace, facts, evaluations: {}, npm: [], options });
    expect(graph.nodes.map((n) => n.label)).toEqual(['Api', 'Domain', 'Infra', 'Tests', 'Shared']);
    expect(graph.nodes[0]).toMatchObject({
      detail: 'net8.0',
      badges: ['Exe', 'Web'],
      group: 'sf:src',
    });
    expect(graph.nodes[4]).toMatchObject({ kind: 'external-project', context: true });
    expect(graph.edges.map((e) => `${e.from} -> ${e.to}`)).toContain(
      'src/Infra/Infra.csproj -> src/Domain/Domain.csproj',
    );
    expect(graph.groups.map((g) => g.id)).toEqual(['sf:src', 'sf:tests']);
    expect(graph.cycles).toEqual([]);
  });

  it('prefers the evaluation: target frameworks and references after conditions', () => {
    const evaluated = {
      path: 'src/Domain/Domain.csproj',
      targetFrameworks: ['net8.0', 'net9.0'],
      // A reference added by a condition: Domain → Infra makes a cycle.
      projectReferences: ['../Infra/Infra.csproj'],
      packageReferences: [{ name: 'Implicit.Sdk', central: false, implicit: true }],
      imports: [],
      durationMs: 1,
      cached: false,
    } as EvaluatedProject;
    const graph = buildProjectGraph({
      workspace,
      facts,
      evaluations: { 'src/Domain/Domain.csproj': evaluated },
      npm: [],
      options: { ...options, packages: true },
    });
    expect(graph.nodes.find((n) => n.label === 'Domain')?.detail).toBe('net8.0 · net9.0');
    expect(graph.cycles).toEqual([['src/Domain/Domain.csproj', 'src/Infra/Infra.csproj']]);
    expect(graph.edges.find((e) => e.to === 'nuget:Serilog')?.label).toBe('4.1.0');
    // Implicit packages of the SDK are not drawn.
    expect(graph.nodes.some((n) => n.id === 'nuget:Implicit.Sdk')).toBe(false);
  });

  it('filters by solution folder, keeping the referenced projects faded', () => {
    const graph = buildProjectGraph({
      workspace,
      facts,
      evaluations: {},
      npm: [],
      options: { ...options, folder: 'tests' },
    });
    expect(graph.nodes.map((n) => [n.label, !!n.context])).toEqual([
      ['Tests', false],
      ['Domain', true],
      ['Shared', true],
    ]);
  });

  it('adds the attached folders and their npm packages', () => {
    const graph = buildProjectGraph({
      workspace,
      facts,
      evaluations: {},
      npm: [
        {
          folder: workspace.attached[0],
          name: 'shop-ui',
          dependencies: [['@angular/core', '^21.0.0']],
        },
      ],
      options: { packages: true, folders: true, folder: null },
    });
    expect(graph.nodes.find((n) => n.id === '@ui')).toMatchObject({
      kind: 'folder',
      label: 'shop-ui',
    });
    expect(graph.edges.find((e) => e.from === '@ui')).toMatchObject({
      to: 'npm:@angular/core',
      label: '^21.0.0',
    });
    expect(graph.groups.map((g) => g.id)).toContain('packages:npm');
  });

  it('keeps a project whose file could not be read, flagged', () => {
    const graph = buildProjectGraph({
      workspace,
      facts: [
        ...facts.slice(0, 3),
        fact('tests/Tests/Tests.csproj', [], { error: { code: 'invalid-data' } }),
      ],
      evaluations: {},
      npm: [],
      options,
    });
    expect(graph.partial).toBe(true);
    expect(graph.nodes.find((n) => n.label === 'Tests')?.badges).toEqual(['!']);
  });
});

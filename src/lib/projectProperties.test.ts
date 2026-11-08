import { describe, expect, it } from 'vitest';
import {
  commonValue,
  frameworksOf,
  initialValues,
  insideRoot,
  projectEdit,
  propertyChanges,
  referenceCandidates,
  relativeTo,
  setValue,
  splitList,
} from './projectProperties';
import type { ProjectProperties, ProjectProperty, SolutionNode } from './types';

const prop = (name: string, value: Partial<ProjectProperty> = {}): ProjectProperty => ({
  name,
  origin: { kind: 'none' },
  ...value,
});

const PROJECT: ProjectProperties = {
  path: '/w/src/Api/Api.csproj',
  sdkStyle: true,
  sdk: 'Microsoft.NET.Sdk.Web',
  configurations: ['Debug', 'Release'],
  properties: [
    prop('AssemblyName', { value: 'Api', origin: { kind: 'sdk' } }),
    prop('TargetFramework', { value: 'net9.0', raw: 'net9.0', origin: { kind: 'project' } }),
    prop('TargetFrameworks'),
    prop('Nullable', {
      value: 'enable',
      raw: 'enable',
      origin: { kind: 'import', file: '/w/Directory.Build.props' },
    }),
    prop('DefineConstants', {
      value: 'TRACE;DEBUG',
      origin: { kind: 'sdk' },
      configurations: {
        Debug: {
          value: 'TRACE;DEBUG;SQL',
          raw: '$(DefineConstants);SQL',
          origin: { kind: 'project' },
        },
        Release: { value: 'TRACE;RELEASE', origin: { kind: 'sdk' } },
      },
    }),
    prop('Optimize', {
      value: 'false',
      origin: { kind: 'sdk' },
      configurations: {
        Debug: { value: 'false', origin: { kind: 'sdk' } },
        Release: { value: 'true', origin: { kind: 'sdk' } },
      },
    }),
  ],
  projectReferences: [{ path: '../Domain/Domain.csproj', inProject: true }],
  packages: [],
  packagesConfig: false,
  imports: ['/w/Directory.Build.props'],
  durationMs: 10,
};

describe('project properties', () => {
  it('starts from what the files say, per configuration', () => {
    const values = initialValues(PROJECT);
    expect(values.AssemblyName).toBe('Api');
    expect(values.TargetFrameworks).toBe('net9.0');
    expect(values['DefineConstants|Debug']).toBe('$(DefineConstants);SQL');
    expect(values['DefineConstants|Release']).toBe('TRACE;RELEASE');
    expect(commonValue(values, 'DefineConstants', PROJECT.configurations)).toBeNull();
    expect(commonValue(values, 'Nullable', PROJECT.configurations)).toBe('enable');
    expect(frameworksOf(PROJECT)).toEqual(['net9.0']);
  });

  it('writes only what changed, in the project when asked', () => {
    const initial = initialValues(PROJECT);
    let values = setValue(initial, 'AssemblyName', 'contoso-api', 'all', PROJECT.configurations);
    values = setValue(values, 'Nullable', 'disable', 'all', PROJECT.configurations);
    values = setValue(values, 'Optimize', 'true', 'Debug', PROJECT.configurations);
    expect(propertyChanges(PROJECT, initial, values, new Set(['Nullable']))).toEqual([
      { name: 'AssemblyName', value: 'contoso-api' },
      { name: 'Nullable', value: 'disable', file: '/w/src/Api/Api.csproj' },
      { name: 'Optimize', value: 'true', configuration: 'Debug' },
    ]);
    // Every configuration set alike: one change, for all of them.
    values = setValue(initial, 'DefineConstants', 'TRACE', 'all', PROJECT.configurations);
    expect(propertyChanges(PROJECT, initial, values)).toEqual([
      { name: 'DefineConstants', value: 'TRACE' },
    ]);
    // Emptied: the definition is removed.
    values = setValue(initial, 'AssemblyName', '  ', 'all', PROJECT.configurations);
    expect(propertyChanges(PROJECT, initial, values)).toEqual([
      { name: 'AssemblyName', value: null },
    ]);
  });

  it('edits a configuration on one platform', () => {
    const scopes = [
      'Debug',
      'Release',
      'Debug|AnyCPU',
      'Debug|x64',
      'Release|AnyCPU',
      'Release|x64',
    ];
    const optimize = (value: string) => ({ value, origin: { kind: 'sdk' as const } });
    const props: ProjectProperties = {
      ...PROJECT,
      configurations: scopes,
      properties: PROJECT.properties.map((p) =>
        p.name === 'Optimize'
          ? {
              ...p,
              configurations: Object.fromEntries(
                scopes.map((s) => [s, optimize(String(s.startsWith('Release')))]),
              ),
            }
          : p,
      ),
    };
    const initial = initialValues(props);
    let values = setValue(initial, 'Optimize', 'true', 'Debug|x64', scopes);
    expect(propertyChanges(props, initial, values)).toEqual([
      { name: 'Optimize', value: 'true', configuration: 'Debug|x64' },
    ]);
    // Every scope alike: Debug is written once, its platforms follow.
    values = setValue(initial, 'Optimize', 'true', 'all', scopes);
    expect(propertyChanges(props, initial, values)).toEqual([
      { name: 'Optimize', value: 'true', configuration: 'Debug' },
    ]);
    values = setValue(initial, 'Optimize', 'false', 'all', scopes);
    expect(propertyChanges(props, initial, values)).toEqual([
      { name: 'Optimize', value: 'false', configuration: 'Release' },
    ]);
  });

  it('switches between single and multi-targeting', () => {
    const initial = initialValues(PROJECT);
    const multi = setValue(initial, 'TargetFrameworks', 'net9.0;net8.0', 'all', []);
    expect(propertyChanges(PROJECT, initial, multi)).toEqual([
      { name: 'TargetFrameworks', value: 'net9.0;net8.0' },
      { name: 'TargetFramework', value: null },
    ]);
    const already: ProjectProperties = {
      ...PROJECT,
      properties: PROJECT.properties.map((p) =>
        p.name === 'TargetFrameworks' ? { ...p, value: 'net9.0;net8.0', raw: 'net9.0;net8.0' } : p,
      ),
    };
    const start = initialValues(already);
    expect(start.TargetFrameworks).toBe('net9.0;net8.0');
    expect(propertyChanges(already, start, { ...start, TargetFrameworks: 'net8.0' })).toEqual([
      { name: 'TargetFramework', value: 'net8.0' },
      { name: 'TargetFrameworks', value: null },
    ]);
    expect(
      propertyChanges(already, start, { ...start, TargetFrameworks: ' net9.0 ; net8.0;' }),
    ).toEqual([]);
  });

  it('adds and removes project references', () => {
    const initial = initialValues(PROJECT);
    expect(projectEdit(PROJECT, initial, initial, ['..\\Domain\\Domain.csproj'])).toBeNull();
    expect(projectEdit(PROJECT, initial, initial, ['../Data/Data.csproj'])).toEqual({
      changes: [],
      addReferences: ['../Data/Data.csproj'],
      removeReferences: ['../Domain/Domain.csproj'],
    });
  });

  it('offers the other projects of the solution as references', () => {
    const nodes: SolutionNode[] = [
      {
        type: 'folder',
        name: 'src',
        children: [
          { type: 'project', name: 'Api', path: 'src/Api/Api.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'Domain', path: 'src/Domain/Domain.csproj', kind: 'c-sharp' },
          { type: 'project', name: 'web', path: 'src/web/web.esproj', kind: 'other' },
        ],
      },
      { type: 'project', name: 'Tests', path: 'tests/Tests/Tests.fsproj', kind: 'f-sharp' },
    ];
    expect(referenceCandidates(nodes, 'src/Api/Api.csproj', ['../Domain/Domain.csproj'])).toEqual([
      {
        name: 'Tests',
        path: 'tests/Tests/Tests.fsproj',
        relative: '../../tests/Tests/Tests.fsproj',
      },
    ]);
  });

  it('computes relative paths and lists', () => {
    expect(relativeTo('src/Api', 'src/Domain/Domain.csproj')).toBe('../Domain/Domain.csproj');
    expect(relativeTo('', 'src/A/A.csproj')).toBe('src/A/A.csproj');
    expect(relativeTo('src/Api', 'src/Api/Sub/Sub.csproj')).toBe('Sub/Sub.csproj');
    expect(splitList('a; b;;A;c ')).toEqual(['a', 'b', 'c']);
    expect(insideRoot('/w', '/w/Directory.Build.props')).toBe('Directory.Build.props');
    expect(insideRoot('C:\\w\\', 'C:\\w\\src\\A.csproj')).toBe('src/A.csproj');
    expect(insideRoot('/w', '/elsewhere/x.props')).toBeNull();
  });
});

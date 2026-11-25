import { describe, expect, it } from 'vitest';
import {
  applyOperations,
  cellOf,
  nameProblem,
  samePlatform,
  solutionConfigurationsOf,
  splitConfiguration,
} from './configurations';
import type { SolutionConfigurations } from './types';

const VIEW: SolutionConfigurations = {
  buildTypes: ['Debug', 'Release'],
  platforms: ['Any CPU'],
  projects: [
    {
      path: 'src/Api/Api.csproj',
      name: 'Api',
      buildTypes: ['Debug', 'Release'],
      platforms: ['AnyCPU'],
      cells: ['Debug', 'Release'].map((b) => ({
        buildType: b,
        platform: 'Any CPU',
        projectBuildType: b,
        projectPlatform: 'Any CPU',
        build: true,
        deploy: false,
      })),
    },
  ],
};

describe('configurations', () => {
  it('splits, compares and validates names', () => {
    expect(splitConfiguration('Release|x64')).toEqual(['Release', 'x64']);
    expect(splitConfiguration('Debug')).toEqual(['Debug', 'Any CPU']);
    expect(samePlatform('Any CPU', 'AnyCPU')).toBe(true);
    expect(samePlatform('x64', 'X64')).toBe(true);
    expect(nameProblem(' ', ['Debug'])).toBe('empty');
    expect(nameProblem('debug', ['Debug'])).toBe('exists');
    expect(nameProblem('QA|x', ['Debug'])).toBe('invalid');
    expect(nameProblem('Staging', ['Debug'])).toBeNull();
  });

  it('adds, copies, renames and removes as the host does', () => {
    let view = applyOperations(VIEW, [
      { op: 'addBuildType', name: 'Staging', copyFrom: 'Release', createInProjects: true },
      { op: 'addPlatform', name: 'x64', copyFrom: 'Any CPU' },
      {
        op: 'setProject',
        project: 'src/Api/Api.csproj',
        buildType: 'Debug',
        platform: 'x64',
        build: false,
      },
    ]);
    expect(solutionConfigurationsOf(view)).toEqual([
      'Debug|Any CPU',
      'Debug|x64',
      'Release|Any CPU',
      'Release|x64',
      'Staging|Any CPU',
      'Staging|x64',
    ]);
    const api = view.projects[0];
    expect(api.buildTypes).toContain('Staging');
    expect(cellOf(api, 'Staging', 'Any CPU').projectBuildType).toBe('Staging');
    // Copied from Any CPU, not created in the projects: the project keeps building Any CPU.
    expect(cellOf(api, 'Release', 'x64').projectPlatform).toBe('Any CPU');
    expect(cellOf(api, 'Debug', 'x64').build).toBe(false);

    view = applyOperations(view, [
      { op: 'renameBuildType', name: 'Staging', to: 'QA' },
      { op: 'removePlatform', name: 'x64' },
    ]);
    expect(view.buildTypes).toEqual(['Debug', 'Release', 'QA']);
    expect(cellOf(view.projects[0], 'QA', 'Any CPU').projectBuildType).toBe('Staging');
    expect(view.projects[0].cells.some((c) => c.platform === 'x64')).toBe(false);
    expect(() => applyOperations(view, [{ op: 'removePlatform', name: 'Any CPU' }])).toThrow();
    expect(() => applyOperations(view, [{ op: 'addBuildType', name: 'debug' }])).toThrow();
  });
});

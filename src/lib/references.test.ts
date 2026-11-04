import { describe, expect, it } from 'vitest';
import {
  assemblyName,
  cycleThrough,
  frameworkAccepts,
  referenceCandidates,
  relativePath,
  unservedFramework,
  type Evaluations,
} from './references';
import type { EvaluatedProject } from './types';

const evaluated = (
  path: string,
  targetFrameworks: string[],
  projectReferences: string[] = [],
): EvaluatedProject => ({
  path,
  targetFrameworks,
  packageReferences: [],
  projectReferences,
  imports: [],
  durationMs: 1,
  cached: false,
});

describe('frameworkAccepts', () => {
  it.each([
    ['net9.0', 'net8.0', true],
    ['net8.0', 'net9.0', false],
    ['net8.0', 'netstandard2.1', true],
    ['net8.0', 'netstandard2.0', true],
    ['netcoreapp2.1', 'netstandard2.1', false],
    ['netstandard2.0', 'netstandard2.1', false],
    ['netstandard2.1', 'netstandard2.0', true],
    ['netstandard2.0', 'net8.0', false],
    ['net48', 'netstandard2.0', true],
    ['net461', 'netstandard2.0', true],
    ['net46', 'netstandard2.0', false],
    ['net46', 'netstandard1.3', true],
    ['net48', 'netstandard2.1', false],
    ['net48', 'net472', true],
    ['net472', 'net48', false],
    ['net48', 'net8.0', false],
    ['net8.0', 'net48', false],
    ['net8.0-windows', 'net8.0', true],
    ['net8.0', 'net8.0-windows', false],
    ['net9.0-windows10.0.19041', 'net8.0-windows', true],
    ['net8.0-android', 'net8.0-ios', false],
    ['uap10.0', 'net8.0', true],
  ])('%s → %s: %s', (source, target, expected) => {
    expect(frameworkAccepts(source, target)).toBe(expected);
  });

  it('needs one compatible framework for every framework of the referencing project', () => {
    expect(unservedFramework(['net8.0', 'net48'], ['netstandard2.0'])).toBeNull();
    expect(unservedFramework(['net8.0', 'net48'], ['net8.0'])).toBe('net48');
    expect(unservedFramework(['net8.0'], ['net9.0', 'netstandard2.0'])).toBeNull();
    // Not evaluated yet: nothing to say.
    expect(unservedFramework(['net8.0'], [])).toBeNull();
  });
});

describe('references', () => {
  const projects: Evaluations = {
    'src/Api/Api.csproj': evaluated(
      'src/Api/Api.csproj',
      ['net9.0'],
      ['../Domain/Domain.csproj', '../Infrastructure/Infrastructure.csproj'],
    ),
    'src/Domain/Domain.csproj': evaluated('src/Domain/Domain.csproj', ['net9.0']),
    'src/Infrastructure/Infrastructure.csproj': evaluated(
      'src/Infrastructure/Infrastructure.csproj',
      ['net9.0'],
      ['../Domain/Domain.csproj'],
    ),
    'src/Legacy/Legacy.csproj': evaluated('src/Legacy/Legacy.csproj', ['net48']),
    'src/Next/Next.csproj': evaluated('src/Next/Next.csproj', ['net10.0']),
    'tests/Tests/Tests.csproj': evaluated(
      'tests/Tests/Tests.csproj',
      ['net9.0'],
      ['../../src/Api/Api.csproj'],
    ),
  };
  const paths = Object.keys(projects);

  it('writes paths relative to the project', () => {
    expect(relativePath('src/Api', 'src/Domain/Domain.csproj')).toBe('../Domain/Domain.csproj');
    expect(relativePath('tests/Tests', 'src/Api/Api.csproj')).toBe('../../src/Api/Api.csproj');
    expect(relativePath('', 'lib/A.dll')).toBe('lib/A.dll');
    expect(relativePath('src/Api', 'src/Api/libs/A.dll')).toBe('libs/A.dll');
    expect(assemblyName('Newtonsoft.Json, Version=13.0.0.0, Culture=neutral')).toBe(
      'Newtonsoft.Json',
    );
  });

  it('finds the cycle a reference would close', () => {
    expect(cycleThrough('src/Domain/Domain.csproj', 'src/Api/Api.csproj', projects)).toEqual([
      'src/Api/Api.csproj',
      'src/Domain/Domain.csproj',
    ]);
    expect(cycleThrough('src/Domain/Domain.csproj', 'tests/Tests/Tests.csproj', projects)).toEqual([
      'tests/Tests/Tests.csproj',
      'src/Api/Api.csproj',
      'src/Domain/Domain.csproj',
    ]);
    expect(cycleThrough('src/Api/Api.csproj', 'src/Next/Next.csproj', projects)).toBeNull();
  });

  it('lists the other projects with why they cannot be chosen', () => {
    const candidates = referenceCandidates('src/Domain/Domain.csproj', paths, projects);
    expect(candidates.map((c) => [c.name, c.state, c.detail])).toEqual([
      ['Api', 'cycle', 'Domain → Api → Domain'],
      ['Infrastructure', 'cycle', 'Domain → Infrastructure → Domain'],
      ['Legacy', 'framework', 'net9.0'],
      ['Next', 'framework', 'net9.0'],
      ['Tests', 'cycle', 'Domain → Tests → Api → Domain'],
    ]);
    const api = referenceCandidates('src/Api/Api.csproj', paths, projects);
    expect(api.find((c) => c.name === 'Domain')?.state).toBe('referenced');
    expect(api.find((c) => c.name === 'Api')).toBeUndefined();
    // A project not evaluated yet can be chosen: the host and the build will tell.
    const unknown = referenceCandidates(
      'src/New/New.csproj',
      [...paths, 'src/New/New.csproj'],
      projects,
    );
    expect(unknown.every((c) => c.state === 'ok')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  activeFilters,
  compareVersions,
  installedRows,
  isPrerelease,
  latestOf,
  matchesFilters,
  metadataRequests,
  NO_FILTERS,
  operationsFor,
  pickableVersions,
  projectFrameworks,
  relativeProject,
  requestedVersion,
  rowFrameworks,
  rowStatus,
  severityName,
  toConsolidate,
  updatable,
  updateAll,
  updateKind,
  type RowStatus,
} from './packages';
import type { NugetPackageMetadata, NugetProject } from './types';

const API = '/w/src/Api/Api.csproj';
const TESTS = '/w/tests/Tests/Tests.csproj';

const projects: NugetProject[] = [
  {
    path: API,
    style: 'central',
    targetFrameworks: ['net9.0'],
    packages: [
      { id: 'Serilog', version: '4.3.0', central: true },
      { id: 'Newtonsoft.Json', version: '12.0.3', central: true },
      { id: 'Microsoft.AspNetCore.App.Ref', version: '9.0.0', implicit: true },
    ],
  },
  {
    path: TESTS,
    style: 'central',
    targetFrameworks: ['net9.0'],
    packages: [
      { id: 'serilog', version: '4.2.0', override: true },
      { id: 'xunit', version: '[2.9.3, 3.0)' },
    ],
  },
];

const meta = (id: string, versions: string[], states: NugetPackageMetadata['states'] = []) => ({
  id,
  versions,
  latestStable: versions.find((v) => !isPrerelease(v)),
  latest: versions[0],
  states,
});

const metadata: Record<string, NugetPackageMetadata> = {
  serilog: meta('Serilog', ['5.0.0-dev.1', '4.3.1', '4.3.0', '4.2.0']),
  'newtonsoft.json': meta(
    'Newtonsoft.Json',
    ['13.0.3', '12.0.3'],
    [{ version: '12.0.3', vulnerabilities: [{ severity: 2 }] }],
  ),
  xunit: meta('xunit', ['2.9.3']),
};

describe('versions', () => {
  it('compares as NuGet does', () => {
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0-beta.10', '1.0.0-beta.2')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-Beta', '1.0.0-beta')).toBe(0);
    expect(compareVersions('10.0.0', '9.0.11')).toBeGreaterThan(0);
    expect(compareVersions('1.2.3.4', '1.2.3')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0+meta', '1.0.0')).toBe(0);
    expect(['2.0.0', '1.0.0-rc.1', '1.0.0'].sort(compareVersions)).toEqual([
      '1.0.0-rc.1',
      '1.0.0',
      '2.0.0',
    ]);
  });

  it('reads ranges and offers versions', () => {
    expect(requestedVersion('[2.9.3, 3.0)')).toBe('2.9.3');
    expect(requestedVersion('4.3.0')).toBe('4.3.0');
    expect(requestedVersion(undefined)).toBeUndefined();
    expect(latestOf(metadata.serilog, false)).toBe('4.3.1');
    expect(latestOf(metadata.serilog, true)).toBe('5.0.0-dev.1');
    expect(pickableVersions(metadata.serilog, false)).toEqual(['4.3.1', '4.3.0', '4.2.0']);
    expect(pickableVersions(metadata.serilog, false, '5.0.0-dev.1')).toHaveLength(4);
  });
});

describe('installed packages', () => {
  const rows = installedRows(projects, null);

  it('groups the projects by package, case-insensitively', () => {
    expect(rows.map((r) => r.id)).toEqual([
      'Microsoft.AspNetCore.App.Ref',
      'Newtonsoft.Json',
      'Serilog',
      'xunit',
    ]);
    const serilog = rows.find((r) => r.id === 'Serilog')!;
    expect(serilog.versions).toEqual(['4.2.0', '4.3.0']);
    expect(serilog.uses.map((u) => u.project)).toEqual([API, TESTS]);
    expect(rows[0].implicit).toBe(true);
    expect(installedRows(projects, TESTS).map((r) => r.id)).toEqual(['serilog', 'xunit']);
  });

  it('finds updates, vulnerabilities and what to consolidate', () => {
    const newtonsoft = rows.find((r) => r.id === 'Newtonsoft.Json')!;
    expect(rowStatus(newtonsoft, metadata['newtonsoft.json'], false)).toMatchObject({
      latest: '13.0.3',
      outdated: true,
      updateKind: 'major',
      severity: 2,
      deprecated: false,
    });
    expect(updatable(rows, metadata, false).map((r) => r.id)).toEqual([
      'Newtonsoft.Json',
      'Serilog',
    ]);
    expect(toConsolidate(rows).map((r) => r.id)).toEqual(['Serilog']);
    expect(metadataRequests(projects)).toEqual([
      { id: 'Newtonsoft.Json', versions: ['12.0.3'] },
      { id: 'Serilog', versions: ['4.2.0', '4.3.0'] },
      { id: 'xunit', versions: ['2.9.3'] },
    ]);
  });
});

describe('operations', () => {
  it('installs, updates or skips per project', () => {
    expect(operationsFor('install', 'Serilog', '4.3.0', projects, [API, TESTS])).toEqual([
      { project: TESTS, action: 'update', id: 'Serilog', version: '4.3.0' },
    ]);
    expect(operationsFor('install', 'Polly', '8.6.4', projects, [API])).toEqual([
      { project: API, action: 'install', id: 'Polly', version: '8.6.4' },
    ]);
    expect(operationsFor('uninstall', 'Serilog', undefined, projects, [API, TESTS])).toEqual([
      { project: API, action: 'uninstall', id: 'Serilog' },
      { project: TESTS, action: 'uninstall', id: 'serilog' },
    ]);
    // Never an SDK package.
    expect(
      operationsFor('uninstall', 'Microsoft.AspNetCore.App.Ref', undefined, projects, [API]),
    ).toEqual([]);
  });

  it('updates everything to its latest version', () => {
    expect(updateAll(installedRows(projects, null), metadata, false, projects)).toEqual([
      { project: API, action: 'update', id: 'Newtonsoft.Json', version: '13.0.3' },
      { project: API, action: 'update', id: 'Serilog', version: '4.3.1' },
      { project: TESTS, action: 'update', id: 'Serilog', version: '4.3.1' },
    ]);
  });

  it('names severities and paths', () => {
    expect(severityName(3)).toBe('critical');
    expect(severityName(0)).toBe('low');
    expect(relativeProject('/w/', '/w/src/Api/Api.csproj')).toBe('src/Api/Api.csproj');
    expect(relativeProject('C:\\w', 'C:\\w\\src\\Api.csproj')).toBe('src/Api.csproj');
  });
});

describe('compatible updates and filters', () => {
  const api: NugetProject = {
    path: API,
    style: 'packageReference',
    targetFrameworks: ['net9.0', 'netstandard2.0'],
    packages: [{ id: 'Lib', version: '1.0.0' }],
  };
  const lib = (frameworks: NugetPackageMetadata['frameworks']): NugetPackageMetadata => ({
    ...meta('Lib', ['3.0.0-beta.1', '2.0.0', '1.5.0', '1.0.0']),
    frameworks,
  });
  const row = installedRows([api], null)[0];

  it('offers the latest version every framework of the projects can use', () => {
    const status = rowStatus(
      row,
      lib([
        { targetFramework: 'net9.0', latestStable: '2.0.0', latest: '3.0.0-beta.1' },
        { targetFramework: 'netstandard2.0', latestStable: '1.5.0', latest: '1.5.0' },
      ]),
      false,
      rowFrameworks(row, [api]),
    );
    expect(status.latest).toBe('1.5.0');
    expect(status.latestIncompatible).toBe('2.0.0');
    expect(status.outdated).toBe(true);
    expect(status.updateKind).toBe('minor');
    expect(status.prerelease).toBe(false);
    expect(status.known).toBe(true);
  });

  it('falls back to the latest version when the feed gave no framework', () => {
    const status = rowStatus(row, lib(undefined), false, rowFrameworks(row, [api]));
    expect(status.latest).toBe('2.0.0');
    expect(status.latestIncompatible).toBeUndefined();
    expect(status.updateKind).toBe('major');
    expect(rowStatus(row, lib(undefined), true, ['net9.0']).latest).toBe('3.0.0-beta.1');
  });

  it('offers nothing when a framework cannot use any version', () => {
    const status = rowStatus(
      row,
      lib([
        { targetFramework: 'net9.0', latestStable: '2.0.0', latest: '2.0.0' },
        { targetFramework: 'netstandard2.0' },
      ]),
      false,
      rowFrameworks(row, [api]),
    );
    expect(status.latest).toBeUndefined();
    expect(status.outdated).toBe(false);
    expect(status.latestIncompatible).toBe('2.0.0');
    expect(
      updatable(
        [row],
        {
          lib: lib([
            { targetFramework: 'netstandard2.0' },
            { targetFramework: 'net9.0', latestStable: '2.0.0' },
          ]),
        },
        false,
        [api],
      ),
    ).toEqual([]);
  });

  it('classifies updates', () => {
    expect(updateKind('1.0.0', '2.0.0')).toBe('major');
    expect(updateKind('1.0.0', '1.1.0')).toBe('minor');
    expect(updateKind('1.0.0', '1.0.1')).toBe('patch');
    expect(updateKind('1.0', '1.0.0.1')).toBe('patch');
  });

  it('filters by update kind, severity, deprecation, prerelease and compatibility', () => {
    const base = (over: Partial<RowStatus>): RowStatus => ({
      outdated: false,
      severity: -1,
      deprecated: false,
      prerelease: false,
      known: true,
      ...over,
    });
    const outdated = base({ outdated: true, updateKind: 'major', latest: '2.0.0' });
    const vulnerable = base({ severity: 3 });
    expect(matchesFilters(outdated, NO_FILTERS)).toBe(true);
    expect(matchesFilters(outdated, { ...NO_FILTERS, outdated: true })).toBe(true);
    expect(
      matchesFilters(outdated, { ...NO_FILTERS, outdated: true, updateKinds: ['patch'] }),
    ).toBe(false);
    expect(matchesFilters(outdated, { ...NO_FILTERS, vulnerable: true })).toBe(false);
    expect(matchesFilters(vulnerable, { ...NO_FILTERS, vulnerable: true })).toBe(true);
    expect(matchesFilters(vulnerable, { ...NO_FILTERS, vulnerable: true, severities: [2] })).toBe(
      false,
    );
    expect(
      matchesFilters(vulnerable, { ...NO_FILTERS, vulnerable: true, severities: [2, 3] }),
    ).toBe(true);
    expect(matchesFilters(vulnerable, { ...NO_FILTERS, vulnerable: true, deprecated: true })).toBe(
      false,
    );
    expect(
      matchesFilters(base({ deprecated: true, prerelease: true }), {
        ...NO_FILTERS,
        deprecated: true,
        prerelease: true,
      }),
    ).toBe(true);
    expect(
      matchesFilters(base({ latestIncompatible: '9.0.0' }), {
        ...NO_FILTERS,
        latestIncompatible: true,
      }),
    ).toBe(true);
    expect(matchesFilters(base({}), { ...NO_FILTERS, latestIncompatible: true })).toBe(false);
    expect(activeFilters({ ...NO_FILTERS, outdated: true, severities: [1] })).toBe(1);
  });

  it('lists the frameworks of every project', () => {
    expect(projectFrameworks(projects)).toEqual(['net9.0']);
    expect(rowFrameworks(installedRows(projects, null)[0], projects)).toEqual(['net9.0']);
  });
});

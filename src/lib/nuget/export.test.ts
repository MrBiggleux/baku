import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPORT_COLUMNS,
  EXPORT_COLUMNS,
  exportFileName,
  exportPackages,
  type ExportLabels,
  type ExportOptions,
} from './export';
import { installedRows, rowFrameworks, rowStatus } from './packages';
import type { NugetPackageMetadata, NugetProject } from './types';

const API = '/w/src/Api/Api.csproj';
const WEB = '/w/src/Web/Web.csproj';

const projects: NugetProject[] = [
  {
    path: API,
    style: 'central',
    centralFile: '/w/Directory.Packages.props',
    targetFrameworks: ['net9.0'],
    packages: [
      {
        id: 'Newtonsoft.Json',
        version: '12.0.3',
        central: true,
        file: '/w/Directory.Packages.props',
      },
      { id: 'Old.Lib', version: '1.0.0', file: API },
    ],
  },
  {
    path: WEB,
    style: 'packageReference',
    targetFrameworks: ['net472'],
    packages: [{ id: 'newtonsoft.json', version: '13.0.1', file: WEB }],
  },
];

const metadata: Record<string, NugetPackageMetadata> = {
  'newtonsoft.json': {
    id: 'Newtonsoft.Json',
    versions: ['13.0.3', '13.0.1', '12.0.3'],
    latestStable: '13.0.3',
    latest: '13.0.3',
    source: 'nuget.org',
    states: [
      {
        version: '12.0.3',
        vulnerabilities: [{ severity: 2, advisoryUrl: 'https://github.com/advisories/GHSA-1' }],
      },
      { version: '13.0.1', vulnerabilities: [] },
    ],
    frameworks: [
      { targetFramework: 'net9.0', latestStable: '13.0.3', latest: '13.0.3' },
      { targetFramework: 'net472', latestStable: '13.0.3', latest: '13.0.3' },
    ],
  },
  'old.lib': {
    id: 'Old.Lib',
    versions: ['2.0.0', '1.0.0'],
    latestStable: '2.0.0',
    latest: '2.0.0',
    states: [
      {
        version: '1.0.0',
        vulnerabilities: [],
        deprecation: {
          reasons: ['Legacy'],
          message: 'Use "New.Lib"',
          alternateId: 'New.Lib',
          alternateRange: '[2.0, )',
        },
      },
    ],
    frameworks: [{ targetFramework: 'net9.0', latestStable: '1.0.0', latest: '1.0.0' }],
  },
};

const labels: ExportLabels = {
  columns: Object.fromEntries(
    EXPORT_COLUMNS.map((c) => [c, c.toUpperCase()]),
  ) as ExportLabels['columns'],
  yes: 'Oui',
  no: 'Non',
  severities: { high: 'Élevée' },
  updateKinds: { major: 'Majeure', minor: 'Mineure', patch: 'Correctif' },
  styles: { central: 'Versions centrales', packageReference: 'PackageReference' },
  title: 'Paquets NuGet',
  generated: 'Généré le',
};

const rows = installedRows(projects, null).map((row) => ({
  row,
  status: rowStatus(row, metadata[row.id.toLowerCase()], false, rowFrameworks(row, projects)),
}));

const options = (over: Partial<ExportOptions>): ExportOptions => ({
  format: 'csv',
  columns: EXPORT_COLUMNS,
  grouping: 'package',
  labels,
  scopeName: 'Contoso Shop',
  root: '/w',
  projects,
  metadata,
  now: new Date('2026-11-04T10:00:00Z'),
  ...over,
});

describe('exportPackages', () => {
  it('CSV: BOM, header, one line per package, translated values and escaping', () => {
    const csv = exportPackages(rows, options({}));
    const [head, first, second] = csv.split('\r\n');
    expect(head.startsWith('﻿PACKAGE,PROJECTS,FRAMEWORKS')).toBe(true);
    expect(first).toBe(
      'Newtonsoft.Json,"Api; Web","net9.0; net472","12.0.3; 13.0.1",13.0.3,13.0.3,Oui,Majeure,Non,Oui,Élevée,https://github.com/advisories/GHSA-1,Non,,,,Non,"Versions centrales; PackageReference","Directory.Packages.props; src/Web/Web.csproj",nuget.org',
    );
    expect(second).toContain(
      'Old.Lib,Api,net9.0,1.0.0,1.0.0,2.0.0,Non,,Oui,Non,,,Oui,Legacy,"Use ""New.Lib""","New.Lib [2.0, )",Non',
    );
  });

  it('one line per project with its own version and file', () => {
    const csv = exportPackages(
      rows,
      options({ grouping: 'project', columns: ['package', 'projects', 'installed', 'file'] }),
    );
    expect(csv.split('\r\n').slice(1, 4)).toEqual([
      'Newtonsoft.Json,Api,12.0.3,Directory.Packages.props',
      'Newtonsoft.Json,Web,13.0.1,src/Web/Web.csproj',
      'Old.Lib,Api,1.0.0,src/Api/Api.csproj',
    ]);
  });

  it('JSON: typed values', () => {
    const json = JSON.parse(
      exportPackages(rows, options({ format: 'json', columns: DEFAULT_EXPORT_COLUMNS })),
    );
    expect(json.scope).toBe('Contoso Shop');
    expect(json.generatedAt).toBe('2026-11-04T10:00:00.000Z');
    expect(json.count).toBe(2);
    expect(json.packages[0]).toEqual({
      package: 'Newtonsoft.Json',
      projects: ['Api', 'Web'],
      frameworks: ['net9.0', 'net472'],
      installed: ['12.0.3', '13.0.1'],
      available: '13.0.3',
      latest: '13.0.3',
      updateAvailable: true,
      vulnerable: true,
      severity: 'high',
      advisories: ['https://github.com/advisories/GHSA-1'],
      deprecated: false,
      deprecationReasons: [],
      alternate: null,
    });
  });

  it('Markdown: a table with escaped pipes', () => {
    const md = exportPackages(
      [{ ...rows[1], row: { ...rows[1].row, id: 'A|B' } }],
      options({ format: 'markdown', columns: ['package', 'installed'] }),
    );
    expect(md).toContain('# Paquets NuGet — Contoso Shop');
    expect(md).toContain('_Généré le 2026-11-04 10:00_');
    expect(md).toContain('| PACKAGE | INSTALLED |\n| --- | --- |\n| A\\|B | 1.0.0 |');
  });

  it('names the file after the scope and the day', () => {
    expect(exportFileName('Contoso Shop', 'markdown', new Date('2026-11-04T10:00:00Z'))).toBe(
      'Contoso-Shop-packages-2026-11-04.md',
    );
    expect(exportFileName('', 'csv', new Date('2026-11-04T10:00:00Z'))).toBe(
      'packages-packages-2026-11-04.csv',
    );
  });
});

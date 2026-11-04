/*
 * Demo engine: simulated NuGet feeds and packages (issue #35). A catalogue of real package
 * names with plausible versions (one vulnerable, one deprecated, updates, a prerelease), two
 * sources (nuget.org and a private feed), the installed packages of the demo projects (central
 * package management in Contoso.Shop, plain references in Fabrikam.Logging), edits that the
 * explorer follows, and a restore printed in the Output panel. Nothing reaches the network.
 */
import type {
  NugetDeprecation,
  NugetDetails,
  NugetEditResult,
  NugetInstalled,
  NugetMethod,
  NugetMethods,
  NugetNote,
  NugetOperation,
  NugetPackageMetadata,
  NugetProject,
  NugetRestoreKind,
  NugetSearchPackage,
  NugetSources,
  NugetVulnerability,
} from '../nuget/types';
import type { OutputEntry } from '../types';
import { demoEvaluationOf, patchDemoEvaluation } from './demoDotnet';
import { demoSimulatedRun } from './demoProcess';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface DemoPackage {
  id: string;
  /** Oldest first. */
  versions: string[];
  description: string;
  authors: string;
  downloads: number;
  license: string;
  projectUrl?: string;
  verified?: boolean;
  tags: string;
  source?: string;
  /** Dependencies by target framework: `[id, range]`. */
  dependencies?: Record<string, [string, string][]>;
  /** Frameworks of some versions when they differ from `dependencies` (dropped or added
   * frameworks): the manager's "latest version incompatible" and compatible updates. */
  frameworksOf?: Record<string, string[]>;
  vulnerable?: Record<string, NugetVulnerability[]>;
  deprecated?: Record<string, NugetDeprecation>;
}

const MS = 'Microsoft';
const NUGET_ORG = 'nuget.org';
const INTERNAL = 'contoso-internal';

const CATALOGUE: DemoPackage[] = [
  {
    id: 'Serilog',
    versions: ['3.1.1', '4.0.0', '4.1.0', '4.2.0', '4.3.0', '4.3.1', '5.0.0-dev-02301'],
    description: 'Simple .NET logging with fully-structured events',
    authors: 'Serilog Contributors',
    downloads: 1_684_000_000,
    license: 'Apache-2.0',
    projectUrl: 'https://serilog.net/',
    verified: true,
    tags: 'serilog logging semantic structured',
    dependencies: {
      'net8.0': [],
      'net9.0': [],
      'netstandard2.0': [['System.Diagnostics.DiagnosticSource', '8.0.1']],
    },
  },
  {
    id: 'Serilog.AspNetCore',
    versions: ['8.0.3', '9.0.0', '10.0.0'],
    description: 'Serilog support for ASP.NET Core logging',
    authors: 'Microsoft, Serilog Contributors',
    downloads: 412_000_000,
    license: 'Apache-2.0',
    projectUrl: 'https://github.com/serilog/serilog-aspnetcore',
    verified: true,
    tags: 'serilog aspnet aspnetcore',
    dependencies: {
      'net8.0': [
        ['Serilog', '4.2.0'],
        ['Serilog.Extensions.Hosting', '9.0.0'],
      ],
      'net9.0': [
        ['Serilog', '4.2.0'],
        ['Serilog.Extensions.Hosting', '9.0.0'],
      ],
    },
  },
  {
    id: 'Serilog.Sinks.Console',
    versions: ['5.0.1', '6.0.0', '6.1.1'],
    description: 'A Serilog sink that writes log events to the console/terminal.',
    authors: 'Serilog Contributors',
    downloads: 655_000_000,
    license: 'Apache-2.0',
    verified: true,
    tags: 'serilog console terminal',
    dependencies: { 'net8.0': [['Serilog', '4.0.0']], 'netstandard2.0': [['Serilog', '4.0.0']] },
  },
  {
    id: 'Serilog.Sinks.File',
    versions: ['5.0.0', '6.0.0', '7.0.0'],
    description: 'Write Serilog events to text files in plain or JSON format.',
    authors: 'Serilog Contributors',
    downloads: 590_000_000,
    license: 'Apache-2.0',
    verified: true,
    tags: 'serilog file io',
    dependencies: { 'net8.0': [['Serilog', '4.0.0']], 'netstandard2.0': [['Serilog', '4.0.0']] },
  },
  {
    id: 'Dapper',
    versions: ['2.0.151', '2.1.35', '2.1.66', '2.1.72'],
    description:
      'A high performance Micro-ORM supporting SQL Server, MySQL, Sqlite, SqlCE, Firebird etc.',
    authors: 'Sam Saffron, Marc Gravell, Nick Craver',
    downloads: 410_000_000,
    license: 'Apache-2.0',
    projectUrl: 'https://github.com/DapperLib/Dapper',
    tags: 'orm sql micro-orm',
    dependencies: { 'net8.0': [], net461: [], 'netstandard2.0': [] },
  },
  ...['', '.SqlServer', '.Design', '.Sqlite'].map((suffix): DemoPackage => ({
    id: `Microsoft.EntityFrameworkCore${suffix}`,
    versions: ['8.0.21', '9.0.10', '9.0.11', '10.0.0', '10.0.4', '11.0.0-preview.9.26511.3'],
    description:
      suffix === ''
        ? 'Entity Framework Core is a modern object-database mapper for .NET. It supports LINQ queries, change tracking, updates, and schema migrations.'
        : `Entity Framework Core ${suffix.slice(1)} provider and tools.`,
    authors: MS,
    downloads: suffix === '' ? 1_120_000_000 : 640_000_000,
    license: 'MIT',
    projectUrl: 'https://docs.microsoft.com/ef/core/',
    verified: true,
    tags: 'Entity Framework Core entity-framework-core EF Data O/RM EntityFrameworkCore',
    dependencies: {
      'net8.0': suffix ? [['Microsoft.EntityFrameworkCore', '8.0.21']] : [],
      'net9.0': [],
      'net10.0': [],
    },
  })),
  {
    id: 'Microsoft.AspNetCore.OpenApi',
    versions: ['8.0.21', '9.0.10', '10.0.4'],
    description:
      'Provides APIs for annotating route handler endpoints in ASP.NET Core with OpenAPI annotations.',
    authors: MS,
    downloads: 210_000_000,
    license: 'MIT',
    verified: true,
    tags: 'aspnetcore openapi',
    dependencies: { 'net9.0': [['Microsoft.OpenApi', '1.6.17']] },
  },
  {
    id: 'Swashbuckle.AspNetCore',
    versions: ['6.9.0', '9.0.6', '10.1.0'],
    description: 'Swagger tools for documenting APIs built on ASP.NET Core',
    authors: 'domaindrivendev',
    downloads: 720_000_000,
    license: 'MIT',
    tags: 'swagger documentation discovery help webapi aspnet aspnetcore',
    dependencies: {
      'net8.0': [['Swashbuckle.AspNetCore.SwaggerGen', '10.1.0']],
      'net9.0': [['Swashbuckle.AspNetCore.SwaggerGen', '10.1.0']],
    },
  },
  {
    id: 'Newtonsoft.Json',
    versions: ['12.0.3', '13.0.1', '13.0.3', '13.0.4'],
    description: 'Json.NET is a popular high-performance JSON framework for .NET',
    authors: 'James Newton-King',
    downloads: 6_200_000_000,
    license: 'MIT',
    projectUrl: 'https://www.newtonsoft.com/json',
    verified: true,
    tags: 'json',
    dependencies: { net45: [], 'net6.0': [], 'netstandard2.0': [] },
    vulnerable: {
      '12.0.3': [{ severity: 2, advisoryUrl: 'https://github.com/advisories/GHSA-5crp-9r3c-p9vr' }],
    },
  },
  {
    id: 'WindowsAzure.Storage',
    versions: ['9.3.2', '9.3.3'],
    description: 'This client library enables working with the Microsoft Azure storage services.',
    authors: MS,
    downloads: 180_000_000,
    license: 'Apache-2.0',
    verified: true,
    tags: 'Microsoft Azure Storage Table Blob File Queue',
    dependencies: {
      net45: [['Newtonsoft.Json', '10.0.2']],
      'netstandard1.3': [['Newtonsoft.Json', '10.0.2']],
    },
    deprecated: {
      '*': {
        reasons: ['Legacy'],
        message:
          'Please use Azure.Storage.Blobs, Azure.Storage.Queues or Azure.Data.Tables instead.',
        alternateId: 'Azure.Storage.Blobs',
        alternateRange: '*',
      },
    },
  },
  {
    id: 'Azure.Storage.Blobs',
    versions: ['12.24.0', '12.25.1', '12.26.0'],
    description: 'Azure Storage Blobs client library for .NET.',
    authors: MS,
    downloads: 520_000_000,
    license: 'MIT',
    verified: true,
    tags: 'Microsoft Azure Storage Blobs Blob',
    dependencies: {
      'net8.0': [['Azure.Core', '1.47.3']],
      'netstandard2.0': [['Azure.Core', '1.47.3']],
    },
  },
  {
    id: 'Polly',
    versions: ['7.2.4', '8.4.2', '8.6.4'],
    description: 'Polly is a .NET resilience and transient-fault-handling library.',
    authors: 'Michael Wolfenden, App vNext',
    downloads: 690_000_000,
    license: 'BSD-3-Clause',
    projectUrl: 'https://github.com/App-vNext/Polly',
    verified: true,
    tags: 'Polly Retry CircuitBreaker Resilience Timeout',
    dependencies: {
      'net8.0': [['Polly.Core', '8.6.4']],
      net462: [['Polly.Core', '8.6.4']],
      'netstandard2.0': [['Polly.Core', '8.6.4']],
    },
  },
  {
    id: 'Humanizer.Core',
    versions: ['2.14.1', '3.0.1'],
    description:
      'Humanizer meets all your .NET needs for manipulating and displaying strings, enums, dates, times, timespans, numbers and quantities',
    authors: 'Mehdi Khalili, Claire Novotny',
    downloads: 730_000_000,
    license: 'MIT',
    tags: 'humanizer strings dates',
    dependencies: { 'netstandard2.0': [] },
  },
  {
    id: 'NodaTime',
    versions: ['3.1.12', '3.2.2'],
    description:
      'Noda Time is a date and time API acting as an alternative to the built-in DateTime/DateTimeOffset etc types in .NET.',
    authors: 'Jon Skeet',
    downloads: 140_000_000,
    license: 'Apache-2.0',
    tags: 'date time timezone calendar nodatime',
    dependencies: { 'net8.0': [], 'netstandard2.0': [] },
  },
  {
    id: 'coverlet.collector',
    versions: ['6.0.2', '6.0.4'],
    description:
      'Coverlet is a cross platform code coverage library for .NET, with support for line, branch and method coverage.',
    authors: 'tonerdo',
    downloads: 520_000_000,
    license: 'MIT',
    tags: 'coverage testing unit-test lcov opencover quality',
    dependencies: { 'netstandard2.0': [] },
  },
  {
    id: 'FluentAssertions',
    versions: ['6.12.2', '7.2.0', '8.8.0'],
    description:
      'A very extensive set of extension methods that allow you to more naturally specify the expected outcome of a TDD or BDD-style unit tests.',
    authors: 'Dennis Doomen, Jonas Nyrup',
    downloads: 560_000_000,
    license: 'Apache-2.0',
    tags: 'MSTest xUnit NUnit TDD BDD Fluent',
    dependencies: { 'net6.0': [], net47: [], 'netstandard2.0': [] },
  },
  {
    id: 'Microsoft.NET.Test.Sdk',
    versions: ['17.12.0', '17.14.1', '18.0.1'],
    description: 'The MSbuild targets and properties for building .NET test projects.',
    authors: MS,
    downloads: 1_050_000_000,
    license: 'MIT',
    verified: true,
    tags: 'vstest visual-studio unittest testplatform mstest microsoft test testing',
    dependencies: { 'net8.0': [['Microsoft.TestPlatform.TestHost', '18.0.1']], net462: [] },
  },
  {
    id: 'xunit',
    versions: ['2.8.1', '2.9.2', '2.9.3'],
    description:
      'xUnit.net is a developer testing framework, built to support Test Driven Development.',
    authors: 'jnewkirk, bradwilson',
    downloads: 750_000_000,
    license: 'Apache-2.0',
    verified: true,
    tags: 'unit testing test xunit',
    dependencies: {
      'net6.0': [['xunit.core', '2.9.3']],
      'netstandard1.1': [['xunit.core', '2.9.3']],
    },
  },
  {
    id: 'xunit.runner.visualstudio',
    versions: ['2.8.2', '3.0.2', '3.1.5'],
    description: 'Visual Studio 2022+ Test Explorer runner for the xUnit.net framework.',
    authors: 'jnewkirk, bradwilson',
    downloads: 690_000_000,
    license: 'Apache-2.0',
    verified: true,
    tags: 'xunit runner visualstudio',
    dependencies: { 'net8.0': [], net472: [] },
  },
  {
    id: 'FsUnit.xUnit',
    versions: ['6.0.1', '7.1.1'],
    description: 'FsUnit is a set of libraries that makes unit-testing with F# more enjoyable.',
    authors: 'Ray Vernagus, Daniel Mohl, Sergey Tihon',
    downloads: 9_800_000,
    license: 'MIT',
    tags: 'F# fsharp xunit unit testing',
    dependencies: { 'net8.0': [['xunit.assert', '2.9.3']] },
  },
  {
    id: 'Microsoft.Extensions.Logging.Abstractions',
    versions: ['8.0.2', '8.0.3', '9.0.10', '10.0.4'],
    description: 'Logging abstractions for Microsoft.Extensions.Logging.',
    authors: MS,
    downloads: 2_400_000_000,
    license: 'MIT',
    verified: true,
    tags: 'logging abstractions',
    dependencies: { 'net8.0': [], net462: [], 'netstandard2.0': [] },
  },
  {
    id: 'Contoso.Pricing.Client',
    versions: ['1.4.0', '1.5.0', '2.0.0-rc.1'],
    description: 'Client of the Contoso pricing service (internal feed).',
    authors: 'Contoso Platform Team',
    downloads: 3_412,
    license: 'LicenseRef-Contoso',
    tags: 'contoso pricing internal',
    source: INTERNAL,
    dependencies: { 'net8.0': [['Polly', '8.4.2']] },
  },
  {
    // Retargeting (issue #36, demoRetarget.ts): 3.2.0 has .NET Framework assets only.
    id: 'Contoso.Reporting',
    versions: ['3.1.0', '3.2.0', '4.0.0'],
    description: 'Report rendering of the Contoso back office (internal feed).',
    authors: 'Contoso Platform Team',
    downloads: 1_208,
    license: 'LicenseRef-Contoso',
    tags: 'contoso reporting pdf internal',
    source: INTERNAL,
    dependencies: { 'net8.0': [], net48: [] },
    frameworksOf: { '3.1.0': ['net48'], '3.2.0': ['net48'] },
  },
];

const byId = new Map(CATALOGUE.map((p) => [p.id.toLowerCase(), p]));

/* ── Versions ─────────────────────────────────────────────────────────── */

const isPrerelease = (version: string) => version.includes('-');

/** Numeric parts, then a prerelease sorts before its release (SemVer, simplified). */
function compare(a: string, b: string): number {
  const [coreA, preA] = a.split(/-(.*)/s);
  const [coreB, preB] = b.split(/-(.*)/s);
  const partsA = coreA.split('.').map(Number);
  const partsB = coreB.split('.').map(Number);
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
    const d = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (d) return d;
  }
  if (preA && !preB) return -1;
  if (!preA && preB) return 1;
  return (preA ?? '').localeCompare(preB ?? '');
}

/** Target framework compatibility (simplified: .NET with .NET and .NET Standard 2.x, .NET
 * Framework with .NET Framework and .NET Standard 2.0 from 4.6.1). */
function frameworkOrder(framework: string): { family: string; version: number } {
  const net = /^net(\d+)\.(\d+)$/.exec(framework);
  if (net) return { family: 'net', version: Number(net[1]) * 10 + Number(net[2]) };
  const standard = /^netstandard(\d)\.(\d)$/.exec(framework);
  if (standard)
    return { family: 'standard', version: Number(standard[1]) * 10 + Number(standard[2]) };
  const fx = /^net(\d)(\d)(\d)?$/.exec(framework);
  if (fx)
    return { family: 'fx', version: Number(fx[1]) * 100 + Number(fx[2]) * 10 + Number(fx[3] ?? 0) };
  return { family: 'other', version: 0 };
}

function compatible(project: string, group: string): boolean {
  const p = frameworkOrder(project);
  const g = frameworkOrder(group);
  if (p.family === g.family) return g.version <= p.version;
  if (g.family === 'standard')
    return p.family === 'net'
      ? true
      : p.family === 'fx'
        ? g.version <= 20 && p.version >= 461
        : false;
  return false;
}

function nearest(project: string, groups: string[]): string | undefined {
  return groups
    .filter((g) => compatible(project, g))
    .sort((a, b) => {
      const fa = frameworkOrder(a);
      const fb = frameworkOrder(b);
      // Same family first, then the highest version.
      const sameA = fa.family === frameworkOrder(project).family ? 1 : 0;
      const sameB = fb.family === frameworkOrder(project).family ? 1 : 0;
      return sameB - sameA || fb.version - fa.version;
    })[0];
}

/* ── Sources ──────────────────────────────────────────────────────────── */

const SOURCES = (root: string): NugetSources => ({
  sources: [
    {
      name: NUGET_ORG,
      url: 'https://api.nuget.org/v3/index.json',
      enabled: true,
      local: false,
      hasCredentials: false,
    },
    {
      name: INTERNAL,
      url: 'https://pkgs.dev.azure.com/contoso/_packaging/internal/nuget/v3/index.json',
      enabled: true,
      local: false,
      hasCredentials: true,
    },
    {
      name: 'offline',
      url: '/home/demo/packages-offline',
      enabled: false,
      local: true,
      hasCredentials: false,
    },
  ],
  configFiles: [`${root}/nuget.config`, '/home/demo/.nuget/NuGet/NuGet.Config'],
  globalPackagesFolder: '/home/demo/.nuget/packages/',
  repositoryPath: `${root}/packages`,
});

const inSources = (pkg: DemoPackage, sources?: string[]) =>
  !sources?.length || sources.includes(pkg.source ?? NUGET_ORG);

/* ── Projects ─────────────────────────────────────────────────────────── */

/** Installed packages of the demo projects, by workspace root then relative project path. */
const projects = new Map<string, Map<string, NugetProject>>();

/** Packages the demo adds to its projects, so that every tab of the manager has something. */
const SEEDS: Record<string, Record<string, NugetInstalled[]>> = {
  '/demo/contoso-shop': {
    'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj': [
      { id: 'Newtonsoft.Json', version: '12.0.3', central: true },
    ],
    'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj': [
      { id: 'WindowsAzure.Storage', version: '9.3.3', central: true },
      { id: 'Contoso.Reporting', version: '3.2.0', central: true },
    ],
    'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj': [
      { id: 'Serilog', version: '4.2.0', override: true },
    ],
  },
};

const CENTRAL_ROOTS = new Set(['/demo/contoso-shop']);

function rootOf(solutionPath: string): string {
  return solutionPath.split('/').slice(0, -1).join('/');
}

const relativeTo = (root: string, path: string) =>
  path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;

/** The simulated project (from its demo evaluation, plus the seeds), created on first use. */
function projectOf(root: string, relative: string): NugetProject {
  let known = projects.get(root);
  if (!known) projects.set(root, (known = new Map()));
  const existing = known.get(relative);
  if (existing) return existing;
  const evaluation = demoEvaluationOf(root, relative);
  const central = CENTRAL_ROOTS.has(root);
  const packages: NugetInstalled[] = (evaluation?.packageReferences ?? []).map((p) => ({
    id: p.name,
    version: p.version,
    central: central && !p.implicit,
    implicit: p.implicit || undefined,
    file: central && !p.implicit ? `${root}/Directory.Packages.props` : `${root}/${relative}`,
  }));
  for (const seed of SEEDS[root]?.[relative] ?? [])
    packages.push({
      ...seed,
      file: seed.central ? `${root}/Directory.Packages.props` : `${root}/${relative}`,
    });
  packages.sort((a, b) => a.id.localeCompare(b.id));
  const project: NugetProject = {
    path: `${root}/${relative}`,
    style: central ? 'central' : 'packageReference',
    targetFrameworks: evaluation?.targetFrameworks ?? ['net9.0'],
    packages,
    centralFile: central ? `${root}/Directory.Packages.props` : undefined,
  };
  known.set(relative, project);
  syncEvaluation(root, relative, project);
  return project;
}

/** The explorer's Dependencies follow the simulated edits. */
function syncEvaluation(root: string, relative: string, project: NugetProject) {
  patchDemoEvaluation(root, relative, {
    packageReferences: project.packages.map((p) => ({
      name: p.id,
      version: p.version,
      central: !!p.central,
      implicit: !!p.implicit,
    })),
  });
}

// The seeds show in the explorer from the start.
for (const [root, seeded] of Object.entries(SEEDS))
  for (const relative of Object.keys(seeded)) projectOf(root, relative);

function edit(root: string, operations: NugetOperation[]): NugetEditResult {
  const notes: NugetNote[] = [];
  const written = new Set<string>();
  const restore = new Set<string>();
  for (const operation of operations) {
    const relative = relativeTo(root, operation.project);
    const project = projectOf(root, relative);
    const index = project.packages.findIndex(
      (p) => p.id.toLowerCase() === operation.id.toLowerCase(),
    );
    const current = index >= 0 ? project.packages[index] : undefined;
    const note = (code: NugetNote['code'], detail?: string) =>
      notes.push({ project: operation.project, id: operation.id, code, detail });
    if (operation.action === 'uninstall') {
      if (!current) {
        note('not-installed');
        continue;
      }
      project.packages.splice(index, 1);
      written.add(project.path);
    } else {
      const version = operation.version!;
      if (current?.version === version) {
        note('already-installed', version);
        continue;
      }
      const central = project.style === 'central' && !current?.override;
      if (central) {
        written.add(project.centralFile!);
        // One version for every project of the solution.
        for (const other of projects.get(root)?.values() ?? [])
          for (const p of other.packages)
            if (
              p.central &&
              p.id.toLowerCase() === operation.id.toLowerCase() &&
              other !== project
            ) {
              p.version = version;
              syncEvaluation(root, relativeTo(root, other.path), other);
            }
        if (current) note('central-shared', project.centralFile);
      }
      const pkg = byId.get(operation.id.toLowerCase());
      const entry: NugetInstalled = {
        id: pkg?.id ?? operation.id,
        version,
        central: central || undefined,
        override: current?.override,
        file: central ? project.centralFile : project.path,
      };
      if (current) project.packages[index] = entry;
      else project.packages.push(entry);
      project.packages.sort((a, b) => a.id.localeCompare(b.id));
      if (!central || !current) written.add(project.path);
    }
    restore.add(project.path);
    syncEvaluation(root, relative, project);
  }
  return { written: [...written], restore: [...restore], notes };
}

/* ── Metadata and details ─────────────────────────────────────────────── */

/** Dependency groups of a version (`frameworksOf` first, else the package's groups). */
const groupsOf = (pkg: DemoPackage, version: string) =>
  pkg.frameworksOf?.[version] ?? Object.keys(pkg.dependencies ?? {});

/** A version fits a framework when one of its groups does (none declared: it may fit). */
const fits = (pkg: DemoPackage, version: string, framework: string) => {
  const groups = groupsOf(pkg, version);
  return !groups.length || !!nearest(framework, groups);
};

function metadata(
  pkg: DemoPackage,
  asked: string[] = [],
  frameworks: string[] = [],
): NugetPackageMetadata {
  const versions = [...pkg.versions].sort(compare).reverse();
  return {
    id: pkg.id,
    versions,
    latestStable: versions.find((v) => !isPrerelease(v)),
    latest: versions[0],
    source: pkg.source ?? NUGET_ORG,
    states: asked
      .filter((v) => pkg.versions.includes(v))
      .map((version) => ({
        version,
        deprecation: pkg.deprecated?.[version] ?? pkg.deprecated?.['*'],
        vulnerabilities: pkg.vulnerable?.[version] ?? [],
      })),
    frameworks: frameworks.length
      ? frameworks.map((targetFramework) => {
          const usable = versions.filter((v) => fits(pkg, v, targetFramework));
          return {
            targetFramework,
            latestStable: usable.find((v) => !isPrerelease(v)),
            latest: usable[0],
          };
        })
      : undefined,
  };
}

function details(pkg: DemoPackage, version: string, frameworks: string[]): NugetDetails {
  const groups = groupsOf(pkg, version);
  return {
    id: pkg.id,
    version,
    description: pkg.description,
    authors: pkg.authors,
    owners: pkg.verified ? pkg.authors.split(',')[0] : undefined,
    license: pkg.license.startsWith('LicenseRef') ? undefined : pkg.license,
    licenseUrl: pkg.license.startsWith('LicenseRef')
      ? undefined
      : `https://licenses.nuget.org/${pkg.license}`,
    projectUrl: pkg.projectUrl,
    packageUrl: pkg.source ? undefined : `https://www.nuget.org/packages/${pkg.id}/${version}`,
    requireLicenseAcceptance: false,
    published: `2026-${String(1 + (pkg.versions.indexOf(version) % 10)).padStart(2, '0')}-14`,
    downloads: pkg.downloads,
    tags: pkg.tags,
    dependencyGroups: groupsOf(pkg, version).map((targetFramework) => ({
      targetFramework,
      dependencies: (pkg.dependencies?.[targetFramework] ?? []).map(([id, range]) => ({
        id,
        range,
      })),
    })),
    deprecation: pkg.deprecated?.[version] ?? pkg.deprecated?.['*'],
    vulnerabilities: pkg.vulnerable?.[version] ?? [],
    compatibility: frameworks.map((framework) => {
      const found = nearest(framework, groups);
      return groups.length
        ? { targetFramework: framework, compatible: !!found, nearest: found }
        : { targetFramework: framework };
    }),
    source: pkg.source ?? NUGET_ORG,
  };
}

/* ── Restore ──────────────────────────────────────────────────────────── */

const out = (text: string, level?: string): OutputEntry => (level ? { text, level } : { text });

/* ── Calls ────────────────────────────────────────────────────────────── */

const cancelled = new Set<number>();
let lastRequest = 0;

type Params<M extends NugetMethod> = NugetMethods[M]['params'];
type Result<M extends NugetMethod> = NugetMethods[M]['result'];

async function call<M extends NugetMethod>(
  solutionPath: string,
  method: M,
  raw: Params<M>,
): Promise<Result<M>> {
  const request = ++lastRequest;
  const root = rootOf(solutionPath);
  switch (method) {
    case 'nuget/sources':
      await sleep(80);
      return SOURCES(root) as Result<M>;
    case 'nuget/search': {
      const params = raw as Params<'nuget/search'>;
      await sleep(260);
      if (cancelled.delete(request)) throw { code: 'cancelled', subject: method };
      const query = params.query.trim().toLowerCase();
      const words = query.split(/\s+/).filter(Boolean);
      const found = CATALOGUE.filter(
        (p) =>
          inSources(p, params.sources) &&
          words.every((w) => `${p.id} ${p.tags} ${p.description}`.toLowerCase().includes(w)),
      )
        .map((p) => {
          const versions = [...p.versions].sort(compare).reverse();
          const version = params.prerelease ? versions[0] : versions.find((v) => !isPrerelease(v));
          return { p, version };
        })
        .filter((x): x is { p: DemoPackage; version: string } => !!x.version)
        // Exact id first, then by downloads (as nuget.org's relevance, roughly).
        .sort(
          (a, b) =>
            Number(b.p.id.toLowerCase() === query) - Number(a.p.id.toLowerCase() === query) ||
            b.p.downloads - a.p.downloads,
        );
      const skip = params.skip ?? 0;
      const take = params.take ?? 25;
      const packages: NugetSearchPackage[] = found
        .slice(skip, skip + take)
        .map(({ p, version }) => ({
          id: p.id,
          version,
          description: p.description,
          authors: p.authors,
          downloads: p.downloads,
          verified: !!p.verified,
          source: p.source ?? NUGET_ORG,
        }));
      return { packages, hasMore: found.length > skip + take, errors: [] } as Result<M>;
    }
    case 'nuget/metadata': {
      const params = raw as Params<'nuget/metadata'>;
      await sleep(300);
      return {
        packages: params.packages.map(({ id, versions }) => {
          const pkg = byId.get(id.toLowerCase());
          return pkg
            ? metadata(pkg, versions, params.targetFrameworks)
            : { id, versions: [], states: [], error: 'not-found' };
        }),
      } as Result<M>;
    }
    case 'nuget/details': {
      const params = raw as Params<'nuget/details'>;
      await sleep(180);
      const pkg = byId.get(params.id.toLowerCase());
      if (!pkg)
        throw {
          code: 'dotnet-host-failed',
          subject: method,
          detail: `package not found: ${params.id}`,
        };
      return details(pkg, params.version, params.targetFrameworks ?? []) as Result<M>;
    }
    case 'nuget/projects': {
      const params = raw as Params<'nuget/projects'>;
      await sleep(400);
      return {
        projects: params.projects.map((path) =>
          structuredClone(projectOf(root, relativeTo(root, path))),
        ),
      } as Result<M>;
    }
    case 'nuget/edit': {
      const params = raw as Params<'nuget/edit'>;
      await sleep(500);
      return edit(root, params.operations) as Result<M>;
    }
    default:
      return {} as Result<M>;
  }
}

export const demoNuget = {
  call,
  /** The latest search is the one cancelled (the demo answers in order). */
  cancel(requestId: number) {
    void requestId;
    cancelled.add(lastRequest);
  },
  async restore(
    tabId: string,
    solutionPath: string,
    kind: NugetRestoreKind,
    paths: string[],
  ): Promise<string> {
    await sleep(60);
    const root = rootOf(solutionPath);
    const targets =
      kind === 'dotnet' && solutionPath.endsWith('.sln')
        ? [...(projects.get(root)?.keys() ?? [])]
        : paths;
    const lines = targets.map((p, i) =>
      out(`  Restored ${root}/${relativeTo(root, p)} (in ${180 + i * 37} ms).`),
    );
    const vulnerable = [...(projects.get(root)?.values() ?? [])].flatMap((project) =>
      project.packages
        .filter((p) => byId.get(p.id.toLowerCase())?.vulnerable?.[p.version ?? ''])
        .map((p) =>
          out(
            `${project.path} : warning NU1903: Package '${p.id}' ${p.version} has a known high severity vulnerability, https://github.com/advisories/GHSA-5crp-9r3c-p9vr`,
            'WARN',
          ),
        ),
    );
    return demoSimulatedRun(
      tabId,
      {
        program: 'dotnet',
        args: ['restore', solutionPath, '-nologo'],
        cwd: root,
        profile: 'dotnet-build',
      },
      [
        { lines: [out('  Determining projects to restore...')], wait: 700 },
        { lines: [...lines, ...vulnerable], wait: 200 },
        { lines: [out(''), out('Restore succeeded.', 'INFO')] },
      ],
      0,
    );
  },
};

/** For the simulated retargeting (demoRetarget.ts, issue #36). */
export { byId as demoPackages, compare as compareDemoVersions, projectOf as demoNugetProject };

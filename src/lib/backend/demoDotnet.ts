/*
 * Demo engine: simulated .NET workspace host. Plausible MSBuild evaluations of the demo
 * projects (fictitious solutions, real package names), returned after a delay so that the
 * explorer shows its two stages (projects at once, dependencies a moment later).
 */
import type {
  DotnetEvaluation,
  DotnetStatus,
  EvaluatedPackage,
  EvaluatedProject,
  MsbuildInfo,
} from '../types';
import { GENERATED_ROOT } from './demoGenerated';
import { NETFX_ROOT, netfxEvaluations } from './demoNetfxData';

const MSBUILD: MsbuildInfo = {
  version: '17.14.28',
  sdkVersion: '9.0.306',
  path: '/usr/share/dotnet/sdk/9.0.306',
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Package list: `[name, version]`, versions from `Directory.Packages.props` (central). */
const packages = (...list: [string, string][]): EvaluatedPackage[] =>
  list.map(([name, version]) => ({ name, version, central: true, implicit: false }));

const project = (
  path: string,
  values: Partial<EvaluatedProject> & { targetFrameworks: string[] },
): EvaluatedProject => {
  const name = path
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/, '');
  const single = values.targetFrameworks.length === 1 ? values.targetFrameworks[0] : undefined;
  return {
    path,
    sdk: 'Microsoft.NET.Sdk',
    targetFramework: single,
    outputType: 'Library',
    assemblyName: name,
    rootNamespace: name,
    langVersion: 'latest',
    nullable: 'enable',
    packageReferences: [],
    projectReferences: [],
    items: single ? { compile: 12, none: 2, content: 0 } : undefined,
    imports: ['Directory.Build.props', 'Directory.Packages.props'],
    durationMs: 40,
    cached: false,
    ...values,
  };
};

/** Evaluated projects of the demo workspaces, by workspace root then project path. */
const EVALUATIONS: Record<string, Record<string, EvaluatedProject>> = {
  '/demo/contoso-shop': Object.fromEntries(
    [
      project('src/Contoso.Shop.Api/Contoso.Shop.Api.csproj', {
        sdk: 'Microsoft.NET.Sdk.Web',
        // Multi-targeted (issue #73: the framework selector of the title bar), evaluated for
        // its first framework as the workspace host does.
        targetFrameworks: ['net9.0', 'net8.0'],
        targetFramework: 'net9.0',
        outputType: 'Exe',
        packageReferences: packages(
          ['Microsoft.AspNetCore.OpenApi', '9.0.10'],
          ['Microsoft.EntityFrameworkCore.Design', '9.0.10'],
          ['Serilog.AspNetCore', '9.0.0'],
          ['Serilog.Sinks.Console', '6.0.0'],
          ['Swashbuckle.AspNetCore', '9.0.6'],
        ),
        projectReferences: [
          '../Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
          '../Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj',
        ],
        items: { compile: 18, none: 1, content: 3 },
      }),
      project('src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj', {
        targetFrameworks: ['net9.0'],
      }),
      project('src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj', {
        targetFrameworks: ['net9.0'],
        packageReferences: packages(
          ['Dapper', '2.1.66'],
          ['Microsoft.EntityFrameworkCore', '9.0.10'],
          ['Microsoft.EntityFrameworkCore.SqlServer', '9.0.10'],
          ['Serilog', '4.3.0'],
        ),
        projectReferences: ['../Contoso.Shop.Domain/Contoso.Shop.Domain.csproj'],
      }),
      project('src/Contoso.Shop.AppHost/Contoso.Shop.AppHost.csproj', {
        sdk: 'Aspire.AppHost.Sdk/9.5.1',
        targetFrameworks: ['net9.0'],
        outputType: 'Exe',
        packageReferences: packages(
          ['Aspire.Hosting.NodeJs', '9.5.1'],
          ['Aspire.Hosting.Redis', '9.5.1'],
          ['Aspire.Hosting.SqlServer', '9.5.1'],
        ),
        projectReferences: ['../Contoso.Shop.Api/Contoso.Shop.Api.csproj'],
        items: { compile: 1, none: 1, content: 2 },
      }),
      project('tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj', {
        targetFrameworks: ['net9.0'],
        packageReferences: packages(
          ['coverlet.collector', '6.0.4'],
          ['FluentAssertions', '7.2.0'],
          ['Microsoft.NET.Test.Sdk', '17.14.1'],
          ['xunit', '2.9.3'],
          ['xunit.runner.visualstudio', '3.1.5'],
        ),
        projectReferences: [
          '../../src/Contoso.Shop.Api/Contoso.Shop.Api.csproj',
          '../../src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
        ],
      }),
    ].map((p) => [p.path, p]),
  ),
  '/demo/fabrikam-logging': Object.fromEntries(
    [
      project('src/Fabrikam.Logging/Fabrikam.Logging.csproj', {
        targetFrameworks: ['net8.0', 'netstandard2.0'],
        packageReferences: [
          ...packages(['Microsoft.Extensions.Logging.Abstractions', '8.0.3']),
          { name: 'NETStandard.Library', version: '2.0.3', central: false, implicit: true },
        ],
      }),
      project('tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj', {
        targetFrameworks: ['net8.0'],
        packageReferences: packages(
          ['FsUnit.xUnit', '7.1.1'],
          ['Microsoft.NET.Test.Sdk', '17.14.1'],
          ['xunit', '2.9.3'],
        ),
        projectReferences: ['../../src/Fabrikam.Logging/Fabrikam.Logging.csproj'],
      }),
    ].map((p) => [p.path, p]),
  ),
  [NETFX_ROOT]: netfxEvaluations(),
};

/** Tabs whose simulated host is "running". */
const running = new Set<string>();

export async function demoDotnetStatus(tabId: string): Promise<DotnetStatus> {
  return {
    sdkFound: true,
    dotnetPath: '/usr/share/dotnet/dotnet',
    sdks: ['8.0.415', MSBUILD.sdkVersion],
    hostAvailable: true,
    hostRunning: running.has(tabId),
    msbuild: running.has(tabId) ? structuredClone(MSBUILD) : null,
  };
}

export async function demoEvaluateProjects(
  tabId: string,
  solutionPath: string,
  projectPaths: string[],
): Promise<DotnetEvaluation> {
  const root = solutionPath.split('/').slice(0, -1).join('/');
  // A cold host takes a moment, then each project a few tens of milliseconds.
  await sleep((running.has(tabId) ? 150 : 900) + 60 * projectPaths.length);
  running.add(tabId);
  const known = EVALUATIONS[root] ?? {};
  return {
    projects: projectPaths.map((path) =>
      known[path]
        ? structuredClone(known[path])
        : root === GENERATED_ROOT
          ? project(path, { targetFrameworks: ['net9.0'] })
          : {
              path,
              error: 'project not found',
              targetFrameworks: [],
              packageReferences: [],
              projectReferences: [],
              imports: [],
              durationMs: 0,
              cached: false,
            },
    ),
    msbuild: structuredClone(MSBUILD),
    durationMs: 60 * projectPaths.length,
  };
}

export async function demoDotnetStop(tabId: string): Promise<void> {
  running.delete(tabId);
}

/** The simulated evaluation of a project, for its properties window (demoProjects.ts). */
export function demoEvaluationOf(root: string, path: string): EvaluatedProject | undefined {
  return (
    EVALUATIONS[root]?.[path] ??
    (root === GENERATED_ROOT ? project(path, { targetFrameworks: ['net9.0'] }) : undefined)
  );
}

/** A project changed by the demo (properties saved, new project): its next evaluations follow. */
export function patchDemoEvaluation(root: string, path: string, patch: Partial<EvaluatedProject>) {
  const projects = (EVALUATIONS[root] ??= {});
  const current = projects[path] ?? project(path, { targetFrameworks: ['net9.0'] });
  projects[path] = { ...current, ...patch };
}

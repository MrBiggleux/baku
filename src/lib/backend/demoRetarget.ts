/*
 * Demo engine: simulated retargeting of a solution (issue #36). The frameworks are read from
 * the demo project files (demoProjects.ts, with where each one is defined), the packages are
 * those of the simulated NuGet projects (demoNuget.ts) against the new frameworks, with the
 * host's rules simplified: assets of the same family, .NET Standard, the .NET Framework
 * fallback of the SDK (NU1701). In Contoso.Shop, the internal Contoso.Reporting 3.2.0 has
 * .NET Framework assets only (4.0.0 adds net8.0) and the EF Core / ASP.NET Core packages follow
 * .NET's version. Applying writes the demo files as the host would.
 */
import type { NugetOperation } from '../nuget/types';
import type {
  CheckedPackage,
  CheckedProject,
  FrameworkCheckParams,
  FrameworksFacts,
  ProjectFrameworks,
  RetargetRequest,
  RetargetResult,
} from '../retarget/types';
import type { PropertyChange } from '../types';
import { compareDemoVersions, demoNugetProject, demoNuget, demoPackages } from './demoNuget';
import { demoProjectProperties, demoSetProjectProperties } from './demoProjects';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const rootOf = (solutionPath: string) => solutionPath.split('/').slice(0, -1).join('/');

/** Asset folders of the versions that differ from the catalogue's (its latest version). */
const VERSION_GROUPS: Record<string, Record<string, string[]>> = {
  'contoso.reporting': { '3.1.0': ['net48'], '3.2.0': ['net48'] },
};

const PLATFORM =
  /^(Microsoft\.(Extensions\.|AspNetCore\.|EntityFrameworkCore)|System\.Text\.Json)/i;

/** Family and comparable version of a framework (as src/lib/retarget/preview.ts, simplified). */
function parse(framework: string): { family: string; version: number } {
  const net = /^net(\d+)\.(\d+)/.exec(framework);
  if (net) return { family: 'net', version: Number(net[1]) + Number(net[2]) / 10 };
  const standard = /^netstandard(\d)\.(\d)$/.exec(framework);
  if (standard)
    return { family: 'standard', version: Number(standard[1]) + Number(standard[2]) / 10 };
  const fx = /^net(\d)(\d)(\d)?$/.exec(framework);
  if (fx)
    return {
      family: 'fx',
      version: Number(fx[1]) + Number(fx[2]) / 10 + Number(fx[3] ?? 0) / 100,
    };
  return { family: 'other', version: 0 };
}

function compatible(target: string, group: string): boolean {
  const t = parse(target);
  const g = parse(group);
  if (t.family === g.family) return g.version <= t.version;
  if (g.family === 'standard')
    return t.family === 'net' || (t.family === 'fx' && g.version <= 2 && t.version >= 4.61);
  return false;
}

function assess(target: string, groups: string[]): 'compatible' | 'fallback' | 'incompatible' {
  if (!groups.length || groups.some((g) => compatible(target, g))) return 'compatible';
  const t = parse(target);
  const fallback = (t.family === 'net' || t.family === 'standard') && t.version >= 2;
  return fallback && groups.some((g) => compatible('net481', g)) ? 'fallback' : 'incompatible';
}

const groupsOf = (id: string, version: string) =>
  VERSION_GROUPS[id.toLowerCase()]?.[version] ??
  Object.keys(demoPackages.get(id.toLowerCase())?.dependencies ?? {});

const netMajor = (frameworks: string[]) =>
  Math.max(
    0,
    ...frameworks
      .map(parse)
      .filter((f) => f.family === 'net' && f.version >= 5)
      .map((f) => Math.floor(f.version)),
  );

async function frameworks(solutionPath: string, projects: string[]): Promise<FrameworksFacts> {
  const facts = await Promise.all(
    projects.map(async (path): Promise<ProjectFrameworks> => {
      try {
        const props = await demoProjectProperties(solutionPath, path);
        const property = (name: string) => props.properties.find((p) => p.name === name);
        const multi = property('TargetFrameworks');
        const name = multi?.value ? 'TargetFrameworks' : 'TargetFramework';
        const tf = property(name);
        const defined = tf?.origin.kind === 'project' || tf?.origin.kind === 'import';
        const lang = property('LangVersion');
        return {
          path,
          sdkStyle: props.sdkStyle,
          property: name,
          frameworks: (tf?.value ?? '').split(';').filter(Boolean),
          definition: defined
            ? {
                property: name,
                file: tf.origin.file!,
                line: tf.origin.line,
                raw: tf.raw ?? tf.value ?? '',
              }
            : undefined,
          problem: defined ? undefined : 'not-defined',
          langVersion: lang?.value,
          langVersionExplicit: lang?.origin.kind === 'project' || lang?.origin.kind === 'import',
          nullable: property('Nullable')?.value,
        };
      } catch {
        return {
          path,
          sdkStyle: false,
          property: '',
          frameworks: [],
          langVersionExplicit: false,
          error: 'not-found',
        };
      }
    }),
  );
  return { projects: facts, durationMs: 40 * projects.length };
}

async function check(
  solutionPath: string,
  params: FrameworkCheckParams,
): Promise<{ projects: CheckedProject[] }> {
  await sleep(500);
  const root = rootOf(solutionPath);
  return {
    projects: params.projects.map((asked) => {
      const project = demoNugetProject(root, asked.path);
      const packages = project.packages
        .filter((p) => !p.implicit && p.version)
        .map((p): CheckedPackage => {
          const version = p.version!;
          const groups = groupsOf(p.id, version);
          const results = asked.frameworks.map((f) => [f, assess(f, groups)] as const);
          const status = results.some(([, s]) => s === 'incompatible')
            ? 'incompatible'
            : results.some(([, s]) => s === 'fallback')
              ? 'fallback'
              : 'compatible';
          const newer = [...(demoPackages.get(p.id.toLowerCase())?.versions ?? [])]
            .filter((v) => !v.includes('-') && compareDemoVersions(v, version) > 0)
            .sort(compareDemoVersions)
            .reverse();
          const update =
            status === 'compatible'
              ? undefined
              : newer.find((v) =>
                  asked.frameworks.every((f) => assess(f, groupsOf(p.id, v)) === 'compatible'),
                );
          const [from, to] = [netMajor(asked.previous ?? []), netMajor(asked.frameworks)];
          const aligned =
            status === 'compatible' &&
            PLATFORM.test(p.id) &&
            from &&
            to > from &&
            version.startsWith(`${from}.`)
              ? newer.find((v) => v.startsWith(`${to}.`))
              : undefined;
          return {
            id: p.id,
            version,
            status,
            frameworks:
              status === 'compatible'
                ? undefined
                : results.filter(([, s]) => s !== 'compatible').map(([f]) => f),
            update,
            aligned,
            reinstall: false,
            central: !!p.central,
            file: p.file,
          };
        });
      return { path: asked.path, style: project.style, packages };
    }),
  };
}

async function apply(solutionPath: string, request: RetargetRequest): Promise<RetargetResult> {
  const root = rootOf(solutionPath);
  const facts = await frameworks(
    solutionPath,
    request.changes.map((c) => c.path),
  );
  const written = new Set<string>();
  const restore = new Set<string>();
  for (const change of request.changes) {
    const fact = facts.projects.find((p) => p.path === change.path);
    if (!fact?.definition)
      throw {
        code: 'dotnet-host-failed',
        subject: 'project/retarget',
        detail: `${change.path}: target framework not editable`,
      };
    const name = change.frameworks.length === 1 ? 'TargetFramework' : 'TargetFrameworks';
    const changes: PropertyChange[] = [
      { name, value: change.frameworks.join(';'), file: fact.definition.file },
    ];
    if (name !== fact.property)
      changes.push({ name: fact.property, value: null, file: fact.definition.file });
    const result = await demoSetProjectProperties(solutionPath, change.path, {
      changes,
      addReferences: [],
      removeReferences: [],
    });
    for (const file of result.written) written.add(file);
    restore.add(change.path);
  }
  if (request.packageUpdates?.length) {
    const operations: NugetOperation[] = request.packageUpdates.map((u) => ({
      project: `${root}/${u.project}`,
      action: 'update',
      id: u.id,
      version: u.version,
    }));
    const edit = await demoNuget.call(solutionPath, 'nuget/edit', { operations, solutionPath });
    for (const file of edit.written) written.add(file);
  }
  return { written: [...written], restore: [...restore], reinstall: [] };
}

export const demoRetarget = { frameworks, check, apply };

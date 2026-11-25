// Launch configurations of the debugger (issues #42, #67): the projects a tab can start (its
// startup project: executables, web and worker projects, legacy ASP.NET listed but not
// started), the program of a project (the `TargetPath` of its MSBuild evaluation, or
// `bin/<Configuration>/<tfm>/<AssemblyName>.dll`), and a launch profile of
// `Properties/launchSettings.json` turned into what the engine starts, as `dotnet run` does:
// `applicationUrl` becomes `ASPNETCORE_URLS`, the working directory is the project's folder.
// Pure functions, tested in debug.test.ts.
import { joinPath, parseArgs } from '../tasks';
import type {
  DebugConfig,
  EvaluatedProject,
  LaunchProfile,
  SolutionNode,
  Workspace,
} from '../types';
import { isEvaluable } from '../explorerTree';

/**
 * What a startup project is (issue #67): an ASP.NET Core application (`Microsoft.NET.Sdk.Web`:
 * MVC, Razor Pages, Blazor Server, Web API), a worker service (`Microsoft.NET.Sdk.Worker`), a
 * legacy ASP.NET application (.NET Framework, run by IIS Express), another executable (console,
 * desktop), a test project, or a project MSBuild has not evaluated (yet).
 */
export type StartupKind =
  | 'web'
  | 'worker'
  | 'legacy-web'
  // A Visual Studio "Web Site" (no project file: its folder, WCF `.svc`), run by IIS Express.
  | 'web-site'
  | 'app'
  | 'test'
  | 'unknown';

/** A project the debugger can start. */
export interface StartupProject {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  name: string;
  kind: StartupKind;
}

const projectName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/i, '');

/** Folder of a path (`/` or `\` separators); the path itself without one. */
export const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '') || path;

/** Project type of a legacy ASP.NET web application (`ProjectTypeGuids`). */
export const WEB_APPLICATION_GUID = '349c5851-65df-11da-9384-00065b846f21';

/**
 * Kind of a project from its MSBuild evaluation; `null` for a library (a Razor class library
 * too), which is not started. The SDK decides before the output type: a web or worker project
 * runs whatever its `OutputType` says (often absent from the file).
 */
export function startupKind(evaluation: EvaluatedProject | undefined): StartupKind | null {
  if (!evaluation || evaluation.error) return 'unknown';
  if (evaluation.projectTypeGuids?.toLowerCase().includes(WEB_APPLICATION_GUID))
    return 'legacy-web';
  const sdk = evaluation.sdk?.toLowerCase();
  if (sdk === 'microsoft.net.sdk.web') return 'web';
  if (sdk === 'microsoft.net.sdk.worker') return 'worker';
  if (evaluation.packageReferences.some((p) => p.name.toLowerCase() === 'microsoft.net.test.sdk'))
    return 'test';
  const output = evaluation.outputType?.toLowerCase();
  if (output === 'exe' || output === 'winexe') return 'app';
  return output === undefined ? 'unknown' : null;
}

/** Rank of the kinds in the list: what runs first, then the tests, then the unknown. */
const KIND_RANK: Record<StartupKind, number> = {
  web: 0,
  worker: 0,
  app: 0,
  'legacy-web': 0,
  'web-site': 0,
  test: 1,
  unknown: 2,
};

/**
 * Projects of a workspace that can be started: the .NET projects (C#, F#, Visual Basic), in
 * solution order, without the libraries; applications first (web, worker, legacy ASP.NET,
 * executables), then the test projects, then those not evaluated (yet).
 */
export function startupProjects(
  workspace: Workspace | null | undefined,
  evaluations: Readonly<Record<string, EvaluatedProject>> = {},
  /** Projects unloaded in the explorer (issue #73), left out. */
  unloaded: readonly string[] = [],
): StartupProject[] {
  if (!workspace) return [];
  const projects: { path: string; name: string }[] = [];
  const sites: StartupProject[] = [];
  const visit = (nodes: SolutionNode[]) => {
    for (const node of nodes)
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project' && isEvaluable(node.kind))
        projects.push({ path: node.path, name: node.name || projectName(node.path) });
      // A web site in a folder (an IIS address elsewhere is not Baku's to start).
      else if (node.type === 'project' && node.kind === 'web-site' && !node.path.includes('://'))
        sites.push({ path: node.path, name: node.name, kind: 'web-site' });
  };
  visit(workspace.solution.nodes);
  // A project opened alone has no solution node.
  if (!projects.length && workspace.kind === 'project') {
    const file = workspace.path.replace(/\\/g, '/').split('/').pop()!;
    projects.push({ path: file, name: projectName(file) });
  }
  const found: StartupProject[] = [];
  const skipped = new Set(unloaded.map((p) => p.toLowerCase()));
  for (const project of projects) {
    if (skipped.has(project.path.toLowerCase())) continue;
    const kind = startupKind(evaluations[project.path]);
    if (kind) found.push({ ...project, kind });
  }
  found.push(...sites.filter((s) => !skipped.has(s.path.toLowerCase())));
  // A stable sort: the solution order within each rank.
  return found.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
}

/** Why Baku cannot start a project or a launch profile here. */
export type LaunchBlocker = 'needs-windows' | 'iis-express' | 'unsupported';

/**
 * Why Baku cannot start a project here, `null` when it can: a legacy ASP.NET application runs
 * in IIS Express, which only exists on Windows and which Baku does not launch yet.
 */
export function startupBlocker(project: StartupProject, windows: boolean): LaunchBlocker | null {
  if (project.kind !== 'legacy-web' && project.kind !== 'web-site') return null;
  return windows ? 'iis-express' : 'needs-windows';
}

/**
 * Startup project of a tab: the chosen one when it still exists, else the first application
 * Baku can start that is not a test project, else the first one.
 */
export function startupOf(projects: readonly StartupProject[], chosen: string | null | undefined) {
  return (
    projects.find((p) => p.path === chosen) ??
    projects.find(
      (p) =>
        p.kind !== 'test' &&
        p.kind !== 'legacy-web' &&
        p.kind !== 'web-site' &&
        !/\btests?\b/i.test(p.name.replace(/[._-]/g, ' ')),
    ) ??
    projects[0] ??
    null
  );
}

/**
 * A .NET Framework program (a legacy project, or an SDK-style one for `net4x` and older):
 * netcoredbg debugs the CoreCLR only, so it is run without debugger. `framework`: the one chosen
 * for a multi-targeted project.
 */
export function isNetFramework(
  evaluation: EvaluatedProject | undefined,
  framework?: string | null,
): boolean {
  if (!evaluation || evaluation.error) return false;
  // A project file that is not SDK-style targets the .NET Framework by definition.
  if (!evaluation.sdk) return true;
  const target = framework ?? evaluation.targetFramework ?? evaluation.targetFrameworks[0] ?? '';
  return /^net[1-4]\d{0,2}$/i.test(target);
}

/** Does the UI run on Windows (IIS Express exists there)? */
export const onWindows = () =>
  typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

/** `Debug|Any CPU` → `Debug`. */
export const buildConfiguration = (solutionConfiguration: string) =>
  solutionConfiguration.split('|')[0] || 'Debug';

/** Target frameworks of a multi-targeted project (issue #73); empty for a single one. */
export function frameworksOf(evaluation: EvaluatedProject | undefined): string[] {
  const list = evaluation?.targetFrameworks ?? [];
  return list.length > 1 ? list : [];
}

/** Framework a multi-targeted project is built and run for: the chosen one, else the first. */
export function frameworkOf(
  evaluation: EvaluatedProject | undefined,
  chosen: string | null | undefined,
): string | null {
  const list = frameworksOf(evaluation);
  return list.find((f) => f === chosen) ?? list[0] ?? null;
}

/**
 * Program of a project (absolute path of its project file): the `TargetPath` of its
 * evaluation, else `bin/<configuration>/<framework>/<AssemblyName>.dll` next to it; `null` when
 * the framework is unknown. `framework`: the one chosen for a multi-targeted project (its
 * folder replaces the evaluated one in `TargetPath`).
 */
export function programOf(
  projectFile: string,
  configuration: string,
  evaluation?: EvaluatedProject,
  framework?: string | null,
): string | null {
  const evaluated = evaluation?.targetFramework;
  if (evaluation?.targetPath && (!framework || framework === evaluated))
    return evaluation.targetPath;
  if (evaluation?.targetPath && framework && evaluated) {
    const parts = evaluation.targetPath.split(/([\\/])/);
    const at = parts.lastIndexOf(evaluated);
    if (at >= 0) return [...parts.slice(0, at), framework, ...parts.slice(at + 1)].join('');
  }
  framework ||= evaluated ?? evaluation?.targetFrameworks[0];
  if (!framework) return null;
  const assembly = evaluation?.assemblyName ?? projectName(projectFile.replace(/\\/g, '/'));
  return joinPath(folderOf(projectFile), `bin/${configuration}/${framework}/${assembly}.dll`);
}

/** Profiles Baku can launch: run the project, or an executable. */
export const launchable = (profile: LaunchProfile) =>
  profile.commandName === 'Project' || profile.commandName === 'Executable';

/**
 * Why Baku cannot launch a profile, `null` when it can: IIS Express (Windows only, not launched
 * by Baku yet), or another command (`Docker`, `WSL2`…). They are shown, not offered.
 */
export function profileBlocker(profile: LaunchProfile, windows: boolean): LaunchBlocker | null {
  if (launchable(profile)) return null;
  if (profile.commandName === 'IISExpress') return windows ? 'iis-express' : 'needs-windows';
  return 'unsupported';
}

/** The launch profile used: the chosen one when Baku can launch it, else the first it can. */
export const profileOf = (profiles: readonly LaunchProfile[], chosen: string | null | undefined) =>
  profiles.find((p) => p.name === chosen && launchable(p)) ?? profiles.find(launchable) ?? null;

/**
 * The page a launch profile opens when `launchBrowser` is set (as `dotnet run` in Visual
 * Studio): its `launchUrl` relative to the first `applicationUrl`, or absolute; `null` when it
 * opens none or has no address. A wildcard host (`http://*:5000`) becomes `localhost`.
 */
export function browserUrl(profile: LaunchProfile | null): string | null {
  if (!profile?.launchBrowser || !launchable(profile)) return null;
  const launch = profile.launchUrl?.trim() ?? '';
  if (/^https?:\/\//i.test(launch)) return launch;
  const urls = profile.environmentVariables.ASPNETCORE_URLS ?? profile.applicationUrl ?? '';
  const base = urls
    .split(';')[0]
    .trim()
    .replace(/:\/\/(\*|\+|0\.0\.0\.0|\[::\])(?=[:/]|$)/, '://localhost')
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return null;
  return launch ? `${base}/${launch.replace(/^\/+/, '')}` : `${base}/`;
}

/** Absolute path of a path written relatively to a folder (a profile's working directory). */
export function resolveIn(folder: string, path: string): string {
  if (/^([a-z]:[\\/]|[\\/])/i.test(path)) return path;
  const parts = folder.replace(/\\/g, '/').split('/');
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/**
 * What the engine launches for a project and one of its profiles (none: the program in its
 * folder, no argument). Breakpoints and exception filters are added by the caller.
 */
export function launchConfig(
  projectFile: string,
  program: string,
  profile: LaunchProfile | null,
): Pick<DebugConfig, 'name' | 'request' | 'program' | 'args' | 'cwd' | 'env'> {
  const folder = folderOf(projectFile);
  const env: Record<string, string> = { ...profile?.environmentVariables };
  if (profile) {
    // As `dotnet run`: the URLs of the profile, unless its variables already set them.
    if (profile.applicationUrl && !env.ASPNETCORE_URLS)
      env.ASPNETCORE_URLS = profile.applicationUrl;
    env.DOTNET_LAUNCH_PROFILE = profile.name;
  }
  const executable =
    profile?.commandName === 'Executable' && profile.executablePath
      ? resolveIn(folder, profile.executablePath)
      : program;
  return {
    name: profile?.name ?? projectName(projectFile.replace(/\\/g, '/')),
    request: 'launch',
    program: executable,
    args: parseArgs(profile?.commandLineArgs ?? ''),
    cwd: profile?.workingDirectory ? resolveIn(folder, profile.workingDirectory) : folder,
    env,
  };
}

/** Kinds of hit count offered by the breakpoint editor, as Visual Studio's. */
export const HIT_KINDS = ['equal', 'atLeast', 'multiple'] as const;
export type HitKind = (typeof HIT_KINDS)[number];

const HIT_OPERATORS: Record<HitKind, string> = { equal: '', atLeast: '>= ', multiple: '% ' };

/** Hit condition of the editor's fields (`null`: none). */
export function hitCondition(kind: HitKind, count: number): string | null {
  if (!Number.isInteger(count) || count < 1) return null;
  return `${HIT_OPERATORS[kind]}${count}`;
}

/** Fields of the editor for a hit condition (`5`, `>= 5`, `% 5`). */
export function hitParts(condition: string | undefined): { kind: HitKind; count: number } | null {
  const match = /^\s*(>=|%|==|=)?\s*(\d+)\s*$/.exec(condition ?? '');
  if (!match) return null;
  const kind: HitKind = match[1] === '>=' ? 'atLeast' : match[1] === '%' ? 'multiple' : 'equal';
  return { kind, count: Number(match[2]) };
}

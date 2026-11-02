// Launch configurations of the debugger (issue #42): the projects a tab can start (its startup
// project), the program of a project (the `TargetPath` of its MSBuild evaluation, or
// `bin/<Configuration>/<tfm>/<AssemblyName>.dll`), and a launch profile of
// `Properties/launchSettings.json` turned into what the engine starts, as `dotnet run` does:
// `applicationUrl` becomes `ASPNETCORE_URLS`, the working directory is the project's folder.
// Pure functions, tested in launch.test.ts.
import { joinPath, parseArgs } from '../tasks';
import type {
  DebugConfig,
  EvaluatedProject,
  LaunchProfile,
  SolutionNode,
  Workspace,
} from '../types';

/** A project the debugger can start. */
export interface StartupProject {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  name: string;
}

const projectName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/i, '');

/** Folder of a path (`/` or `\` separators); the path itself without one. */
export const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '') || path;

/**
 * Projects of a workspace that can be started: the .NET projects (C#, F#, Visual Basic), in
 * solution order, without those MSBuild evaluated as a library; executables first.
 */
export function startupProjects(
  workspace: Workspace | null | undefined,
  evaluations: Readonly<Record<string, EvaluatedProject>> = {},
): StartupProject[] {
  if (!workspace) return [];
  const found: StartupProject[] = [];
  const visit = (nodes: SolutionNode[]) => {
    for (const node of nodes)
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project' && node.kind !== 'other')
        found.push({ path: node.path, name: node.name || projectName(node.path) });
  };
  visit(workspace.solution.nodes);
  // A project opened alone has no solution node.
  if (!found.length && workspace.kind === 'project') {
    const file = workspace.path.replace(/\\/g, '/').split('/').pop()!;
    found.push({ path: file, name: projectName(file) });
  }
  const outputOf = (p: StartupProject) => evaluations[p.path]?.outputType?.toLowerCase();
  const executable = (p: StartupProject) => {
    const output = outputOf(p);
    return output === 'exe' || output === 'winexe';
  };
  return [
    ...found.filter(executable),
    ...found.filter((p) => !executable(p) && outputOf(p) === undefined),
  ];
}

/**
 * Startup project of a tab: the chosen one when it still exists, else the first executable
 * that is not a test project, else the first one.
 */
export function startupOf(projects: readonly StartupProject[], chosen: string | null | undefined) {
  return (
    projects.find((p) => p.path === chosen) ??
    projects.find((p) => !/\btests?\b/i.test(p.name.replace(/[._-]/g, ' '))) ??
    projects[0] ??
    null
  );
}

/** `Debug|Any CPU` → `Debug`. */
export const buildConfiguration = (solutionConfiguration: string) =>
  solutionConfiguration.split('|')[0] || 'Debug';

/**
 * Program of a project (absolute path of its project file): the `TargetPath` of its
 * evaluation, else `bin/<configuration>/<framework>/<AssemblyName>.dll` next to it; `null` when
 * the framework is unknown.
 */
export function programOf(
  projectFile: string,
  configuration: string,
  evaluation?: EvaluatedProject,
): string | null {
  if (evaluation?.targetPath) return evaluation.targetPath;
  const framework = evaluation?.targetFramework ?? evaluation?.targetFrameworks[0];
  if (!framework) return null;
  const assembly = evaluation?.assemblyName ?? projectName(projectFile.replace(/\\/g, '/'));
  return joinPath(folderOf(projectFile), `bin/${configuration}/${framework}/${assembly}.dll`);
}

/** Profiles Baku can launch: run the project, or an executable. */
export const launchable = (profile: LaunchProfile) =>
  profile.commandName === 'Project' || profile.commandName === 'Executable';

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

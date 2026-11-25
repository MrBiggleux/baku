// Configuration manager (solution build types and platforms, each project's mapping): what the
// window computes from the host's view, and the operations applied the host's way (the demo
// engine uses them). Pure, tested; the host is Baku.WorkspaceHost's ConfigurationManager.cs.
import type {
  ConfigurationCell,
  ConfigurationOperation,
  ProjectConfigurations,
  SolutionConfigurations,
} from './types';

/** `Debug|Any CPU` → `['Debug', 'Any CPU']`. */
export function splitConfiguration(configuration: string): [string, string] {
  const bar = configuration.indexOf('|');
  return bar < 0
    ? [configuration, 'Any CPU']
    : [configuration.slice(0, bar), configuration.slice(bar + 1)];
}

export const joinConfiguration = (buildType: string, platform: string) =>
  `${buildType}|${platform}`;

/** The same platform for MSBuild: `Any CPU` (solutions) and `AnyCPU` (projects). */
export const samePlatform = (a: string, b: string) =>
  a.replace(/ /g, '').toLowerCase() === b.replace(/ /g, '').toLowerCase();

/** Platforms offered for a new one (Visual Studio's list). */
export const PLATFORM_SUGGESTIONS = ['Any CPU', 'x64', 'x86', 'ARM64', 'ARM'] as const;

/** The cell of a project in a solution configuration. */
export function cellOf(
  project: ProjectConfigurations,
  buildType: string,
  platform: string,
): ConfigurationCell {
  return (
    project.cells.find((c) => c.buildType === buildType && c.platform === platform) ?? {
      buildType,
      platform,
      projectBuildType: buildType,
      projectPlatform: platform,
      build: true,
      deploy: false,
    }
  );
}

/** Why a new name is refused (`empty`, `exists`, `invalid`), or `null`. */
export function nameProblem(
  name: string,
  existing: readonly string[],
): 'empty' | 'exists' | 'invalid' | null {
  const trimmed = name.trim();
  if (!trimmed) return 'empty';
  if (/[|;'"$<>]/.test(trimmed)) return 'invalid';
  if (existing.some((e) => e.toLowerCase() === trimmed.toLowerCase())) return 'exists';
  return null;
}

const addUnique = (list: string[], value: string, same = (a: string, b: string) => a === b) =>
  list.some((v) => same(v, value)) ? list : [...list, value];

/**
 * The operations applied as the host applies them (all or nothing: a refused operation throws
 * `{ code: 'invalid-params' }`), for the demo engine. Project files are only their declared
 * build types and platforms here.
 */
export function applyOperations(
  view: SolutionConfigurations,
  operations: readonly ConfigurationOperation[],
): SolutionConfigurations {
  let { buildTypes, platforms } = view;
  let projects = view.projects.map((p) => ({ ...p, cells: [...p.cells] }));
  const refuse = (detail: string): never => {
    throw { code: 'invalid-params', detail };
  };
  const setCell = (project: ProjectConfigurations, cell: ConfigurationCell) => {
    project.cells = [
      ...project.cells.filter(
        (c) => c.buildType !== cell.buildType || c.platform !== cell.platform,
      ),
      cell,
    ];
  };
  for (const operation of operations) {
    switch (operation.op) {
      case 'addBuildType':
      case 'addPlatform': {
        const isType = operation.op === 'addBuildType';
        const name = operation.name.trim();
        if (nameProblem(name, isType ? buildTypes : platforms)) refuse(`cannot add ${name}`);
        const from = operation.copyFrom ?? null;
        for (const project of projects) {
          for (const other of isType ? platforms : buildTypes) {
            const [buildType, platform] = isType ? [name, other] : [other, name];
            const source = from
              ? cellOf(project, isType ? from : other, isType ? other : from)
              : undefined;
            const created = operation.createInProjects ? name : undefined;
            setCell(project, {
              buildType,
              platform,
              projectBuildType: isType
                ? (created ?? source?.projectBuildType ?? null)
                : (source?.projectBuildType ?? buildType),
              projectPlatform: isType
                ? (source?.projectPlatform ?? platform)
                : (created ?? source?.projectPlatform ?? null),
              build: source?.build ?? true,
              deploy: source?.deploy ?? false,
            });
          }
          if (operation.createInProjects) {
            if (isType) project.buildTypes = addUnique(project.buildTypes, name);
            else
              project.platforms = addUnique(
                project.platforms,
                name === 'Any CPU' ? 'AnyCPU' : name,
                samePlatform,
              );
          }
        }
        if (isType) buildTypes = [...buildTypes, name];
        else platforms = [...platforms, name];
        break;
      }
      case 'removeBuildType':
      case 'removePlatform': {
        const isType = operation.op === 'removeBuildType';
        const list = isType ? buildTypes : platforms;
        if (!list.includes(operation.name)) refuse(`no ${operation.name}`);
        if (list.length <= 1) refuse('the last one stays');
        if (isType) buildTypes = buildTypes.filter((b) => b !== operation.name);
        else platforms = platforms.filter((p) => p !== operation.name);
        for (const project of projects)
          project.cells = project.cells.filter((c) =>
            isType ? c.buildType !== operation.name : c.platform !== operation.name,
          );
        break;
      }
      case 'renameBuildType':
      case 'renamePlatform': {
        const isType = operation.op === 'renameBuildType';
        const list = isType ? buildTypes : platforms;
        if (!list.includes(operation.name)) refuse(`no ${operation.name}`);
        if (nameProblem(operation.to, list)) refuse(`cannot rename to ${operation.to}`);
        const rename = (value: string) => (value === operation.name ? operation.to.trim() : value);
        if (isType) buildTypes = buildTypes.map(rename);
        else platforms = platforms.map(rename);
        for (const project of projects)
          project.cells = project.cells.map((c) =>
            isType
              ? { ...c, buildType: rename(c.buildType) }
              : { ...c, platform: rename(c.platform) },
          );
        break;
      }
      case 'setProject': {
        const project = projects.find((p) => p.path === operation.project);
        if (!project) refuse(`no project ${operation.project}`);
        const target = project as ProjectConfigurations;
        const cell = cellOf(target, operation.buildType, operation.platform);
        setCell(target, {
          ...cell,
          ...(operation.projectBuildType !== undefined
            ? { projectBuildType: operation.projectBuildType }
            : {}),
          ...(operation.projectPlatform !== undefined
            ? { projectPlatform: operation.projectPlatform }
            : {}),
          ...(operation.build !== undefined ? { build: operation.build } : {}),
          ...(operation.deploy !== undefined ? { deploy: operation.deploy } : {}),
        });
        projects = [...projects];
        break;
      }
    }
  }
  return { buildTypes, platforms, projects };
}

/** The solution's configurations as the status bar lists them (`Debug|Any CPU`…). */
export const solutionConfigurationsOf = (view: SolutionConfigurations) =>
  view.buildTypes.flatMap((b) => view.platforms.map((p) => joinConfiguration(b, p)));

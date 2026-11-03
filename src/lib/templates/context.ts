// Facts of the project a pattern is generated into (issue #55): for C#, the namespace of the
// folder, the language version (file-scoped namespaces, records) and `Nullable`, from the MSBuild
// evaluation (store/dotnet.ts); for Angular, the conventions of the workspace from `angular.json`,
// `package.json` and the existing file names. Pure, tested.
import { namespaceFor, usesFileScopedNamespace } from '../fileTemplates';
import type { EvaluatedProject } from '../types';
import type { TemplateValues } from './engine';

/** Version of C# a project compiles with: its `LangVersion`, or the default of its frameworks. */
export function csharpVersion(langVersion?: string, frameworks: readonly string[] = []): number {
  const version = langVersion?.trim().toLowerCase();
  if (version && !['default', 'latestmajor', 'latest', 'preview'].includes(version)) {
    const number = Number.parseFloat(version.replace(/^iso-/, ''));
    if (!Number.isNaN(number)) return number;
  }
  // Default language version of each framework (the lowest one of a multi-targeted project);
  // `latest` and `preview` give at least that (the SDK that builds the framework knows it).
  const versions = frameworks.map((framework) => {
    const modern = /^net(\d+)\.\d+/.exec(framework);
    if (modern) return Math.min(14, Number(modern[1]) + 4);
    if (/^netcoreapp3|^netstandard2\.1/.test(framework)) return 8;
    if (/^netcoreapp|^netstandard|^net\d{2,3}$/.test(framework)) return 7.3;
    return 14;
  });
  return versions.length ? Math.min(...versions) : 14;
}

/** What a C# template knows of its project. */
export interface CSharpFacts {
  namespace: string;
  fileScoped: boolean;
  nullable: boolean;
  /** Language version (12 for .NET 8…). */
  langVersion: number;
  /** Records can be used (C# 9). */
  recordsAllowed: boolean;
  framework: string;
}

/**
 * Facts of a C# folder: `project` its project (path and folders below its directory, from
 * `projectOf`), `evaluated` its MSBuild evaluation when known. Outside every project: the folders
 * make the namespace, and the defaults of a recent SDK apply (nullable, file-scoped).
 */
export function csharpFacts(
  project: { path: string; folders: string } | undefined,
  evaluated: EvaluatedProject | undefined,
  dir: string,
): CSharpFacts {
  // A single-target project gives `targetFramework` only.
  const frameworks = evaluated?.targetFrameworks.length
    ? evaluated.targetFrameworks
    : evaluated?.targetFramework
      ? [evaluated.targetFramework]
      : [];
  const langVersion = csharpVersion(evaluated?.langVersion, frameworks);
  const projectName =
    project?.path
      .split('/')
      .pop()
      ?.replace(/\.[^.]+$/, '') ?? '';
  const rootNamespace = evaluated?.rootNamespace || projectName;
  const nullableSetting = evaluated?.nullable?.toLowerCase();
  return {
    namespace: project
      ? namespaceFor(rootNamespace, project.folders)
      : namespaceFor('', dir.replace(/^@[^/]+\/?/, '')),
    fileScoped: usesFileScopedNamespace(evaluated?.langVersion, frameworks),
    // Without an evaluation (yet) nor a project: the default of `dotnet new` since .NET 6.
    nullable:
      langVersion >= 8 &&
      (nullableSetting
        ? nullableSetting === 'enable' || nullableSetting === 'annotations'
        : !evaluated),
    langVersion,
    recordsAllowed: langVersion >= 9,
    framework: evaluated?.targetFramework ?? frameworks[0] ?? '',
  };
}

/** Conventions of an Angular workspace. */
export interface AngularFacts {
  /** Major version of `@angular/core` (the latest known when it cannot be read). */
  version: number;
  standalone: boolean;
  /** `.component.ts`, `.service.ts` file names and `…Component` class names (before v20). */
  suffixes: boolean;
  /** Prefix of the component selectors. */
  prefix: string;
  /** Extension of the component styles (`scss`, `css`…). */
  style: string;
}

export const LATEST_ANGULAR = 20;

const parseJson = (text: string | undefined): Record<string, unknown> | null => {
  if (!text) return null;
  try {
    // `angular.json` may hold comments (JSONC), as the CLI accepts.
    return JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
};

type Json = Record<string, unknown> | undefined;
const at = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>(
    (v, k) => (v && typeof v === 'object' ? (v as Json)?.[k] : undefined),
    value,
  );

/**
 * Angular conventions: `angularJson` and `packageJson` texts of the workspace, `projectRoot` the
 * folder of the Angular project the files go to (relative to `angular.json`), `existing` file
 * names of its sources (a `.component.ts` there keeps the suffixes in a v20 workspace).
 */
export function angularFacts(input: {
  angularJson?: string;
  packageJson?: string;
  /** Folder of creation, relative to the folder of `angular.json`. */
  dir?: string;
  existing?: readonly string[];
}): AngularFacts {
  const workspace = parseJson(input.angularJson) ?? {};
  const pkg = parseJson(input.packageJson) ?? {};
  const range =
    (at(pkg, 'dependencies', '@angular/core') as string | undefined) ??
    (at(pkg, 'devDependencies', '@angular/core') as string | undefined);
  const major = Number(/(\d+)/.exec(range ?? '')?.[1]);
  const version = Number.isFinite(major) && major > 1 ? major : LATEST_ANGULAR;
  // The project of the folder: the one whose root contains it (the longest), else the first.
  const projects = Object.values((at(workspace, 'projects') as Record<string, Json>) ?? {});
  const dir = input.dir ?? '';
  const project =
    projects
      .filter((p) => {
        const root = String(at(p, 'root') ?? '');
        return !root || dir === root || dir.startsWith(`${root}/`);
      })
      .sort((a, b) => String(at(b, 'root') ?? '').length - String(at(a, 'root') ?? '').length)[0] ??
    projects[0];
  const schematic = (name: string, key: string) =>
    at(project, 'schematics', `@schematics/angular:${name}`, key) ??
    at(workspace, 'schematics', `@schematics/angular:${name}`, key);
  const standaloneSetting = schematic('component', 'standalone');
  const standalone = typeof standaloneSetting === 'boolean' ? standaloneSetting : version >= 17;
  const typeSetting = schematic('component', 'type');
  const suffixes =
    typeof typeSetting === 'string'
      ? typeSetting.length > 0
      : version < 20 || !!input.existing?.some((name) => /\.(component|service)\.ts$/.test(name));
  const styleSetting = schematic('component', 'style');
  const globalStyle = (
    at(project, 'architect', 'build', 'options', 'styles') as unknown[] | undefined
  )
    ?.map(String)
    .find((s) => /\.(s?css|sass|less)$/.test(s));
  const style =
    typeof styleSetting === 'string' && styleSetting !== 'none'
      ? styleSetting
      : (globalStyle?.split('.').pop() ?? 'css');
  return {
    version,
    standalone,
    suffixes,
    prefix: String(at(project, 'prefix') ?? 'app'),
    style,
  };
}

/** Values of a C# template's context. */
export function csharpValues(facts: CSharpFacts, records: boolean): TemplateValues {
  return {
    namespace: facts.namespace,
    fileScoped: facts.fileScoped,
    nullable: facts.nullable,
    records: records && facts.recordsAllowed,
    langVersion: facts.langVersion,
    framework: facts.framework,
    services: 'services',
  };
}

/** Values of a TypeScript template's context (`angular`: the workspace's facts, if any). */
export function typescriptValues(angular: AngularFacts | null): TemplateValues {
  const a = angular ?? {
    version: 0,
    standalone: true,
    suffixes: false,
    prefix: 'app',
    style: 'css',
  };
  return {
    nullable: false,
    angular: !!angular,
    angularVersion: a.version,
    standalone: a.standalone,
    // Standalone is the default from v19: the property is written only when it differs.
    standaloneProperty:
      a.version >= 19
        ? a.standalone
          ? ''
          : 'standalone: false,'
        : a.standalone
          ? 'standalone: true,'
          : '',
    signals: a.version >= 16,
    inject: a.version >= 14,
    functionalInterceptors: a.version >= 15,
    componentSuffix: a.suffixes ? '.component' : '',
    componentType: a.suffixes ? 'Component' : '',
    serviceSuffix: a.suffixes ? '.service' : '',
    serviceType: a.suffixes ? 'Service' : '',
    interceptorSuffix: a.suffixes ? '.interceptor' : '-interceptor',
    prefix: a.prefix,
    style: a.style,
  };
}

// Properties window of a project (issue #33): the fields of each section, the values the form
// starts from (what is written in the files, else the evaluated value), and the changes to
// write once edited. Pure functions, tested; the window is components/dotnet/.
import type {
  ProjectEdit,
  ProjectProperties,
  ProjectProperty,
  PropertyChange,
  PropertyValue,
  SolutionNode,
} from './types';
import { isEvaluable } from './explorerTree';

export type PropertySection =
  'application' | 'build' | 'package' | 'signing' | 'debug' | 'web' | 'references';

/** Sections of property fields (Debug edits `launchSettings.json`, lib/launchSettings.ts). */
export type FieldSection = Exclude<PropertySection, 'references' | 'debug'>;

/**
 * How a field is edited: free text, a list of choices, a switch (`true` / `false`, or
 * `enable` / `disable` for `ImplicitUsings`), text with suggestions, the target frameworks.
 */
export type FieldKind = 'text' | 'multiline' | 'choice' | 'switch' | 'suggest' | 'frameworks';

export interface PropertyField {
  /** MSBuild property (`TargetFrameworks` stands for both `TargetFramework` and `TargetFrameworks`). */
  name: string;
  kind: FieldKind;
  /** Choices (`choice`) or suggestions (`suggest`); '' = not set. */
  options?: readonly string[];
  /** Values of a switch, off then on. */
  switch?: readonly [string, string];
  /** Depends on the build type: edited for all configurations or for one. */
  perConfiguration?: boolean;
  /** Sub-heading of the section the field is under (`assembly`, `errors`…); none: the first. */
  group?: string;
}

export const SECTIONS: readonly PropertySection[] = [
  'application',
  'build',
  'package',
  'signing',
  'debug',
  'web',
  'references',
];

/** The web application flavour of legacy ASP.NET projects (`ProjectTypeGuids`). */
export const WEB_APPLICATION_GUID = '349c5851-65df-11da-9384-00065b846f21';

/** Legacy ASP.NET project (MVC 5, Web Forms): its Web section edits the project file. */
export const isLegacyWeb = (props: ProjectProperties) =>
  !props.sdkStyle &&
  !!props.properties
    .find((p) => p.name === 'ProjectTypeGuids')
    ?.value?.toLowerCase()
    .includes(WEB_APPLICATION_GUID);

/**
 * Sections of a project: Debug for SDK projects (`launchSettings.json`), Web for ASP.NET Core
 * (IIS Express of `launchSettings.json`) and legacy web projects (the project file).
 */
export function sectionsOf(props: ProjectProperties): PropertySection[] {
  return SECTIONS.filter((section) =>
    section === 'debug'
      ? props.sdkStyle
      : section === 'web'
        ? props.sdk === 'Microsoft.NET.Sdk.Web' || isLegacyWeb(props)
        : true,
  );
}

/** Target frameworks offered by the multi-targeting editor. */
export const FRAMEWORKS = [
  'net10.0',
  'net9.0',
  'net8.0',
  'netstandard2.1',
  'netstandard2.0',
  'net48',
  'net472',
  'net462',
] as const;

const SWITCH = ['false', 'true'] as const;

export const FIELDS: Readonly<Record<FieldSection, PropertyField[]>> = {
  application: [
    { name: 'AssemblyName', kind: 'text' },
    { name: 'RootNamespace', kind: 'text' },
    { name: 'OutputType', kind: 'choice', options: ['Library', 'Exe', 'WinExe', 'Module'] },
    { name: 'StartupObject', kind: 'text' },
    { name: 'ApplicationIcon', kind: 'text' },
    { name: 'ApplicationManifest', kind: 'text' },
    { name: 'UseWPF', kind: 'switch', switch: SWITCH },
    { name: 'UseWindowsForms', kind: 'switch', switch: SWITCH },
    { name: 'GenerateAssemblyInfo', kind: 'switch', switch: SWITCH, group: 'assembly' },
    { name: 'AssemblyVersion', kind: 'text', group: 'assembly' },
    { name: 'FileVersion', kind: 'text', group: 'assembly' },
    { name: 'InformationalVersion', kind: 'text', group: 'assembly' },
    { name: 'Company', kind: 'text', group: 'assembly' },
    { name: 'Product', kind: 'text', group: 'assembly' },
    { name: 'Copyright', kind: 'text', group: 'assembly' },
    {
      name: 'NeutralLanguage',
      kind: 'suggest',
      options: ['en', 'en-US', 'fr', 'fr-FR', 'de', 'es', 'it', 'sr-Latn'],
      group: 'assembly',
    },
  ],
  build: [
    { name: 'TargetFrameworks', kind: 'frameworks' },
    { name: 'Configurations', kind: 'text' },
    { name: 'Platforms', kind: 'text' },
    {
      name: 'PlatformTarget',
      kind: 'choice',
      options: ['', 'AnyCPU', 'x86', 'x64', 'ARM64', 'ARM'],
      perConfiguration: true,
    },
    { name: 'Prefer32Bit', kind: 'switch', switch: SWITCH, perConfiguration: true },
    {
      name: 'Nullable',
      kind: 'choice',
      options: ['', 'enable', 'disable', 'warnings', 'annotations'],
    },
    { name: 'ImplicitUsings', kind: 'switch', switch: ['disable', 'enable'] },
    {
      name: 'LangVersion',
      kind: 'suggest',
      options: [
        'latest',
        'latestMajor',
        'preview',
        'default',
        '14.0',
        '13.0',
        '12.0',
        '11.0',
        '10.0',
      ],
    },
    { name: 'AllowUnsafeBlocks', kind: 'switch', switch: SWITCH },
    { name: 'CheckForOverflowUnderflow', kind: 'switch', switch: SWITCH, perConfiguration: true },
    { name: 'Optimize', kind: 'switch', switch: SWITCH, perConfiguration: true },
    { name: 'DefineConstants', kind: 'text', perConfiguration: true },
    { name: 'Deterministic', kind: 'switch', switch: SWITCH },
    {
      name: 'WarningLevel',
      kind: 'suggest',
      options: ['0', '1', '2', '3', '4', '5', '9999'],
      group: 'errors',
    },
    {
      name: 'TreatWarningsAsErrors',
      kind: 'switch',
      switch: SWITCH,
      perConfiguration: true,
      group: 'errors',
    },
    { name: 'WarningsAsErrors', kind: 'text', perConfiguration: true, group: 'errors' },
    { name: 'NoWarn', kind: 'text', perConfiguration: true, group: 'errors' },
    { name: 'BaseOutputPath', kind: 'text', group: 'output' },
    { name: 'OutputPath', kind: 'text', perConfiguration: true, group: 'output' },
    { name: 'GenerateDocumentationFile', kind: 'switch', switch: SWITCH, group: 'output' },
    { name: 'DocumentationFile', kind: 'text', group: 'output' },
    {
      name: 'DebugType',
      kind: 'choice',
      options: ['', 'portable', 'embedded', 'full', 'pdbonly', 'none'],
      perConfiguration: true,
      group: 'output',
    },
    {
      name: 'DebugSymbols',
      kind: 'switch',
      switch: SWITCH,
      perConfiguration: true,
      group: 'output',
    },
    { name: 'EnableNETAnalyzers', kind: 'switch', switch: SWITCH, group: 'analysis' },
    {
      name: 'AnalysisLevel',
      kind: 'suggest',
      options: [
        'latest',
        'latest-recommended',
        'latest-all',
        'latest-minimum',
        'preview',
        '10.0',
        '9.0',
        '8.0',
      ],
      group: 'analysis',
    },
    { name: 'EnforceCodeStyleInBuild', kind: 'switch', switch: SWITCH, group: 'analysis' },
  ],
  package: [
    { name: 'PackageId', kind: 'text' },
    { name: 'Version', kind: 'text' },
    { name: 'Title', kind: 'text' },
    { name: 'Authors', kind: 'text' },
    { name: 'Description', kind: 'multiline' },
    { name: 'PackageTags', kind: 'text' },
    { name: 'PackageProjectUrl', kind: 'text' },
    { name: 'PackageIcon', kind: 'text' },
    { name: 'PackageReadmeFile', kind: 'text' },
    { name: 'PackageReleaseNotes', kind: 'multiline' },
    {
      name: 'PackageLicenseExpression',
      kind: 'suggest',
      options: [
        'MIT',
        'Apache-2.0',
        'BSD-3-Clause',
        'GPL-3.0-or-later',
        'LGPL-3.0-or-later',
        'MPL-2.0',
      ],
      group: 'license',
    },
    { name: 'PackageLicenseFile', kind: 'text', group: 'license' },
    { name: 'PackageRequireLicenseAcceptance', kind: 'switch', switch: SWITCH, group: 'license' },
    { name: 'RepositoryUrl', kind: 'text', group: 'repository' },
    { name: 'RepositoryType', kind: 'suggest', options: ['git'], group: 'repository' },
    { name: 'GeneratePackageOnBuild', kind: 'switch', switch: SWITCH, group: 'build' },
    { name: 'IncludeSymbols', kind: 'switch', switch: SWITCH, group: 'build' },
    {
      name: 'SymbolPackageFormat',
      kind: 'choice',
      options: ['', 'snupkg', 'symbols.nupkg'],
      group: 'build',
    },
  ],
  signing: [
    { name: 'SignAssembly', kind: 'switch', switch: SWITCH },
    { name: 'AssemblyOriginatorKeyFile', kind: 'text' },
    { name: 'DelaySign', kind: 'switch', switch: SWITCH },
    { name: 'PublicSign', kind: 'switch', switch: SWITCH },
  ],
  // Legacy web projects: IISUrl and the server settings are in ProjectExtensions (the host's
  // WebProjectSettings.cs), the others are properties.
  web: [
    { name: 'IISUrl', kind: 'text' },
    { name: 'UseIISExpress', kind: 'switch', switch: SWITCH },
    { name: 'UseIIS', kind: 'switch', switch: SWITCH },
    { name: 'IISExpressSSLPort', kind: 'text' },
    { name: 'Use64BitIISExpress', kind: 'switch', switch: SWITCH },
    {
      name: 'IISExpressAnonymousAuthentication',
      kind: 'choice',
      options: ['', 'enabled', 'disabled'],
      group: 'authentication',
    },
    {
      name: 'IISExpressWindowsAuthentication',
      kind: 'choice',
      options: ['', 'enabled', 'disabled'],
      group: 'authentication',
    },
  ],
};

/** Every field, by property name. */
export const FIELD_BY_NAME: ReadonlyMap<string, PropertyField> = new Map(
  Object.values(FIELDS)
    .flat()
    .map((f) => [f.name, f]),
);

/** `all` or a build type: the scope of the per-configuration fields. */
export type ConfigurationScope = 'all' | string;

/** Key of a form value: the property, `Name|Release` for one configuration. */
export const valueKey = (name: string, configuration?: string) =>
  configuration ? `${name}|${configuration}` : name;

/** What a field shows: the text written in the file, else the evaluated value. */
export const editable = (value: PropertyValue | undefined) => value?.raw ?? value?.value ?? '';

/** `a; b;;c` → `['a', 'b', 'c']`, without duplicates. */
export function splitList(value: string): string[] {
  const seen = new Set<string>();
  return value
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
}

export const propertyOf = (props: ProjectProperties, name: string): ProjectProperty | undefined =>
  props.properties.find((p) => p.name === name);

/** Target frameworks of the project: `TargetFrameworks`, else the single `TargetFramework`. */
export function frameworksOf(props: ProjectProperties): string[] {
  const multi = propertyOf(props, 'TargetFrameworks');
  const single = propertyOf(props, 'TargetFramework');
  return splitList(multi?.value ? editable(multi) : editable(single));
}

/** The values the form starts from, by `valueKey`. */
export function initialValues(props: ProjectProperties): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of FIELD_BY_NAME.values()) {
    if (field.kind === 'frameworks') {
      values[field.name] = frameworksOf(props).join(';');
      continue;
    }
    const property = propertyOf(props, field.name);
    values[field.name] = editable(property);
    if (field.perConfiguration)
      for (const configuration of props.configurations)
        values[valueKey(field.name, configuration)] = editable(
          property?.configurations?.[configuration] ?? property,
        );
  }
  return values;
}

/**
 * A per-configuration field under "all configurations": its common value, or `null` when the
 * configurations differ (the field then says so and writing sets every one).
 */
export function commonValue(
  values: Record<string, string>,
  name: string,
  configurations: readonly string[],
): string | null {
  const each = configurations.map((c) => values[valueKey(name, c)] ?? values[name] ?? '');
  return each.every((v) => v === each[0]) ? (each[0] ?? values[name] ?? '') : null;
}

/** Sets a value in the form; "all configurations" sets every configuration too. */
export function setValue(
  values: Record<string, string>,
  name: string,
  value: string,
  scope: ConfigurationScope,
  configurations: readonly string[],
): Record<string, string> {
  const next = { ...values };
  if (scope !== 'all' && FIELD_BY_NAME.get(name)?.perConfiguration) {
    next[valueKey(name, scope)] = value;
    return next;
  }
  next[name] = value;
  if (FIELD_BY_NAME.get(name)?.perConfiguration)
    for (const c of configurations) next[valueKey(name, c)] = value;
  return next;
}

/** Changes of the target frameworks: one → `TargetFramework`, several → `TargetFrameworks`. */
function frameworkChanges(
  props: ProjectProperties,
  value: string,
  file?: string,
): PropertyChange[] {
  const list = splitList(value);
  const multi = !!propertyOf(props, 'TargetFrameworks')?.value;
  const at = file ? { file } : {};
  if (list.length > 1)
    return [
      { name: 'TargetFrameworks', value: list.join(';'), ...at },
      ...(multi ? [] : [{ name: 'TargetFramework', value: null, ...at }]),
    ];
  return [
    { name: 'TargetFramework', value: list[0] ?? null, ...at },
    ...(multi ? [{ name: 'TargetFrameworks', value: null, ...at }] : []),
  ];
}

/**
 * Changes to write: every value that differs from the start, '' removing the definition.
 * A per-configuration field changed in each configuration alike is written once, for all.
 * `inProject`: properties to write in the project file instead of where they are defined
 * (an import such as `Directory.Build.props`).
 */
export function propertyChanges(
  props: ProjectProperties,
  initial: Record<string, string>,
  current: Record<string, string>,
  inProject: ReadonlySet<string> = new Set(),
): PropertyChange[] {
  const changes: PropertyChange[] = [];
  const fileFor = (name: string) => (inProject.has(name) ? props.path : undefined);
  const change = (name: string, value: string, configuration?: string): PropertyChange => {
    const file = fileFor(name);
    return {
      name,
      value: value.trim() === '' ? null : value.trim(),
      ...(configuration ? { configuration } : {}),
      ...(file ? { file } : {}),
    };
  };
  for (const field of FIELD_BY_NAME.values()) {
    const { name } = field;
    if (field.kind === 'frameworks') {
      if (splitList(current[name] ?? '').join(';') !== splitList(initial[name] ?? '').join(';'))
        changes.push(...frameworkChanges(props, current[name] ?? '', fileFor(name)));
      continue;
    }
    if (!field.perConfiguration) {
      if ((current[name] ?? '') !== (initial[name] ?? ''))
        changes.push(change(name, current[name]));
      continue;
    }
    const changed = props.configurations.filter(
      (c) => (current[valueKey(name, c)] ?? '') !== (initial[valueKey(name, c)] ?? ''),
    );
    if (!changed.length) continue;
    const all = props.configurations.map((c) => current[valueKey(name, c)] ?? '');
    if (changed.length === props.configurations.length && all.every((v) => v === all[0]))
      changes.push(change(name, all[0]));
    else
      for (const c of changed) {
        const value = current[valueKey(name, c)] ?? '';
        // `Debug|x64` set as `Debug` is: writing `Debug` covers it.
        const bar = c.indexOf('|');
        if (
          bar > 0 &&
          changed.includes(c.slice(0, bar)) &&
          current[valueKey(name, c.slice(0, bar))] === value
        )
          continue;
        changes.push(change(name, value, c));
      }
  }
  return changes;
}

/** `src/Api` → `../Domain/Domain.csproj` for `src/Domain/Domain.csproj`. */
export function relativeTo(fromDir: string, path: string): string {
  const from = fromDir ? fromDir.split('/') : [];
  const to = path.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** Same reference, whatever its separators and case. */
const sameReference = (a: string, b: string) =>
  a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Projects of the solution a project can reference: the others, not referenced yet. */
export function referenceCandidates(
  nodes: SolutionNode[],
  projectPath: string,
  references: readonly string[],
): { name: string; path: string; relative: string }[] {
  const dir = projectPath.split('/').slice(0, -1).join('/');
  const out: { name: string; path: string; relative: string }[] = [];
  const visit = (list: SolutionNode[]) => {
    for (const node of list)
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project' && isEvaluable(node.kind) && node.path !== projectPath) {
        const relative = relativeTo(dir, node.path);
        if (!references.some((r) => sameReference(r, relative)))
          out.push({ name: node.name, path: node.path, relative });
      }
  };
  visit(nodes);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Everything a save writes, or `null` when nothing changed. */
export function projectEdit(
  props: ProjectProperties,
  initial: Record<string, string>,
  current: Record<string, string>,
  references: readonly string[],
  inProject?: ReadonlySet<string>,
): ProjectEdit | null {
  const before = props.projectReferences.map((r) => r.path);
  const edit: ProjectEdit = {
    changes: propertyChanges(props, initial, current, inProject),
    addReferences: references.filter((r) => !before.some((b) => sameReference(b, r))),
    removeReferences: before.filter((b) => !references.some((r) => sameReference(b, r))),
  };
  return edit.changes.length || edit.addReferences.length || edit.removeReferences.length
    ? edit
    : null;
}

/** File name of an origin (`Directory.Build.props`), for its badge. */
export const fileName = (path: string | undefined) => path?.split(/[\\/]/).pop() ?? '';

/** Path of a file of the workspace relative to its root, `null` outside it. */
export function insideRoot(root: string, path: string | undefined): string | null {
  if (!path) return null;
  const normalise = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = `${normalise(root)}/`;
  const full = normalise(path);
  return full.startsWith(base) ? full.slice(base.length) : null;
}

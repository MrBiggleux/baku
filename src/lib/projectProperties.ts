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

export type PropertySection = 'application' | 'build' | 'package' | 'references';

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
}

export const SECTIONS: readonly PropertySection[] = [
  'application',
  'build',
  'package',
  'references',
];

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

export const FIELDS: Readonly<Record<Exclude<PropertySection, 'references'>, PropertyField[]>> = {
  application: [
    { name: 'AssemblyName', kind: 'text' },
    { name: 'RootNamespace', kind: 'text' },
    { name: 'OutputType', kind: 'choice', options: ['Library', 'Exe', 'WinExe', 'Module'] },
    { name: 'StartupObject', kind: 'text' },
  ],
  build: [
    { name: 'TargetFrameworks', kind: 'frameworks' },
    { name: 'Configurations', kind: 'text' },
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
    {
      name: 'TreatWarningsAsErrors',
      kind: 'switch',
      switch: ['false', 'true'],
      perConfiguration: true,
    },
    { name: 'WarningsAsErrors', kind: 'text', perConfiguration: true },
    { name: 'NoWarn', kind: 'text', perConfiguration: true },
    { name: 'DefineConstants', kind: 'text', perConfiguration: true },
    { name: 'Optimize', kind: 'switch', switch: ['false', 'true'], perConfiguration: true },
  ],
  package: [
    { name: 'PackageId', kind: 'text' },
    { name: 'Version', kind: 'text' },
    { name: 'Authors', kind: 'text' },
    { name: 'Description', kind: 'multiline' },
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
    },
    { name: 'RepositoryUrl', kind: 'text' },
    { name: 'GeneratePackageOnBuild', kind: 'switch', switch: ['false', 'true'] },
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
    else for (const c of changed) changes.push(change(name, current[valueKey(name, c)] ?? '', c));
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
      else if (node.type === 'project' && node.kind !== 'other' && node.path !== projectPath) {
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

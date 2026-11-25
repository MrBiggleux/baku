/*
 * Demo engine: the properties window (issue #33) and the solution editing (issue #34) of the
 * simulated .NET workspace host. Properties are read from the demo project files and
 * `Directory.Build.props` (their property groups, with the SDK's defaults behind), and saving
 * edits those texts as the host would (the watcher reports them, an open `.csproj` reloads).
 * The solution operations change the demo workspaces in memory.
 */
import type {
  EvaluatedAssembly,
  NewProjectSpec,
  ProjectEdit,
  ProjectEditResult,
  ProjectKind,
  ProjectProperties,
  ProjectProperty,
  ProjectTemplate,
  PropertyOriginKind,
  PropertyValue,
  SolutionNode,
  SolutionOperation,
  SolutionProjectInfo,
  Workspace,
} from '../types';
import { DEMO_FILES, DEMO_WORKSPACES } from './demoData';
import { demoEvaluationOf, patchDemoEvaluation } from './demoDotnet';
import { demoContent, demoFs, setContent } from './demoFs';
import { demoFilesChanged } from './demoWatch';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Properties of the window (as `ProjectProperties.DefaultNames` of the host). */
const NAMES = [
  'AssemblyName',
  'RootNamespace',
  'OutputType',
  'StartupObject',
  'ApplicationIcon',
  'ApplicationManifest',
  'UseWPF',
  'UseWindowsForms',
  'GenerateAssemblyInfo',
  'AssemblyVersion',
  'FileVersion',
  'InformationalVersion',
  'Company',
  'Product',
  'Copyright',
  'NeutralLanguage',
  'TargetFramework',
  'TargetFrameworks',
  'Configurations',
  'Platforms',
  'PlatformTarget',
  'Prefer32Bit',
  'Nullable',
  'ImplicitUsings',
  'LangVersion',
  'AllowUnsafeBlocks',
  'CheckForOverflowUnderflow',
  'Deterministic',
  'TreatWarningsAsErrors',
  'WarningsAsErrors',
  'NoWarn',
  'WarningLevel',
  'DefineConstants',
  'Optimize',
  'OutputPath',
  'BaseOutputPath',
  'GenerateDocumentationFile',
  'DocumentationFile',
  'DebugType',
  'DebugSymbols',
  'EnableNETAnalyzers',
  'AnalysisLevel',
  'EnforceCodeStyleInBuild',
  'PackageId',
  'Version',
  'Title',
  'Authors',
  'Description',
  'PackageTags',
  'PackageProjectUrl',
  'PackageLicenseExpression',
  'PackageLicenseFile',
  'PackageRequireLicenseAcceptance',
  'PackageIcon',
  'PackageReadmeFile',
  'PackageReleaseNotes',
  'RepositoryUrl',
  'RepositoryType',
  'GeneratePackageOnBuild',
  'IncludeSymbols',
  'SymbolPackageFormat',
  'SignAssembly',
  'AssemblyOriginatorKeyFile',
  'DelaySign',
  'PublicSign',
  'ProjectTypeGuids',
  'IISUrl',
  'UseIIS',
  'DevelopmentServerPort',
  'UseIISExpress',
  'IISExpressSSLPort',
  'Use64BitIISExpress',
  'IISExpressAnonymousAuthentication',
  'IISExpressWindowsAuthentication',
];

/** Settings of `WebProjectProperties` (ProjectExtensions), as the host's WebProjectSettings.cs. */
const WEB_SETTINGS = new Set([
  'IISUrl',
  'UseIIS',
  'DevelopmentServerPort',
  'AutoAssignPort',
  'DevelopmentServerVPath',
]);
const WEB_BLOCK = /(<WebProjectProperties>)([\s\S]*?)(\n[ \t]*<\/WebProjectProperties>)/;

function webSetting(text: string, name: string): { raw: string; line: number } | null {
  const block = WEB_BLOCK.exec(text);
  if (!block) return null;
  const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(block[2]);
  if (!match) return null;
  const at = block.index + block[1].length + match.index;
  return { raw: unescape(match[1]), line: lineAt(text, at) };
}

function setWebSetting(text: string, name: string, value: string | null): string {
  const block = WEB_BLOCK.exec(text);
  if (!block) return text;
  const element = new RegExp(`\\n[ \\t]*<${name}>[^<]*</${name}>`);
  let body = block[2];
  if (element.test(body))
    body =
      value === null
        ? body.replace(element, '')
        : body.replace(
            new RegExp(`<${name}>[^<]*</${name}>`),
            `<${name}>${escape(value)}</${name}>`,
          );
  else if (value !== null) body += `\n          <${name}>${escape(value)}</${name}>`;
  return (
    text.slice(0, block.index) +
    block[1] +
    body +
    text.slice(block.index + block[1].length + block[2].length)
  );
}
const PER_CONFIGURATION = new Set([
  'DefineConstants',
  'Optimize',
  'TreatWarningsAsErrors',
  'WarningsAsErrors',
  'NoWarn',
  'DebugType',
  'DebugSymbols',
  'PlatformTarget',
  'Prefer32Bit',
  'CheckForOverflowUnderflow',
  'OutputPath',
]);
const PROPS = 'Directory.Build.props';

// ── The property groups of a project file ─────────────────────────────────────────────────

interface Group {
  /** Index of `<PropertyGroup`, of the start of its content, and of `</PropertyGroup>`. */
  start: number;
  body: number;
  end: number;
  /** Build type of a `'$(Configuration)' == 'X'` condition, '' unconditioned, null any other. */
  configuration: string | null;
}

/** Configuration of a condition, as the host's `ConfigurationOf`. */
function configurationOf(condition: string | undefined): string | null {
  if (!condition) return '';
  const match =
    /^\s*'\s*\$\(Configuration\)\s*(\|\s*\$\(Platform\)\s*)?'\s*==\s*'([^'|]+)(\|[^']*)?'\s*$/i.exec(
      condition,
    );
  return match ? match[2].trim() : null;
}

function groups(text: string): Group[] {
  const out: Group[] = [];
  const pattern = /<PropertyGroup(?:\s+Condition="([^"]*)")?\s*>/g;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const end = text.indexOf('</PropertyGroup>', m.index);
    if (end < 0) break;
    out.push({
      start: m.index,
      body: m.index + m[0].length,
      end,
      configuration: configurationOf(m[1]),
    });
  }
  return out;
}

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length;

/** Definitions of a property in a file: value, line, configuration ('' for all). */
function definitions(text: string, name: string) {
  const out: { raw: string; line: number; configuration: string }[] = [];
  for (const group of groups(text)) {
    if (group.configuration === null) continue;
    const pattern = new RegExp(`<${name}>([^<]*)</${name}>`, 'g');
    const body = text.slice(group.body, group.end);
    for (let m = pattern.exec(body); m; m = pattern.exec(body))
      out.push({
        raw: unescape(m[1]),
        line: lineAt(text, group.body + m.index),
        configuration: group.configuration,
      });
  }
  return out;
}

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (value: string) =>
  value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Sets, or removes (`value` null), a property in a file: every configuration or one. */
function setProperty(
  text: string,
  name: string,
  value: string | null,
  configuration?: string,
): string {
  const element = new RegExp(`\\n[ \\t]*<${name}>[^<]*</${name}>[^\\n]*`);
  const wanted = (g: Group) =>
    configuration === undefined ? g.configuration !== null : g.configuration === configuration;
  // From the end, so that the indices of the groups before stay right.
  let found = false;
  for (const group of groups(text).reverse()) {
    if (!wanted(group)) continue;
    const body = text.slice(group.body, group.end);
    if (!element.test(body)) continue;
    found ||= group.configuration === (configuration ?? '');
    const next =
      value === null
        ? body.replace(element, '')
        : body.replace(
            new RegExp(`<${name}>[^<]*</${name}>`),
            `<${name}>${escape(value)}</${name}>`,
          );
    text = text.slice(0, group.body) + next + text.slice(group.end);
  }
  text = dropEmptyGroups(text);
  if (found || value === null) return text;
  const target = groups(text).find((g) => g.configuration === (configuration ?? ''));
  const line = `    <${name}>${escape(value)}</${name}>\n  `;
  if (target) {
    const before = text.slice(0, target.end).replace(/[ \t]*$/, '');
    return `${before}${line}${text.slice(target.end)}`;
  }
  // A new group after the last one (first in the file if there is none).
  const condition = configuration ? ` Condition="'$(Configuration)' == '${configuration}'"` : '';
  const block = `\n  <PropertyGroup${condition}>\n${line}</PropertyGroup>`;
  const last = groups(text).at(-1);
  const at = last ? last.end + '</PropertyGroup>'.length : text.indexOf('>') + 1;
  return text.slice(0, at) + block + text.slice(at);
}

function dropEmptyGroups(text: string): string {
  return text.replace(/\n[ \t]*<PropertyGroup[^>]*>\s*<\/PropertyGroup>/g, '');
}

/** Renames the unconditioned `from` element (single ↔ multi-targeting), as the host. */
function rename(text: string, from: string, to: string): string {
  if (definitions(text, to).some((d) => d.configuration === '')) return text;
  return text.replace(new RegExp(`<${from}>([^<]*)</${from}>`), `<${to}>$1</${to}>`);
}

/** `..\X\X.csproj` items of a project file, `/` separators. */
function references(text: string): string[] {
  return [...text.matchAll(/<ProjectReference\s+Include="([^"]+)"/g)].map((m) =>
    m[1].replace(/\\/g, '/'),
  );
}

function addReference(text: string, reference: string): string {
  const include = reference.replace(/\//g, '\\');
  const line = `    <ProjectReference Include="${include}" />\n  `;
  const existing =
    /<ItemGroup>(?:(?!<\/ItemGroup>)[\s\S])*<ProjectReference[\s\S]*?(<\/ItemGroup>)/.exec(text);
  if (existing) {
    const end = existing.index + existing[0].length - '</ItemGroup>'.length;
    return `${text.slice(0, end).replace(/[ \t]*$/, '')}${line}${text.slice(end)}`;
  }
  const end = text.lastIndexOf('</Project>');
  return `${text.slice(0, end)}  <ItemGroup>\n${line}</ItemGroup>\n${text.slice(end)}`;
}

function removeReference(text: string, reference: string): string {
  const same = (include: string) =>
    include.replace(/\\/g, '/').toLowerCase() === reference.replace(/\\/g, '/').toLowerCase();
  const next = text.replace(
    /\n[ \t]*<ProjectReference\s+Include="([^"]+)"\s*\/>/g,
    (line, include: string) => (same(include) ? '' : line),
  );
  return next.replace(/\n[ \t]*<ItemGroup>\s*<\/ItemGroup>/g, '');
}

// ── Assembly and COM references (issue #65), as the host's `AddAssembly` / `RemoveAssembly` ──

const ASSEMBLY_ITEM =
  /\n([ \t]*)<(Reference|COMReference|COMFileReference)\s+Include="([^"]+)"\s*(?:\/>|>([\s\S]*?)<\/\2>)/g;
const simpleName = (include: string) => include.split(',')[0].trim().toLowerCase();

// Path helpers of lib/explorerTree.ts and lib/references.ts: an engine depends on no module of
// the "app" chunk (vite.config.ts, scripts/check-bundle.mjs).
const dirOf = (path: string) => path.split('/').slice(0, -1).join('/');
function joinPath(dir: string, path: string): string {
  const parts = dir ? dir.split('/') : [];
  for (const part of path.replace(/\\/g, '/').split('/'))
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  return parts.join('/');
}
function relativePath(from: string, to: string): string {
  const a = from ? from.split('/') : [];
  const b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => '..'), ...b.slice(same)].join('/');
}

/** The assembly and COM references of a project file, as the evaluation reports them. */
export function demoAssemblies(text: string): EvaluatedAssembly[] {
  return [...text.matchAll(ASSEMBLY_ITEM)].map((m) => {
    const hint = /<HintPath>([^<]+)<\/HintPath>/.exec(m[4] ?? '')?.[1];
    return {
      include: m[3],
      ...(hint ? { hintPath: hint.replace(/\\/g, '/') } : {}),
      com: m[2] !== 'Reference',
      inProject: true,
    };
  });
}

/** References an assembly file of the workspace (`file` relative to the root). */
function addAssembly(text: string, project: string, file: string): string {
  const name = file
    .split('/')
    .pop()!
    .replace(/\.[^.]+$/, '');
  const hint = relativePath(dirOf(project), file).replace(/\//g, '\\');
  const without = removeAssembly(text, name);
  const block = `    <Reference Include="${name}">\n      <HintPath>${hint}</HintPath>\n    </Reference>\n  `;
  const group = /<ItemGroup>(?:(?!<\/ItemGroup>)[\s\S])*<Reference\s[\s\S]*?(<\/ItemGroup>)/.exec(
    without,
  );
  if (group) {
    const end = group.index + group[0].length - '</ItemGroup>'.length;
    return `${without.slice(0, end).replace(/[ \t]*$/, '')}${block}${without.slice(end)}`;
  }
  const end = without.lastIndexOf('</Project>');
  return `${without.slice(0, end)}  <ItemGroup>\n${block}</ItemGroup>\n${without.slice(end)}`;
}

/** Removes the assembly or COM references of that name (full or simple). */
function removeAssembly(text: string, include: string): string {
  const next = text.replace(ASSEMBLY_ITEM, (item, _indent, _type, name: string) =>
    simpleName(name) === simpleName(include) ? '' : item,
  );
  return next.replace(/\n[ \t]*<ItemGroup>\s*<\/ItemGroup>/g, '');
}

// ── Values and origins ────────────────────────────────────────────────────────────────────

const nameOf = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/, '');

/** What the SDK defines when the files do not. */
function sdkDefault(
  name: string,
  project: string,
  sdk: string,
  configuration: string,
): string | undefined {
  switch (name) {
    case 'AssemblyName':
    case 'RootNamespace':
    case 'PackageId':
    case 'Authors':
      return nameOf(project);
    case 'OutputType':
      return sdk.endsWith('.Web') ? 'Exe' : 'Library';
    case 'Configurations':
      return 'Debug;Release';
    case 'Version':
      return '1.0.0';
    case 'Optimize':
      return configuration === 'Release' ? 'true' : 'false';
    case 'DefineConstants':
      return `TRACE;${configuration.toUpperCase()};NET;NET9_0;NETCOREAPP`;
    case 'NoWarn':
      return '1701;1702';
    case 'GeneratePackageOnBuild':
      return 'false';
    case 'LangVersion':
      return '13.0';
    default:
      return undefined;
  }
}

interface Files {
  root: string;
  project: string;
  projectText: string;
  props?: string;
}

/** A property in one configuration: the project, then `Directory.Build.props`, then the SDK. */
function describe(files: Files, sdk: string, name: string, configuration: string): PropertyValue {
  if (WEB_SETTINGS.has(name)) {
    const found = webSetting(files.projectText, name);
    return found
      ? {
          value: found.raw || undefined,
          raw: found.raw,
          origin: { kind: 'project', file: `${files.root}/${files.project}`, line: found.line },
        }
      : { origin: { kind: 'none' } };
  }
  const layers: { kind: PropertyOriginKind; path: string; text: string | undefined }[] = [
    { kind: 'project', path: files.project, text: files.projectText },
    { kind: 'import', path: PROPS, text: files.props },
  ];
  const fallback = sdkDefault(name, files.project, sdk, configuration);
  const resolve = (index: number): PropertyValue => {
    for (let i = index; i < layers.length; i++) {
      const { kind, path, text } = layers[i];
      if (!text) continue;
      const found = definitions(text, name).filter(
        (d) => d.configuration === '' || d.configuration === configuration,
      );
      const definition = found.find((d) => d.configuration === configuration) ?? found.at(-1);
      if (!definition) continue;
      const below = resolve(i + 1).value ?? '';
      const value = definition.raw
        .replace(new RegExp(`\\$\\(${name}\\)`, 'gi'), below)
        .replace(/^;+/, '');
      return {
        value: value || undefined,
        raw: definition.raw,
        origin: {
          kind,
          file: `${files.root}/${path}`,
          line: definition.line,
          ...(definition.configuration
            ? { condition: `'$(Configuration)' == '${definition.configuration}'` }
            : {}),
        },
      };
    }
    return fallback === undefined
      ? { origin: { kind: 'none' } }
      : {
          value: fallback,
          origin: {
            kind: 'sdk',
            file: '/usr/share/dotnet/sdk/9.0.306/Sdks/Microsoft.NET.Sdk/targets/Microsoft.NET.Sdk.targets',
          },
        };
  };
  return resolve(0);
}

async function filesOf(root: string, project: string): Promise<Files> {
  const projectText = await demoContent(root, project);
  if (projectText === undefined) throw { code: 'not-found', subject: project };
  const props = DEMO_FILES[root]?.some((f) => f.path === PROPS)
    ? await demoContent(root, PROPS)
    : undefined;
  return { root, project, projectText, props };
}

function read(files: Files): ProjectProperties {
  const sdk = /<Project\s+Sdk="([^"]+)"/.exec(files.projectText)?.[1];
  const configurations = ['Debug', 'Release'];
  const properties: ProjectProperty[] = NAMES.map((name) => {
    const main = describe(files, sdk ?? '', name, 'Debug');
    return {
      name,
      ...main,
      ...(PER_CONFIGURATION.has(name)
        ? {
            configurations: Object.fromEntries(
              configurations.map((c) => [c, describe(files, sdk ?? '', name, c)]),
            ),
          }
        : {}),
    };
  });
  const evaluation = demoEvaluationOf(files.root, files.project);
  return {
    path: `${files.root}/${files.project}`,
    sdkStyle: !!sdk,
    sdk,
    configurations,
    properties,
    projectReferences: references(files.projectText).map((path) => ({ path, inProject: true })),
    packages: (evaluation?.packageReferences ?? []).map((p) => ({ ...p })),
    packagesConfig: false,
    imports: files.props ? [`${files.root}/${PROPS}`] : [],
    durationMs: 180,
  };
}

const rootOf = (solutionPath: string) => solutionPath.split('/').slice(0, -1).join('/');

export async function demoProjectProperties(
  solutionPath: string,
  project: string,
): Promise<ProjectProperties> {
  await sleep(350);
  return read(await filesOf(rootOf(solutionPath), project));
}

export async function demoSetProjectProperties(
  solutionPath: string,
  project: string,
  edit: ProjectEdit,
): Promise<ProjectEditResult> {
  await sleep(300);
  const root = rootOf(solutionPath);
  const files = await filesOf(root, project);
  const texts = new Map<string, string>([[project, files.projectText]]);
  if (files.props !== undefined) texts.set(PROPS, files.props);
  const relative = (file: string) =>
    file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
  // Where each change goes: the file asked, where it is defined (for its configuration), the project.
  const target = (name: string, configuration: string | undefined, file: string | undefined) => {
    if (file) {
      const path = relative(file);
      if (!texts.has(path))
        throw {
          code: 'dotnet-host-failed',
          subject: 'project/setProperties',
          detail: `not a file of this project: ${file}`,
        };
      return path;
    }
    const origin = describe(files, '', name, configuration ?? 'Debug').origin;
    if (origin.kind !== 'import') return project;
    return configuration && !origin.condition ? project : PROPS;
  };
  const planned = edit.changes.map((c) => ({
    ...c,
    path: target(c.name, c.configuration, c.file),
  }));
  for (const change of planned) {
    const counterpart =
      change.name === 'TargetFramework'
        ? 'TargetFrameworks'
        : change.name === 'TargetFrameworks'
          ? 'TargetFramework'
          : null;
    if (
      counterpart &&
      change.value !== null &&
      planned.some((o) => o.name === counterpart && o.value === null && o.path === change.path)
    )
      texts.set(change.path, rename(texts.get(change.path)!, counterpart, change.name));
  }
  for (const change of planned)
    texts.set(
      change.path,
      WEB_SETTINGS.has(change.name)
        ? setWebSetting(texts.get(change.path)!, change.name, change.value)
        : setProperty(texts.get(change.path)!, change.name, change.value, change.configuration),
    );
  let projectText = texts.get(project)!;
  for (const reference of edit.removeReferences)
    projectText = removeReference(projectText, reference);
  for (const reference of edit.addReferences)
    if (!references(projectText).some((r) => r.toLowerCase() === reference.toLowerCase()))
      projectText = addReference(projectText, reference);
  for (const include of edit.removeAssemblies ?? [])
    projectText = removeAssembly(projectText, include);
  for (const file of edit.addAssemblies ?? []) {
    // Absolute, or relative to the project directory: the file relative to the root.
    const path = file.startsWith(`${root}/`)
      ? file.slice(root.length + 1)
      : joinPath(dirOf(project), file);
    const fail = (detail: string) => ({
      code: 'dotnet-host-failed',
      subject: 'project/setProperties',
      detail,
    });
    if (!/\.(dll|exe|winmd)$/i.test(path)) throw fail(`not an assembly: ${file}`);
    if (!DEMO_FILES[root]?.some((f) => f.path === path)) throw fail(`file not found: ${file}`);
    projectText = addAssembly(projectText, project, path);
  }
  texts.set(project, projectText);

  const written: string[] = [];
  for (const [path, text] of texts) {
    const before = path === project ? files.projectText : files.props;
    if (text === before) continue;
    setContent(root, path, text);
    written.push(`${root}/${path}`);
  }
  demoFilesChanged(root, written.map(relative));
  const properties = read({ ...files, projectText, props: texts.get(PROPS) });
  // The explorer's Dependencies node and frameworks follow at the next evaluation.
  const value = (name: string) => properties.properties.find((p) => p.name === name)?.value;
  const frameworks = (value('TargetFrameworks') ?? value('TargetFramework') ?? '')
    .split(';')
    .filter(Boolean);
  const assemblies = demoAssemblies(projectText);
  patchDemoEvaluation(root, project, {
    // Only a change of properties moves them (a reference edit of a legacy project, whose
    // framework is `TargetFrameworkVersion`, keeps its evaluated framework).
    ...(edit.changes.length
      ? {
          targetFrameworks: frameworks,
          targetFramework: frameworks.length === 1 ? frameworks[0] : undefined,
          assemblyName: value('AssemblyName'),
          rootNamespace: value('RootNamespace'),
          outputType: value('OutputType'),
          langVersion: value('LangVersion'),
          nullable: value('Nullable'),
        }
      : {}),
    projectReferences: properties.projectReferences.map((r) => r.path),
    assemblyReferences: assemblies.length ? assemblies : undefined,
  });
  return { written, properties };
}

// ── Solution editing ──────────────────────────────────────────────────────────────────────

type Folder = Extract<SolutionNode, { type: 'folder' }>;

const invalid = (detail: string) => ({
  code: 'dotnet-host-failed',
  subject: 'solution/edit',
  detail,
});

const names = (path: string) => path.split('/').filter(Boolean);
const normalise = (path: string) => path.replace(/\\/g, '/').replace(/^\.\//, '');

function children(
  nodes: SolutionNode[],
  path: string | undefined,
  create: boolean,
): SolutionNode[] {
  let list = nodes;
  for (const name of names(path ?? '')) {
    let folder = list.find((n): n is Folder => n.type === 'folder' && n.name === name);
    if (!folder) {
      if (!create) throw invalid(`no such solution folder: ${path}`);
      folder = { type: 'folder', name, children: [] };
      list.push(folder);
    }
    list = folder.children;
  }
  return list;
}

/** Removes the node that `match` finds anywhere in the tree; returns it. */
function detach(
  nodes: SolutionNode[],
  match: (n: SolutionNode) => boolean,
): SolutionNode | undefined {
  const index = nodes.findIndex(match);
  if (index >= 0) return nodes.splice(index, 1)[0];
  for (const node of nodes)
    if (node.type === 'folder') {
      const found = detach(node.children, match);
      if (found) return found;
    }
  return undefined;
}

function folderNode(nodes: SolutionNode[], path: string): Folder {
  const parent = children(nodes, `/${names(path).slice(0, -1).join('/')}/`, false);
  const folder = parent.find(
    (n): n is Folder => n.type === 'folder' && n.name === names(path).at(-1),
  );
  if (!folder) throw invalid(`no such solution folder: ${path}`);
  return folder;
}

const KINDS: Record<string, ProjectKind> = {
  csproj: 'c-sharp',
  fsproj: 'f-sharp',
  vbproj: 'visual-basic',
};

function hasProject(nodes: SolutionNode[], path: string): boolean {
  return nodes.some((n) =>
    n.type === 'project'
      ? n.path.toLowerCase() === path.toLowerCase()
      : n.type === 'folder' && hasProject(n.children, path),
  );
}

function apply(nodes: SolutionNode[], operation: SolutionOperation) {
  switch (operation.op) {
    case 'addProject': {
      const path = normalise(operation.project);
      if (hasProject(nodes, path)) throw invalid(`already in the solution: ${path}`);
      const extension = path.split('.').pop() ?? '';
      children(nodes, operation.to, true).push({
        type: 'project',
        name: nameOf(path),
        path,
        kind: KINDS[extension] ?? 'other',
      });
      break;
    }
    case 'removeProject': {
      const path = normalise(operation.project);
      if (!detach(nodes, (n) => n.type === 'project' && n.path === path))
        throw invalid(`not in the solution: ${path}`);
      break;
    }
    case 'addFolder': {
      const parts = names(operation.folder);
      const parent = children(nodes, `/${parts.slice(0, -1).join('/')}/`, true);
      if (parent.some((n) => n.type === 'folder' && n.name === parts.at(-1)))
        throw invalid(`folder already exists: ${operation.folder}`);
      parent.push({ type: 'folder', name: parts.at(-1)!, children: [] });
      break;
    }
    case 'renameFolder': {
      const folder = folderNode(nodes, operation.folder);
      const parent = children(nodes, `/${names(operation.folder).slice(0, -1).join('/')}/`, false);
      if (
        parent.some(
          (n) =>
            n !== folder &&
            n.type === 'folder' &&
            n.name.toLowerCase() === operation.name.toLowerCase(),
        )
      )
        throw invalid(`folder already exists: ${operation.name}`);
      folder.name = operation.name.trim();
      break;
    }
    case 'removeFolder': {
      const folder = folderNode(nodes, operation.folder);
      detach(nodes, (n) => n === folder);
      break;
    }
    case 'move': {
      const to = operation.to ?? '';
      if ('folder' in operation) {
        if (to.startsWith(operation.folder)) throw invalid('a folder cannot move into itself');
        const folder = folderNode(nodes, operation.folder);
        const target = children(nodes, to, false);
        detach(nodes, (n) => n === folder);
        target.push(folder);
      } else {
        const path = normalise(operation.project);
        const target = children(nodes, to, false);
        const project = detach(nodes, (n) => n.type === 'project' && n.path === path);
        if (!project) throw invalid(`not in the solution: ${path}`);
        target.push(project);
      }
      break;
    }
    case 'addFile': {
      const list = children(nodes, operation.folder, true);
      const path = normalise(operation.file);
      if (!list.some((n) => n.type === 'file' && n.path === path))
        list.push({ type: 'file', path });
      break;
    }
    case 'removeFile': {
      const list = children(nodes, operation.folder, false);
      const index = list.findIndex(
        (n) => n.type === 'file' && n.path === normalise(operation.file),
      );
      if (index < 0) throw invalid(`not in the folder: ${operation.file}`);
      list.splice(index, 1);
      break;
    }
  }
}

export function demoSolution(solutionPath: string): Workspace {
  const workspace = DEMO_WORKSPACES.find((w) => w.path === solutionPath);
  if (!workspace || (workspace.kind !== 'sln' && workspace.kind !== 'slnx'))
    throw { code: 'not-found', subject: solutionPath };
  return workspace;
}

/** Project Dependencies set in the demo solutions, by solution then project. */
const DEPENDENCIES = new Map<string, Map<string, string[]>>();

/** `solution/load` of a demo solution: its projects, with the dependencies set in it. */
export async function demoSolutionProjects(solutionPath: string): Promise<SolutionProjectInfo[]> {
  await sleep(120);
  const workspace = demoSolution(solutionPath);
  const set = DEPENDENCIES.get(solutionPath);
  const out: SolutionProjectInfo[] = [];
  const visit = (nodes: SolutionNode[]) => {
    for (const node of nodes)
      if (node.type === 'folder') visit(node.children);
      else if (node.type === 'project' && node.kind !== 'web-site')
        out.push({ path: node.path, name: node.name, dependencies: set?.get(node.path) ?? [] });
  };
  visit(workspace.solution.nodes);
  return out;
}

export async function demoEditSolution(solutionPath: string, operations: SolutionOperation[]) {
  await sleep(200);
  const workspace = demoSolution(solutionPath);
  // All or nothing, as the host (it writes once at the end).
  const nodes = structuredClone(workspace.solution.nodes);
  for (const operation of operations) {
    if (operation.op !== 'setDependencies') continue;
    if (operation.dependencies.includes(operation.project))
      throw invalid('a project cannot depend on itself');
    const set = DEPENDENCIES.get(solutionPath) ?? new Map<string, string[]>();
    DEPENDENCIES.set(solutionPath, set);
    set.set(operation.project, [...operation.dependencies]);
  }
  for (const operation of operations)
    if (operation.op !== 'setDependencies') apply(nodes, operation);
  workspace.solution.nodes = nodes;
  demoFilesChanged(workspace.root, [workspace.path.slice(workspace.root.length + 1)]);
}

// What `dotnet new list --type project` prints with the SDK 9, the Aspire and MAUI workloads and
// a community template (Avalonia, generic icon), sorted by name as `list_templates` does.
const TEMPLATES: ProjectTemplate[] = [
  {
    name: '.NET Aspire App Host',
    shortName: 'aspire-apphost',
    languages: ['C#'],
    tags: ['Common', '.NET Aspire', 'Cloud'],
  },
  {
    name: '.NET MAUI App',
    shortName: 'maui',
    languages: ['C#'],
    tags: ['MAUI', 'Android', 'iOS', 'macOS', 'Mac Catalyst', 'Windows'],
  },
  { name: 'ASP.NET Core Empty', shortName: 'web', languages: ['C#', 'F#'], tags: ['Web', 'Empty'] },
  {
    name: 'ASP.NET Core gRPC Service',
    shortName: 'grpc',
    languages: ['C#'],
    tags: ['Web', 'gRPC', 'API', 'Service'],
  },
  {
    name: 'ASP.NET Core Web API',
    shortName: 'webapi',
    languages: ['C#', 'F#'],
    tags: ['Web', 'Web API', 'API', 'Service'],
  },
  {
    name: 'ASP.NET Core Web App (Model-View-Controller)',
    shortName: 'mvc',
    languages: ['C#', 'F#'],
    tags: ['Web', 'MVC'],
  },
  {
    name: 'ASP.NET Core Web App (Razor Pages)',
    shortName: 'webapp',
    languages: ['C#'],
    tags: ['Web', 'MVC', 'Razor Pages'],
  },
  {
    name: 'Avalonia App',
    shortName: 'avalonia.app',
    languages: ['C#', 'F#'],
    tags: ['Desktop', 'Xaml', 'Avalonia'],
  },
  {
    name: 'Blazor Web App',
    shortName: 'blazor',
    languages: ['C#'],
    tags: ['Web', 'Blazor', 'WebAssembly'],
  },
  {
    name: 'Class Library',
    shortName: 'classlib',
    languages: ['C#', 'F#', 'VB'],
    tags: ['Common', 'Library'],
  },
  {
    name: 'Console App',
    shortName: 'console',
    languages: ['C#', 'F#', 'VB'],
    tags: ['Common', 'Console'],
  },
  {
    name: 'MSTest Test Project',
    shortName: 'mstest',
    languages: ['C#', 'F#', 'VB'],
    tags: ['Test', 'MSTest'],
  },
  {
    name: 'NUnit 3 Test Project',
    shortName: 'nunit',
    languages: ['C#', 'F#', 'VB'],
    tags: ['Test', 'NUnit'],
  },
  {
    name: 'Razor Class Library',
    shortName: 'razorclasslib',
    languages: ['C#'],
    tags: ['Web', 'Razor', 'Library'],
  },
  {
    name: 'Windows Forms App',
    shortName: 'winforms',
    languages: ['C#', 'VB'],
    tags: ['Common', 'WinForms'],
  },
  {
    name: 'Worker Service',
    shortName: 'worker',
    languages: ['C#', 'F#'],
    tags: ['Common', 'Worker', 'Web'],
  },
  {
    name: 'WPF Application',
    shortName: 'wpf',
    languages: ['C#', 'VB'],
    tags: ['Common', 'WPF'],
  },
  {
    name: 'xUnit Test Project',
    shortName: 'xunit',
    languages: ['C#', 'F#', 'VB'],
    tags: ['Test', 'xUnit'],
  },
];

export async function demoProjectTemplates(): Promise<ProjectTemplate[]> {
  await sleep(500);
  return structuredClone(TEMPLATES);
}

export async function demoNewProject(solutionPath: string, spec: NewProjectSpec): Promise<string> {
  await sleep(900);
  const workspace = demoSolution(solutionPath);
  const template = TEMPLATES.find((t) => t.shortName === spec.template);
  if (!template)
    throw {
      code: 'dotnet-command-failed',
      subject: 'dotnet new',
      detail: `No template found: ${spec.template}`,
    };
  const language = spec.language ?? template.languages[0];
  const extension = language === 'F#' ? 'fsproj' : language === 'VB' ? 'vbproj' : 'csproj';
  const dir = normalise(spec.directory).replace(/\/+$/, '');
  const project = `${dir}/${spec.name}.${extension}`;
  const web = template.tags.includes('Web');
  const test = template.tags.includes('Test');
  await demoFs.createFile(
    workspace.root,
    project,
    `<Project Sdk="${web ? 'Microsoft.NET.Sdk.Web' : 'Microsoft.NET.Sdk'}">

  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>${template.shortName === 'console' ? '\n    <OutputType>Exe</OutputType>' : ''}${test ? '\n    <IsPackable>false</IsPackable>' : ''}
  </PropertyGroup>

</Project>
`,
  );
  const source =
    language === 'F#'
      ? 'Library.fs'
      : language === 'VB'
        ? 'Class1.vb'
        : web || template.shortName === 'console'
          ? 'Program.cs'
          : 'Class1.cs';
  await demoFs.createFile(workspace.root, `${dir}/${source}`, `// ${template.name}\n`);
  patchDemoEvaluation(workspace.root, project, {
    targetFrameworks: ['net9.0'],
    targetFramework: 'net9.0',
    outputType: web || template.shortName === 'console' ? 'Exe' : 'Library',
    assemblyName: spec.name,
    rootNamespace: spec.name,
  });
  await demoEditSolution(solutionPath, [
    { op: 'addProject', project, ...(spec.folder ? { to: spec.folder } : {}) },
  ]);
  return project;
}

export async function demoMigrateSolution(solutionPath: string): Promise<string> {
  await sleep(500);
  const workspace = demoSolution(solutionPath);
  if (workspace.kind !== 'sln')
    throw { code: 'invalid-data', subject: solutionPath, detail: 'not a .sln' };
  const path = solutionPath.replace(/\.sln$/i, '.slnx');
  if (DEMO_WORKSPACES.some((w) => w.path === path)) throw { code: 'already-exists', subject: path };
  const slnx: Workspace = { ...structuredClone(workspace), kind: 'slnx', path };
  (DEMO_WORKSPACES as Workspace[]).push(slnx);
  await demoFs.createFile(
    workspace.root,
    path.slice(workspace.root.length + 1),
    '<Solution>\n  <!-- Converted from the .sln by Baku’s demo. -->\n</Solution>\n',
  );
  return path;
}

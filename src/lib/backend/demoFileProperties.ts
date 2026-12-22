/*
 * Demo engine: properties of a file of a project, as the workspace host's `FileProperties.cs`:
 * read from the items of the demo project files with the SDK's globs behind, written with the
 * same elements (an `Update` when the globs give the item, else a `Remove` and an `Include`).
 */
import type {
  FileMetadata,
  FileProperties,
  FilePropertiesEdit,
  FilePropertiesResult,
} from '../types';
import { demoContent, isFile, setContent } from './demoFs';
import { demoFilesChanged } from './demoWatch';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ACTIONS = ['None', 'Compile', 'Content', 'EmbeddedResource', 'AdditionalFiles'];
const METADATA: FileMetadata[] = [
  'CopyToOutputDirectory',
  'Generator',
  'CustomToolNamespace',
  'LogicalName',
];

const directory = (path: string) => path.split('/').slice(0, -1).join('/');
const nameOf = (path: string) => path.split('/').pop()!;
const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (value: string) =>
  value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** An item element with one path, on lines of its own. */
const ITEM = /\n[ \t]*<(\w+)\s+(Include|Update|Remove)="([^"*]+)"\s*(?:\/>|>([\s\S]*?)<\/\1>)/g;

interface Item {
  action: string;
  metadata: Partial<Record<FileMetadata, string>>;
}

/** What the SDK's globs make of a file; a classic project includes nothing by itself. */
function globbed(text: string, file: string): Item | null {
  const sdk = /<Project\s+Sdk="([^"]+)"/.exec(text)?.[1];
  if (!sdk || /^(bin|obj)\//.test(file)) return null;
  const action = /\.cs$/i.test(file)
    ? 'Compile'
    : /\.resx$/i.test(file)
      ? 'EmbeddedResource'
      : sdk.endsWith('.Web') && /(^wwwroot\/|\.(json|config|cshtml|razor)$)/i.test(file)
        ? 'Content'
        : 'None';
  return { action, metadata: {} };
}

const sameFile = (include: string, file: string) =>
  unescape(include).replace(/\\/g, '/').toLowerCase() === file.toLowerCase();

/** The item of a file: the globs, then the elements of the project file, in order. */
function itemOf(text: string, file: string): { item: Item | null; line?: number } {
  let item = globbed(text, file);
  let line: number | undefined;
  for (const m of text.matchAll(ITEM)) {
    const [, type, operation, include, body = ''] = m;
    if (!sameFile(include, file)) continue;
    const metadata = Object.fromEntries(
      METADATA.flatMap((name) => {
        const value = new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1];
        return value ? [[name, unescape(value)]] : [];
      }),
    );
    if (operation === 'Include') item = { action: type, metadata };
    else if (item?.action !== type) continue;
    else if (operation === 'Remove') item = null;
    else item = { action: type, metadata: { ...item.metadata, ...metadata } };
    line = text.slice(0, m.index + 1).split('\n').length;
  }
  return { item, line };
}

/** Name of the path as an embedded resource, as the host's `ManifestName` (common cases). */
function manifestName(text: string, project: string, file: string): string | undefined {
  const name = nameOf(file);
  if (/\.[a-z]{2}(-[A-Z]{2})?\.\w+$/.test(name)) return undefined;
  const namespace =
    /<RootNamespace>([^<]+)<\/RootNamespace>/.exec(text)?.[1] ??
    nameOf(project).replace(/\.\w+proj$/, '');
  const folders = file
    .split('/')
    .slice(0, -1)
    .map((f) => f.replace(/[^\w.]/g, '_').replace(/^(?=\d)/, '_'));
  return [namespace, ...folders, name.replace(/\.resx$/i, '')].join('.');
}

function read(root: string, project: string, file: string, text: string): FileProperties {
  const { item, line } = itemOf(text, file);
  const sdkStyle = /<Project\s+Sdk="/.test(text);
  const defaultManifestName = manifestName(text, project, file);
  const { CopyToOutputDirectory, Generator, CustomToolNamespace, LogicalName } =
    item?.metadata ?? {};
  return {
    project: `${root}/${project}`,
    file,
    sdkStyle,
    buildAction: item?.action,
    actions: ACTIONS,
    copyToOutputDirectory: CopyToOutputDirectory,
    generator: Generator,
    customToolNamespace: CustomToolNamespace,
    logicalName: LogicalName,
    defaultManifestName,
    manifestName:
      item?.action === 'EmbeddedResource' ? (LogicalName ?? defaultManifestName) : undefined,
    origin: line
      ? { kind: 'project', file: `${root}/${project}`, line }
      : { kind: item ? 'sdk' : 'none' },
  };
}

/** Writes the elements that make `wanted` of the file, after dropping those about it alone. */
function write(text: string, file: string, wanted: Item | null): string {
  const cleaned = text
    .replace(ITEM, (element: string, _type, _operation, include: string) =>
      sameFile(include, file) ? '' : element,
    )
    .replace(/\n[ \t]*<ItemGroup>\s*<\/ItemGroup>\n?/g, '');
  const base = globbed(cleaned, file);
  const path = escape(file.replace(/\//g, '\\'));
  const values = METADATA.flatMap((name) => {
    const value = wanted?.metadata[name];
    return value ? [`      <${name}>${escape(value)}</${name}>`] : [];
  });
  const element = (type: string, operation: string) =>
    values.length
      ? `    <${type} ${operation}="${path}">\n${values.join('\n')}\n    </${type}>`
      : `    <${type} ${operation}="${path}" />`;
  const lines: string[] = [];
  if (base && base.action !== wanted?.action) lines.push(`    <${base.action} Remove="${path}" />`);
  if (wanted && base?.action !== wanted.action) lines.push(element(wanted.action, 'Include'));
  else if (wanted && values.length) lines.push(element(wanted.action, 'Update'));
  if (!lines.length) return cleaned;
  const end = cleaned.lastIndexOf('</Project>');
  return `${cleaned.slice(0, end).trimEnd()}\n\n  <ItemGroup>\n${lines.join('\n')}\n  </ItemGroup>\n\n${cleaned.slice(end)}`;
}

const rootOf = (solutionPath: string) => directory(solutionPath);
const fail = (detail: string) => ({
  code: 'dotnet-host-failed',
  subject: 'project/fileProperties',
  detail,
});

async function load(solutionPath: string, project: string, file: string) {
  const root = rootOf(solutionPath);
  const text = await demoContent(root, project);
  if (text === undefined) throw { code: 'not-found', subject: project };
  if (!isFile(root, file)) throw { code: 'not-found', subject: file };
  const dir = directory(project);
  if (dir && !file.startsWith(`${dir}/`)) throw fail(`not in the project directory: ${file}`);
  return { root, text, relative: dir ? file.slice(dir.length + 1) : file };
}

export async function demoFileProperties(
  solutionPath: string,
  project: string,
  file: string,
): Promise<FileProperties> {
  await sleep(200);
  const { root, text, relative } = await load(solutionPath, project, file);
  return read(root, project, relative, text);
}

export async function demoSetFileProperties(
  solutionPath: string,
  project: string,
  file: string,
  edit: FilePropertiesEdit,
): Promise<FilePropertiesResult> {
  await sleep(200);
  const { root, text, relative } = await load(solutionPath, project, file);
  const { item } = itemOf(text, relative);
  const action = edit.buildAction ?? item?.action ?? '';
  const metadata = { ...item?.metadata };
  for (const [name, value] of Object.entries(edit.metadata ?? {}) as [FileMetadata, string][])
    if (value) metadata[name] = value;
    else delete metadata[name];
  if (action !== 'EmbeddedResource') delete metadata.LogicalName;
  const next = write(text, relative, action ? { action, metadata } : null);
  if (next !== text) {
    setContent(root, project, next);
    demoFilesChanged(root, [project]);
  }
  return {
    written: next === text ? [] : [`${root}/${project}`],
    properties: read(root, project, relative, next),
  };
}

/** Lists new files in a classic project; an SDK-style one has its globs. */
export async function demoIncludeFiles(solutionPath: string, project: string, files: string[]) {
  const root = rootOf(solutionPath);
  let text = await demoContent(root, project);
  if (text === undefined || /<Project\s+Sdk="/.test(text)) return;
  const before = text;
  for (const file of files) {
    const relative = file.slice(directory(project).length + 1);
    if (itemOf(text, relative).item) continue;
    const action = /\.cs$/i.test(file)
      ? 'Compile'
      : /\.resx$/i.test(file)
        ? 'EmbeddedResource'
        : 'Content';
    text = write(text, relative, { action, metadata: {} });
  }
  if (text === before) return;
  setContent(root, project, text);
  demoFilesChanged(root, [project]);
}

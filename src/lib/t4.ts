// T4 text templates (`.tt`, `.ttinclude`): their directives and blocks, what the editor offers
// while writing them (directives, attributes and values, with their documentation), the problems
// it marks (an unclosed block, a block inside a block, an unknown directive or attribute, a
// standard block after a class feature), the file a template generates, the templates a project
// declares (`TextTemplatingFileGenerator`, `TextTemplatingFilePreprocessor`), and the errors of
// `dotnet-t4` (Mono.TextTemplating). Pure, tested in t4.test.ts.

export type T4Directive = 'template' | 'parameter' | 'output' | 'assembly' | 'import' | 'include';

/** Attributes of each directive and their known values (empty: free text). */
export const T4_DIRECTIVES: Record<T4Directive, Record<string, readonly string[]>> = {
  template: {
    language: ['C#', 'VB'],
    hostspecific: ['true', 'false', 'trueFromBase'],
    debug: ['true', 'false'],
    inherits: [],
    culture: [],
    compilerOptions: [],
    linePragmas: ['true', 'false'],
    visibility: ['public', 'internal'],
  },
  parameter: { name: [], type: ['System.String', 'System.Int32', 'System.Boolean'] },
  output: {
    extension: ['.cs', '.txt', '.json', '.xml', '.sql', '.html', '.ts'],
    encoding: ['utf-8', 'us-ascii', 'utf-16'],
  },
  assembly: {
    name: ['System.Core', 'System.Xml', 'System.Xml.Linq', 'Newtonsoft.Json', '$(TargetPath)'],
  },
  import: { namespace: ['System.Linq', 'System.Text', 'System.IO', 'System.Collections.Generic'] },
  include: { file: [], once: ['true', 'false'] },
};

export const T4_DIRECTIVE_NAMES = Object.keys(T4_DIRECTIVES) as T4Directive[];

export type T4BlockKind = 'directive' | 'standard' | 'expression' | 'feature';

export interface T4Block {
  kind: T4BlockKind;
  /** Offsets of `<#` and after `#>` (the text's end for an unclosed block). */
  start: number;
  end: number;
  /** Offsets of the code inside (after `<#@`, `<#=`, `<#+` or `<#`). */
  codeStart: number;
  codeEnd: number;
  closed: boolean;
}

/** The blocks of a template, in order (`\<#` is an escaped delimiter, left as text). */
export function blocksOf(text: string): T4Block[] {
  const blocks: T4Block[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('<#', i);
    if (open < 0) break;
    if (open > 0 && text[open - 1] === '\\') {
      i = open + 2;
      continue;
    }
    const marker = text[open + 2];
    const kind: T4BlockKind =
      marker === '@'
        ? 'directive'
        : marker === '='
          ? 'expression'
          : marker === '+'
            ? 'feature'
            : 'standard';
    const codeStart = open + (kind === 'standard' ? 2 : 3);
    const close = text.indexOf('#>', codeStart);
    blocks.push({
      kind,
      start: open,
      end: close < 0 ? text.length : close + 2,
      codeStart,
      codeEnd: close < 0 ? text.length : close,
      closed: close >= 0,
    });
    if (close < 0) break;
    i = close + 2;
  }
  return blocks;
}

export interface T4DirectiveInfo {
  name: string;
  attributes: Record<string, string>;
  /** Offsets of the name, and of each attribute's name. */
  nameStart: number;
  attributeStarts: Record<string, number>;
  block: T4Block;
}

const ATTRIBUTE = /([A-Za-z][\w]*)\s*=\s*"([^"]*)"/g;

/** The directives of a template, with their attributes. */
export function directivesOf(text: string, blocks = blocksOf(text)): T4DirectiveInfo[] {
  return blocks
    .filter((b) => b.kind === 'directive')
    .map((block) => {
      const code = text.slice(block.codeStart, block.codeEnd);
      const name = /^\s*([A-Za-z]\w*)/.exec(code);
      const attributes: Record<string, string> = {};
      const attributeStarts: Record<string, number> = {};
      const rest = name ? code.slice(name[0].length) : code;
      const base = block.codeStart + (name ? name[0].length : 0);
      for (const match of rest.matchAll(ATTRIBUTE)) {
        attributes[match[1]] = match[2];
        attributeStarts[match[1]] = base + match.index;
      }
      return {
        name: name?.[1] ?? '',
        attributes,
        nameStart: block.codeStart + (name ? name[0].length - name[1].length : 0),
        attributeStarts,
        block,
      };
    });
}

/** The extension of the generated file (`output extension`, `.cs` by default as Visual Studio). */
export function outputExtension(text: string): string {
  const ext = directivesOf(text).find((d) => d.name.toLowerCase() === 'output')?.attributes
    .extension;
  if (!ext) return '.cs';
  return ext.startsWith('.') ? ext : `.${ext}`;
}

/** The file a template generates next to it (`Models.tt` → `Models.cs`). */
export function outputPathOf(template: string, text: string): string {
  return template.replace(/\.tt$/i, '') + outputExtension(text);
}

export type T4ProblemCode =
  | 'unclosed'
  | 'nested'
  | 'unknownDirective'
  | 'unknownAttribute'
  | 'afterFeature'
  | 'missingAttribute';

export interface T4Problem {
  code: T4ProblemCode;
  severity: 'error' | 'warning';
  start: number;
  end: number;
  /** The directive or attribute named in the message. */
  subject?: string;
}

/** Offset of a `<#` of code outside a string literal of its line, or -1. */
function nestedOpening(code: string): number {
  let from = 0;
  for (;;) {
    const at = code.indexOf('<#', from);
    if (at < 0) return -1;
    const lineStart = code.lastIndexOf('\n', at) + 1;
    const quotes = (code.slice(lineStart, at).match(/"/g) ?? []).length;
    if (quotes % 2 === 0) return at;
    from = at + 2;
  }
}

const REQUIRED: Partial<Record<T4Directive, string>> = {
  assembly: 'name',
  import: 'namespace',
  include: 'file',
  parameter: 'name',
};

/** Problems the editor marks before any transformation. */
export function problemsOf(text: string): T4Problem[] {
  const blocks = blocksOf(text);
  const problems: T4Problem[] = [];
  let feature = false;
  for (const block of blocks) {
    if (!block.closed)
      problems.push({
        code: 'unclosed',
        severity: 'error',
        start: block.start,
        end: block.start + 2,
      });
    // `<#` inside a block, outside a string of its line: a forgotten `#>`.
    const inner = block.closed ? nestedOpening(text.slice(block.codeStart, block.codeEnd)) : -1;
    if (inner >= 0) {
      const at = block.codeStart + inner;
      problems.push({ code: 'nested', severity: 'error', start: at, end: at + 2 });
    }
    if (block.kind === 'feature') feature = true;
    else if (block.kind === 'standard' && feature)
      problems.push({
        code: 'afterFeature',
        severity: 'error',
        start: block.start,
        end: Math.min(block.end, block.start + 2),
      });
  }
  for (const directive of directivesOf(text, blocks)) {
    const name = directive.name as T4Directive;
    const known = T4_DIRECTIVES[name];
    if (!known) {
      // Custom directives (`CleanupBehavior`, a directive processor's) are only warned about.
      if (directive.name)
        problems.push({
          code: 'unknownDirective',
          severity: 'warning',
          start: directive.nameStart,
          end: directive.nameStart + directive.name.length,
          subject: directive.name,
        });
      continue;
    }
    for (const [attribute, at] of Object.entries(directive.attributeStarts))
      if (!(attribute in known))
        problems.push({
          code: 'unknownAttribute',
          severity: 'warning',
          start: at,
          end: at + attribute.length,
          subject: attribute,
        });
    const required = REQUIRED[name];
    if (required && !(required in directive.attributes))
      problems.push({
        code: 'missingAttribute',
        severity: 'error',
        start: directive.nameStart,
        end: directive.nameStart + directive.name.length,
        subject: required,
      });
  }
  return problems.sort((a, b) => a.start - b.start);
}

export type T4Context =
  | { kind: 'text' }
  | { kind: 'code'; block: T4BlockKind }
  | { kind: 'directive' }
  | { kind: 'attribute'; directive: string; present: string[] }
  | { kind: 'value'; directive: string; attribute: string };

/** What the cursor is in: text, code, or a directive's name, attribute or value. */
export function contextAt(text: string, offset: number): T4Context {
  const block = blocksOf(text).find((b) => offset >= b.codeStart && offset <= b.codeEnd);
  if (!block) return { kind: 'text' };
  if (block.kind !== 'directive') return { kind: 'code', block: block.kind };
  const before = text.slice(block.codeStart, offset);
  const name = /^\s*([A-Za-z]\w*)\s/.exec(before);
  if (!name) return { kind: 'directive' };
  const value = /([A-Za-z]\w*)\s*=\s*"[^"]*$/.exec(before);
  if (value) return { kind: 'value', directive: name[1], attribute: value[1] };
  const present = [...text.slice(block.codeStart, block.codeEnd).matchAll(ATTRIBUTE)].map(
    (m) => m[1],
  );
  return { kind: 'attribute', directive: name[1], present };
}

/** A template a project transforms, and how. */
export interface DeclaredTemplate {
  /** Workspace path of the `.tt`. */
  path: string;
  /** Runtime template (`TextTemplatingFilePreprocessor`): a class, not a file. */
  preprocessed: boolean;
  /** `LastGenOutput`, relative to the template's folder. */
  lastGenOutput?: string;
  /** `CustomToolNamespace` of a runtime template. */
  namespace?: string;
}

const ITEM =
  /<(\w+)\s+(?:Include|Update)\s*=\s*"([^"]+\.tt)"([^>]*?)(?:\/>|>([\s\S]*?)<\/\1\s*>)/gi;

/** The templates of a project file that have Visual Studio's T4 custom tool. */
export function declaredTemplates(projectText: string, projectPath: string): DeclaredTemplate[] {
  const dir = projectPath.includes('/') ? projectPath.slice(0, projectPath.lastIndexOf('/')) : '';
  const found: DeclaredTemplate[] = [];
  for (const match of projectText.matchAll(ITEM)) {
    const body = `${match[3]} ${match[4] ?? ''}`;
    const generator =
      /Generator\s*(?:=\s*"|>)\s*(TextTemplatingFile(?:Generator|Preprocessor))/i.exec(body);
    if (!generator) continue;
    const element = (name: string) =>
      new RegExp(`<${name}>([^<]*)</${name}>|${name}\\s*=\\s*"([^"]*)"`, 'i').exec(body);
    const output = element('LastGenOutput');
    const namespace = element('CustomToolNamespace');
    const relative = match[2].replace(/\\/g, '/');
    found.push({
      path: dir ? `${dir}/${relative}` : relative,
      preprocessed: /Preprocessor$/i.test(generator[1]),
      lastGenOutput: (output?.[1] ?? output?.[2])?.trim() || undefined,
      namespace: (namespace?.[1] ?? namespace?.[2])?.trim() || undefined,
    });
  }
  return found;
}

/** An error of `dotnet-t4`: `<file>(12,5): ERROR: ; expected` (the file is a copy: its name only counts). */
export interface T4Error {
  fileName: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export function parseT4Error(line: string): T4Error | null {
  // dotnet-t4: `file(1,2): ERROR: …`; Visual Studio's TextTransform.exe: `file(1,2) : error : …`.
  const match = /^(.+?)\((\d+),(\d+)\)\s*:\s*(ERROR|WARNING|error|warning)\b[^:]*:\s*(.*)$/.exec(
    line.trim(),
  );
  if (!match) return null;
  return {
    fileName: match[1].split(/[\\/]/).pop() ?? match[1],
    line: Number(match[2]),
    column: Number(match[3]),
    severity: match[4].toLowerCase() === 'warning' ? 'warning' : 'error',
    message: match[5],
  };
}

/** `-I <folder>` of each include folder (Visual Studio's, `EF.Utility.CS.ttinclude`…). */
const includeArgs = (folders: readonly string[]) => folders.flatMap((f) => ['-I', f]);

/** Arguments of `t4` for a template (absolute path), in its folder. */
export function t4Args(
  template: string,
  declared?: DeclaredTemplate,
  rootNamespace?: string,
  includes: readonly string[] = [],
) {
  const name = template.split('/').pop()!.replace(/\.tt$/i, '');
  if (!declared?.preprocessed) return [...includeArgs(includes), template];
  const namespace = declared.namespace ?? rootNamespace;
  return [
    ...includeArgs(includes),
    template,
    `--class=${namespace ? `${namespace}.${name}` : name}`,
    `--out=${template.replace(/\.tt$/i, '.cs')}`,
  ];
}

/** Arguments of Visual Studio's `TextTransform.exe` for a template (absolute path). */
export const textTransformArgs = (template: string, includes: readonly string[]) => [
  ...includeArgs(includes),
  template,
];

/** A project file that is not SDK-style: its templates run on the .NET Framework. */
export const isLegacyProject = (projectText: string) =>
  !/<Project\b[^>]*\sSdk\s*=/i.test(projectText) &&
  !/<Sdk\s+Name\s*=/i.test(projectText) &&
  !/<Import\b[^>]*\sSdk\s*=/i.test(projectText);

/**
 * The file a template generates, for the staleness check before a build: `LastGenOutput`, or
 * the class of a runtime template; `null` when unknown.
 */
export function generatedFile(template: DeclaredTemplate): string | null {
  const dir = template.path.includes('/')
    ? template.path.slice(0, template.path.lastIndexOf('/') + 1)
    : '';
  if (template.lastGenOutput) return `${dir}${template.lastGenOutput.replace(/\\/g, '/')}`;
  return template.preprocessed ? template.path.replace(/\.tt$/i, '.cs') : null;
}

/*
 * Demo engine: simulated HTML, CSS (SCSS, Less) and JSON servers (issue #72), answering like
 * those of `vscode-langservers-extracted` (LSP shapes, their messages and codes): CSS property
 * names and values with their documentation, `Unknown property` and empty rule warnings; HTML
 * elements and attributes; JSON syntax errors (trailing commas, comments in plain JSON) and the
 * schemas the SchemaStore gives to well-known files (`package.json`, `tsconfig.json`,
 * `appsettings*.json`, `launchSettings.json`, `global.json`): key completion, enum values,
 * hovers, type and enum checks. Server keys `html`, `css`, `json`.
 * Only depends on types and engine modules (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type { LspEvent, LspTextChange, ToolStatus } from '../types';
import { demoPrettier } from './demoLanguages';
import { applyChanges, offsetAt, positionAt } from './demoLsp';

interface Position {
  line: number;
  character: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rangeOf = (text: string, start: number, end: number) => ({
  start: positionAt(text, start),
  end: positionAt(text, end),
});

const docs = new Map<string, { text: string; root: string }>();
const servers = new Map<string, Promise<void>>();
const listeners = new Set<(event: LspEvent) => void>();
let downloaded = false;
const emit = (event: LspEvent) => listeners.forEach((listener) => listener(event));
const docKey = (tabId: string, key: string, path: string) => `${tabId}\n${key}\n${path}`;
const languageOf = (key: string) => key.split('@')[0];
const NAMES: Record<string, string> = { html: 'HTML', css: 'CSS', json: 'JSON' };
/** Size of the package and its npm dependencies (src-tauri/tools.json). */
const DOWNLOAD = 13_225_759;

/* ── CSS ─────────────────────────────────────────────────────────────────── */

/** Properties offered, with VS Code's descriptions (CSS data of the language service). */
const CSS_PROPERTIES: Record<string, string> = {
  'align-items':
    'Aligns flex items along the cross axis of the current line of the flex container.',
  background: 'Shorthand property for setting most background properties at the same place.',
  'background-color': 'Sets the background color of an element.',
  border: 'Shorthand property for setting border width, style, and color.',
  'border-radius': 'Defines the radii of the outer border edge.',
  'box-shadow': 'Attaches one or more drop-shadows to the box.',
  color: 'Sets the color of an element’s text.',
  display:
    'In combination with float and position, determines the type of box or boxes that are generated for an element.',
  'font-family': 'Specifies a prioritized list of font family names or generic family names.',
  'font-size': 'Indicates the desired height of glyphs from the font.',
  'font-weight':
    'Specifies weight of glyphs in the font, their degree of blackness or stroke thickness.',
  gap: 'Shorthand that specifies the gutters between grid columns and grid rows in one declaration.',
  height: 'Specifies the height of the content area, padding area or border area of certain boxes.',
  'justify-content':
    'Aligns flex items along the main axis of the current line of the flex container.',
  margin: 'Shorthand property to set values for the thickness of the margin area.',
  opacity: 'Opacity of an element’s text, where 1 is opaque and 0 is entirely transparent.',
  outline: 'Shorthand property for ‘outline-style’, ‘outline-width’, and ‘outline-color’.',
  padding: 'Shorthand property to set values for the thickness of the padding area.',
  position: 'The position CSS property sets how an element is positioned in a document.',
  'text-align': 'Describes how inline contents of a block are horizontally aligned.',
  transition:
    'Shorthand property combines four of the transition properties into a single property.',
  width: 'Specifies the width of the content area, padding area or border area of certain boxes.',
};
const CSS_KNOWN = new Set([
  ...Object.keys(CSS_PROPERTIES),
  'animation',
  'bottom',
  'cursor',
  'flex',
  'flex-direction',
  'grid-template-columns',
  'left',
  'line-height',
  'list-style',
  'margin-top',
  'margin-bottom',
  'overflow',
  'right',
  'text-decoration',
  'top',
  'z-index',
]);
const CSS_VALUES: Record<string, string[]> = {
  display: ['block', 'flex', 'grid', 'inline', 'inline-block', 'none'],
  position: ['absolute', 'fixed', 'relative', 'static', 'sticky'],
  'text-align': ['center', 'end', 'justify', 'left', 'right', 'start'],
  'font-weight': ['bold', 'bolder', 'lighter', 'normal', '400', '600', '700'],
  'align-items': ['baseline', 'center', 'flex-end', 'flex-start', 'stretch'],
  'justify-content': ['center', 'flex-end', 'flex-start', 'space-around', 'space-between'],
};
const COLORS = ['currentColor', 'transparent', 'black', 'white', 'rebeccapurple', 'tomato'];

/** Declarations of a style sheet: name, its offsets, inside a rule. */
function declarations(text: string) {
  const out: { name: string; start: number; end: number }[] = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (depth > 0 && /[a-z-]/i.test(c) && /[{;\s]/.test(text[i - 1] ?? ' ')) {
      const match = /^([a-z-]+)\s*:(?![a-z-]*\s*[{,])/i.exec(text.slice(i));
      const line = text.slice(i, text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i));
      // A selector such as `a:hover {` is not a declaration.
      if (match && !/\{\s*$/.test(line)) {
        out.push({ name: match[1], start: i, end: i + match[1].length });
        i += match[0].length - 1;
      } else {
        const skip = /^[\w-]+/.exec(text.slice(i));
        i += (skip?.[0].length ?? 1) - 1;
      }
    }
  }
  return out;
}

function cssDiagnostics(text: string) {
  const unknown = declarations(text)
    .filter((d) => !CSS_KNOWN.has(d.name.toLowerCase()) && !d.name.startsWith('--'))
    .map((d) => ({
      range: rangeOf(text, d.start, d.end),
      severity: 2,
      code: 'unknownProperties',
      source: 'css',
      message: `Unknown property: '${d.name}'`,
    }));
  const empty = [...text.matchAll(/[^{};\n]+\{\s*\}/g)].map((m) => ({
    range: rangeOf(text, m.index, m.index + m[0].trimEnd().length),
    severity: 2,
    code: 'emptyRules',
    source: 'css',
    message: 'Do not use empty rulesets',
  }));
  return [...unknown, ...empty];
}

function cssCompletion(text: string, offset: number) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const before = text.slice(lineStart, offset);
  const value = /([a-z-]+)\s*:\s*([^;]*)$/i.exec(before);
  if (value) {
    const property = value[1].toLowerCase();
    const variables = [...text.matchAll(/^\s*(\$[\w-]+)\s*:/gm)].map((m) => m[1]);
    const values =
      property.includes('color') || property === 'background' || property === 'outline'
        ? COLORS
        : (CSS_VALUES[property] ?? ['inherit', 'initial', 'unset']);
    return {
      isIncomplete: false,
      items: [
        ...values.map((label) => ({ label, kind: label.match(/^[a-z]/) ? 12 : 16 })),
        ...variables.map((label) => ({ label, kind: 6, detail: 'SCSS variable' })),
      ],
    };
  }
  return {
    isIncomplete: false,
    items: Object.entries(CSS_PROPERTIES).map(([label, documentation]) => ({
      label,
      kind: 10,
      documentation,
      insertTextFormat: 2,
      insertText: `${label}: $0;`,
      command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
    })),
  };
}

/* ── HTML ────────────────────────────────────────────────────────────────── */

const HTML_ELEMENTS: Record<string, string> = {
  a: 'Together with its href attribute, creates a hyperlink to web pages, files, email addresses, locations within the current page, or anything else a URL can address.',
  article: 'Represents a self-contained composition in a document, page, application, or site.',
  button:
    'An interactive element activated by a user with a mouse, keyboard, finger, voice command, or other assistive technology.',
  div: 'The generic container for flow content. It has no effect on the content or layout until styled using CSS.',
  footer:
    'Represents a footer for its nearest ancestor sectioning content or sectioning root element.',
  form: 'Represents a document section containing interactive controls for submitting information.',
  header:
    'Represents introductory content, typically a group of introductory or navigational aids.',
  img: 'Embeds an image into the document.',
  input: 'Used to create interactive controls for web-based forms to accept data from the user.',
  label: 'Represents a caption for an item in a user interface.',
  li: 'Represents an item in a list.',
  main: 'Represents the dominant content of the body of a document.',
  nav: 'Represents a section of a page whose purpose is to provide navigation links.',
  p: 'Represents a paragraph.',
  section: 'Represents a generic standalone section of a document.',
  span: 'A generic inline container for phrasing content, which does not inherently represent anything.',
  ul: 'Represents an unordered list of items, typically rendered as a bulleted list.',
};
const HTML_ATTRIBUTES = [
  'class',
  'id',
  'title',
  'lang',
  'hidden',
  'tabindex',
  'role',
  'aria-label',
];

function htmlCompletion(text: string, offset: number) {
  const before = text.slice(Math.max(0, text.lastIndexOf('<', offset - 1)), offset);
  if (/^<[\w-]*$/.test(before))
    return {
      isIncomplete: false,
      items: Object.entries(HTML_ELEMENTS).map(([label, value]) => ({
        label,
        kind: 10,
        documentation: { kind: 'markdown', value },
        textEdit: undefined,
      })),
    };
  if (/^<[\w-]+\s[^>]*$/.test(before))
    return {
      isIncomplete: false,
      items: HTML_ATTRIBUTES.map((label) => ({
        label,
        kind: 12,
        insertTextFormat: 2,
        insertText: `${label}="$1"`,
      })),
    };
  return { isIncomplete: false, items: [] };
}

/* ── JSON ────────────────────────────────────────────────────────────────── */

interface Schema {
  type?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  enum?: string[];
  pattern?: string;
  properties?: Record<string, Schema>;
  /** Schema of the values of the other keys (a dictionary). */
  values?: Schema;
}

const LOG_LEVELS = ['Trace', 'Debug', 'Information', 'Warning', 'Error', 'Critical', 'None'];
const str = (description: string, extra: Partial<Schema> = {}): Schema => ({
  type: 'string',
  description,
  ...extra,
});

/** What the SchemaStore gives to the demo's well-known files (simplified). */
const SCHEMAS: [RegExp, Schema][] = [
  [
    /(^|\/)package\.json$/i,
    {
      type: 'object',
      properties: {
        name: str('The name of the package.', {
          pattern: '^(?:@[a-z0-9-*~][a-z0-9-*._~]*/)?[a-z0-9-~][a-z0-9-._~]*$',
        }),
        version: str(
          'Version must be parseable by node-semver, which is bundled with npm as a dependency.',
        ),
        description: str('This helps people discover your package, as it’s listed in npm search.'),
        private: {
          type: 'boolean',
          description: 'If set to true, then npm will refuse to publish it.',
        },
        type: str(
          'When set to "module", the type field allows a package to specify all .js files within are ES modules.',
          {
            enum: ['commonjs', 'module'],
          },
        ),
        scripts: {
          type: 'object',
          description:
            'The ‘scripts’ member is an object hash of script commands that are run at various times in the lifecycle of your package.',
          values: str('Run arbitrary package scripts.'),
        },
        dependencies: {
          type: 'object',
          description:
            'Dependencies are specified with a simple hash of package name to version range.',
          values: str('Version range.'),
        },
        devDependencies: {
          type: 'object',
          description:
            'Specifies dependencies that are required for the development and testing of the project.',
          values: str('Version range.'),
        },
        engines: {
          type: 'object',
          description: 'The engines field.',
          values: str('Version range.'),
        },
        license: str(
          'You should specify a license for your package so that people know how they are permitted to use it.',
        ),
      },
    },
  ],
  [
    /(^|\/)tsconfig[^/]*\.json$/i,
    {
      type: 'object',
      properties: {
        compilerOptions: {
          type: 'object',
          description: 'Instructs the TypeScript compiler how to compile .ts files.',
          properties: {
            target: str(
              'Set the JavaScript language version for emitted JavaScript and include compatible library declarations.',
              {
                enum: ['es2020', 'es2021', 'es2022', 'es2023', 'esnext'],
              },
            ),
            module: str('Specify what module code is generated.', {
              enum: ['commonjs', 'es2022', 'esnext', 'node16', 'nodenext', 'preserve'],
            }),
            strict: { type: 'boolean', description: 'Enable all strict type checking options.' },
            outDir: str('Specify an output folder for all emitted files.'),
            baseUrl: str('Specify the base directory to resolve non-relative module names.'),
          },
        },
        include: {
          type: 'array',
          description:
            'Specifies a list of glob patterns that match files to be included in compilation.',
        },
        extends: str('Path to base configuration file to inherit from.'),
      },
    },
  ],
  [
    /(^|\/)appsettings(\.[^/]+)?\.json$/i,
    {
      type: 'object',
      properties: {
        Logging: {
          type: 'object',
          description: 'Configuration for Microsoft.Extensions.Logging.',
          properties: {
            LogLevel: {
              type: 'object',
              description:
                'Log level configurations used when creating logs. Only logs that exceeds its matching log level will be enabled.',
              values: str('Log level threshold.', { enum: LOG_LEVELS }),
            },
          },
        },
        AllowedHosts: str(
          'ASP.NET Core host filtering middleware configuration. Allowed hosts is a semicolon-delimited list of host names without port numbers.',
        ),
        ConnectionStrings: {
          type: 'object',
          description:
            'Connection string configuration. Get connection strings with the IConfiguration.GetConnectionString(string) extension method.',
          values: str('Connection string.'),
        },
        Kestrel: { type: 'object', description: 'ASP.NET Core Kestrel server configuration.' },
      },
    },
  ],
  [
    /(^|\/)launchSettings\.json$/i,
    {
      type: 'object',
      properties: {
        profiles: {
          type: 'object',
          description: 'A list of debug profiles',
          values: {
            type: 'object',
            properties: {
              commandName: str('Identifies the debug target to run.', {
                enum: ['Project', 'IIS', 'IISExpress', 'Executable', 'Docker'],
              }),
              launchBrowser: {
                type: 'boolean',
                description: 'Set to true if the browser should be launched.',
              },
              applicationUrl: str(
                'A semi-colon delimited list of URL(s) to configure for the web server.',
              ),
              environmentVariables: {
                type: 'object',
                description: 'Set the environment variables as key/value pairs.',
                values: str('Value.'),
              },
            },
          },
        },
      },
    },
  ],
  [
    /(^|\/)global\.json$/i,
    {
      type: 'object',
      properties: {
        sdk: {
          type: 'object',
          description: 'Specify information about the SDK.',
          properties: {
            version: str('The version of the SDK to use.'),
            rollForward: str('The roll-forward policy when selecting an SDK version.', {
              enum: [
                'patch',
                'feature',
                'minor',
                'major',
                'latestPatch',
                'latestFeature',
                'latestMinor',
                'latestMajor',
                'disable',
              ],
            }),
            allowPrerelease: {
              type: 'boolean',
              description: 'Indicates whether prerelease versions of the SDK can be used.',
            },
          },
        },
      },
    },
  ],
];

const schemaOf = (path: string) => SCHEMAS.find(([match]) => match.test(path))?.[1];

/** A JSON value with its offsets (a tolerant parser of JSON with comments). */
interface Node {
  kind: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  start: number;
  end: number;
  props: { key: string; keyStart: number; keyEnd: number; colon: number; value: Node | null }[];
  items: Node[];
}

function parseJson(text: string) {
  let i = 0;
  const problems: { start: number; end: number; message: string; code: number }[] = [];
  const skip = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (text.startsWith('//', i) || text.startsWith('/*', i)) {
        const block = text[i + 1] === '*';
        const end = block ? text.indexOf('*/', i + 2) : text.indexOf('\n', i);
        problems.push({
          start: i,
          end: i + 2,
          message: 'Comments are not permitted in JSON.',
          code: 521,
        });
        i = end < 0 ? text.length : end + (block ? 2 : 0);
      } else return;
    }
  };
  const string = () => {
    let j = i + 1;
    while (j < text.length && text[j] !== '"' && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
    const end = Math.min(j + 1, text.length);
    const raw = text.slice(i, end);
    i = end;
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  };
  const value = (): Node | null => {
    skip();
    const start = i;
    const c = text[i];
    const node = (kind: Node['kind']): Node => ({ kind, start, end: i, props: [], items: [] });
    if (c === '{') {
      i++;
      const object = node('object');
      for (;;) {
        skip();
        if (text[i] === '}') {
          i++;
          break;
        }
        if (text[i] !== '"') {
          problems.push({ start: i, end: i + 1, message: 'Property expected', code: 513 });
          break;
        }
        const keyStart = i;
        const key = string();
        const keyEnd = i;
        skip();
        const colon = i;
        let v: Node | null = null;
        // A key being typed (no colon yet): the next key is not its value.
        if (text[i] === ':') {
          i++;
          v = value();
        } else
          problems.push({ start: keyStart, end: keyEnd, message: 'Colon expected', code: 517 });
        object.props.push({ key, keyStart, keyEnd, colon, value: v });
        skip();
        if (text[i] === ',') {
          const comma = i;
          i++;
          skip();
          if (text[i] === '}') {
            problems.push({ start: comma, end: comma + 1, message: 'Trailing comma', code: 519 });
            i++;
            break;
          }
        } else if (text[i] === '}') {
          i++;
          break;
        } else {
          problems.push({ start: i, end: i + 1, message: 'Expected comma', code: 514 });
          if (text[i] !== '"') break;
        }
      }
      object.end = i;
      return object;
    }
    if (c === '[') {
      i++;
      const array = node('array');
      for (;;) {
        skip();
        if (text[i] === ']') {
          i++;
          break;
        }
        const v = value();
        if (!v) break;
        array.items.push(v);
        skip();
        if (text[i] === ',') {
          const comma = i;
          i++;
          skip();
          if (text[i] === ']') {
            problems.push({ start: comma, end: comma + 1, message: 'Trailing comma', code: 519 });
            i++;
            break;
          }
        } else if (text[i] === ']') {
          i++;
          break;
        } else break;
      }
      array.end = i;
      return array;
    }
    if (c === '"') {
      string();
      return node('string');
    }
    const literal = /^(-?\d+(\.\d+)?([eE][-+]?\d+)?|true|false|null)/.exec(text.slice(i));
    if (literal) {
      i += literal[0].length;
      return node(literal[0] === 'null' ? 'null' : /^[tf]/.test(literal[0]) ? 'boolean' : 'number');
    }
    if (i < text.length)
      problems.push({ start: i, end: i + 1, message: 'Value expected', code: 516 });
    return null;
  };
  const root = value();
  return { root, problems };
}

/** Schema of the object at the end of `keys` (dictionaries included). */
function schemaAt(schema: Schema | undefined, keys: string[]): Schema | undefined {
  let current = schema;
  for (const key of keys) current = current?.properties?.[key] ?? current?.values;
  return current;
}

function validate(text: string, node: Node | null, schema: Schema | undefined, out: unknown[]) {
  if (!node || !schema) return;
  const fail = (message: string, start = node.start, end = node.end) =>
    out.push({ range: rangeOf(text, start, end), severity: 2, message, source: 'json' });
  if (
    schema.type &&
    schema.type !== node.kind &&
    !(schema.type === 'number' && node.kind === 'number')
  )
    return fail(`Incorrect type. Expected "${schema.type}".`);
  if (node.kind === 'string') {
    const value = JSON.parse(text.slice(node.start, node.end) || '""') as string;
    if (schema.enum && !schema.enum.includes(value))
      fail(`Value is not accepted. Valid values: ${schema.enum.map((v) => `"${v}"`).join(', ')}.`);
    else if (schema.pattern && !new RegExp(schema.pattern).test(value))
      fail(`String does not match the pattern of "${schema.pattern}".`);
  }
  for (const prop of node.props)
    validate(text, prop.value, schema.properties?.[prop.key] ?? schema.values, out);
}

function jsonDiagnostics(path: string, text: string) {
  const comments =
    /\.jsonc$|(^|\/)(tsconfig[^/]*|jsconfig|appsettings[^/]*|launchsettings|settings|tasks|launch|devcontainer)\.json$/i.test(
      path,
    );
  const { root, problems } = parseJson(text);
  const out: unknown[] = problems
    .filter((p) => !(comments && p.code === 521))
    .map((p) => ({
      range: rangeOf(text, p.start, p.end),
      severity: comments && p.code === 519 ? 2 : 1,
      code: p.code,
      message: p.message,
      source: 'json',
    }));
  validate(text, root, schemaOf(path), out);
  return out;
}

/** Keys from the root to the object being edited at `offset`, and whether a key is expected. */
function contextAt(
  node: Node | null,
  offset: number,
  keys: string[] = [],
): {
  keys: string[];
  object: Node | null;
  valueKey?: string;
} {
  if (!node || offset <= node.start || offset > node.end) return { keys, object: null };
  if (node.kind === 'object') {
    for (const prop of node.props) {
      if (
        offset > prop.colon &&
        prop.value &&
        offset <= prop.value.end &&
        prop.value.kind === 'object'
      )
        return contextAt(prop.value, offset, [...keys, prop.key]);
      if (offset > prop.colon && (!prop.value || offset <= prop.value.end))
        return { keys, object: node, valueKey: prop.key };
    }
    return { keys, object: node };
  }
  return { keys, object: null };
}

function jsonCompletion(path: string, text: string, offset: number) {
  const schema = schemaOf(path);
  const { root } = parseJson(text);
  const context = contextAt(root, offset);
  const at = schemaAt(schema, context.keys);
  if (!at || !context.object) return { isIncomplete: false, items: [] };
  if (context.valueKey !== undefined) {
    const property = at.properties?.[context.valueKey] ?? at.values;
    const values = property?.enum ?? (property?.type === 'boolean' ? ['true', 'false'] : []);
    return {
      isIncomplete: false,
      items: values.map((v) => ({
        label: property?.type === 'boolean' ? v : `"${v}"`,
        kind: 12,
        documentation: property?.description,
      })),
    };
  }
  const existing = new Set(context.object.props.map((p) => p.key));
  return {
    isIncomplete: false,
    items: Object.entries(at.properties ?? {})
      .filter(([key]) => !existing.has(key))
      .map(([key, property]) => ({
        label: key,
        kind: 10,
        documentation: property.description,
        insertTextFormat: 2,
        insertText:
          property.type === 'object'
            ? `"${key}": {$1}`
            : property.type === 'string'
              ? `"${key}": "$1"`
              : `"${key}": $1`,
      })),
  };
}

function jsonHover(path: string, text: string, offset: number) {
  const { root } = parseJson(text);
  const find = (
    node: Node | null,
    keys: string[],
  ): { keys: string[]; start: number; end: number } | null => {
    if (!node) return null;
    for (const prop of node.props) {
      if (offset >= prop.keyStart && offset <= prop.keyEnd)
        return { keys: [...keys, prop.key], start: prop.keyStart, end: prop.keyEnd };
      const inner = find(prop.value, [...keys, prop.key]);
      if (inner) return inner;
    }
    return null;
  };
  const found = find(root, []);
  if (!found) return null;
  const schema = schemaAt(schemaOf(path), found.keys);
  return schema?.description
    ? {
        contents: { kind: 'markdown', value: schema.description },
        range: rangeOf(text, found.start, found.end),
      }
    : null;
}

function jsonSymbols(text: string) {
  const symbols = (node: Node | null): unknown[] =>
    (node?.props ?? []).map((prop) => ({
      name: prop.key,
      kind: prop.value?.kind === 'object' ? 2 : prop.value?.kind === 'array' ? 18 : 7,
      range: rangeOf(text, prop.keyStart, prop.value?.end ?? prop.keyEnd),
      selectionRange: rangeOf(text, prop.keyStart, prop.keyEnd),
      children: symbols(prop.value),
    }));
  return symbols(parseJson(text).root);
}

/* ── Server ──────────────────────────────────────────────────────────────── */

function diagnosticsOf(key: string, path: string, text: string) {
  switch (languageOf(key)) {
    case 'css':
      return cssDiagnostics(text);
    case 'json':
      return jsonDiagnostics(path, text);
    default:
      return [];
  }
}

function scheduleDiagnostics(tabId: string, key: string, path: string) {
  setTimeout(() => {
    const doc = docs.get(docKey(tabId, key, path));
    if (doc)
      emit({
        kind: 'diagnostics',
        tabId,
        language: key,
        path,
        diagnostics: diagnosticsOf(key, path, doc.text),
      });
  }, 300);
}

/** First document of a language: simulated download of the package (once), start. */
function start(tabId: string, key: string) {
  const id = `${tabId}\n${key}`;
  let started = servers.get(id);
  if (!started) {
    started = (async () => {
      const server = NAMES[languageOf(key)] ?? key;
      const state = (state: 'downloading' | 'starting' | 'ready', extra = {}) =>
        emit({ kind: 'state', tabId, language: key, state, server, restarted: false, ...extra });
      for (let i = 0; i <= 4 && !downloaded; i++) {
        state('downloading', {
          server: 'HTML, CSS and JSON Language Servers',
          download: {
            phase: 'download',
            received: Math.round((DOWNLOAD * i) / 4),
            total: DOWNLOAD,
          },
        });
        await sleep(60);
      }
      downloaded = true;
      state('starting');
      await sleep(150);
      state('ready');
    })();
    servers.set(id, started);
  }
  return started;
}

export const demoWeb = {
  async open(tabId: string, key: string, root: string, path: string, text: string) {
    docs.set(docKey(tabId, key, path), { text, root });
    await start(tabId, key);
    scheduleDiagnostics(tabId, key, path);
  },
  async change(tabId: string, key: string, path: string, changes: LspTextChange[]) {
    const doc = docs.get(docKey(tabId, key, path));
    if (!doc) return;
    doc.text = applyChanges(doc.text, changes);
    scheduleDiagnostics(tabId, key, path);
  },
  async close(tabId: string, key: string, path: string) {
    docs.delete(docKey(tabId, key, path));
  },
  async request(tabId: string, key: string, path: string | null, method: string, params: unknown) {
    if (method === 'completionItem/resolve') return params;
    const doc = path ? docs.get(docKey(tabId, key, path)) : undefined;
    if (!doc || !path) return null;
    const p = (params ?? {}) as { position?: Position };
    const offset = p.position ? offsetAt(doc.text, p.position) : 0;
    const language = languageOf(key);
    switch (method) {
      case 'textDocument/completion':
        return language === 'css'
          ? cssCompletion(doc.text, offset)
          : language === 'html'
            ? htmlCompletion(doc.text, offset)
            : jsonCompletion(path, doc.text, offset);
      case 'textDocument/hover': {
        if (language === 'json') return jsonHover(path, doc.text, offset);
        const word = /[\w-]+$/.exec(doc.text.slice(0, offset))?.[0] ?? '';
        const rest = /^[\w-]*/.exec(doc.text.slice(offset))?.[0] ?? '';
        const name = word + rest;
        const value = language === 'css' ? CSS_PROPERTIES[name] : HTML_ELEMENTS[name];
        return value
          ? {
              contents: {
                kind: 'markdown',
                value: `${value}\n\n[MDN Reference](https://developer.mozilla.org/docs/Web/${language === 'css' ? 'CSS' : 'HTML/Element'}/${name})`,
              },
              range: rangeOf(doc.text, offset - word.length, offset + rest.length),
            }
          : null;
      }
      case 'textDocument/documentSymbol':
        return language === 'json' ? jsonSymbols(doc.text) : [];
      case 'textDocument/formatting': {
        const formatted = language === 'json' ? demoPrettier(path, doc.text) : null;
        return formatted && formatted !== doc.text
          ? [{ range: rangeOf(doc.text, 0, doc.text.length), newText: formatted }]
          : [];
      }
      default:
        return null;
    }
  },
  capabilities(tabId: string, key: string) {
    if (!servers.has(`${tabId}\n${key}`)) return null;
    const language = languageOf(key);
    return {
      completionProvider: {
        triggerCharacters:
          language === 'css'
            ? ['/', '-', ':']
            : language === 'json'
              ? ['"', ':']
              : ['.', ':', '<', '"', '=', '/'],
      },
      hoverProvider: true,
      documentSymbolProvider: true,
      documentFormattingProvider: true,
      diagnosticProvider: language === 'html' ? undefined : { interFileDependencies: false },
    };
  },
  async restart(tabId: string, key: string) {
    servers.delete(`${tabId}\n${key}`);
    emit({
      kind: 'state',
      tabId,
      language: key,
      state: 'stopped',
      server: NAMES[languageOf(key)] ?? key,
      restarted: false,
    });
  },
  async stop(tabId: string) {
    for (const k of [...servers.keys()]) if (k.startsWith(`${tabId}\n`)) servers.delete(k);
    for (const k of [...docs.keys()]) if (k.startsWith(`${tabId}\n`)) docs.delete(k);
  },
  listen(listener: (event: LspEvent) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  toolsStatus(): ToolStatus[] {
    return [
      {
        name: 'vscode-langservers-extracted',
        displayName: 'HTML, CSS and JSON Language Servers',
        version: '4.10.0',
        license: 'MIT',
        installed: downloaded,
        available: true,
        size: DOWNLOAD,
      },
    ];
  },
};

/** Pure parts, for the tests. */
export const demoWebForTests = {
  cssDiagnostics,
  cssCompletion,
  jsonDiagnostics,
  jsonCompletion,
  htmlCompletion,
};

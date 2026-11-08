// JSON tool of the developer toolbox: a parser of its own, so that errors carry a line and a
// column whatever the web view (WebKit's `JSON.parse` gives none), numbers keep their text
// (`JSON.parse` rounds 64-bit ids), and comments and trailing commas (JSONC) can be accepted;
// then formatting, minifying, sorting keys and C# classes from a sample. Pure, tested.

export type JsonNode =
  | { kind: 'object'; entries: { key: string; value: JsonNode }[] }
  | { kind: 'array'; items: JsonNode[] }
  | { kind: 'string'; value: string }
  /** The number as written (`12345678901234567890`, `1e-7`). */
  | { kind: 'number'; text: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' };

export type JsonErrorCode =
  | 'unexpected-end'
  | 'unexpected-character'
  | 'unterminated-string'
  | 'invalid-escape'
  | 'control-character'
  | 'invalid-number'
  | 'trailing-comma'
  | 'comment'
  | 'expected-colon'
  | 'expected-comma'
  | 'expected-key'
  | 'trailing-content';

export interface TextPosition {
  /** 1-based. */
  line: number;
  /** 1-based, in UTF-16 code units. */
  column: number;
  /** 0-based offset in the text. */
  offset: number;
}

export interface JsonError extends TextPosition {
  code: JsonErrorCode;
  /** The character found, when there is one. */
  found?: string;
}

export interface JsonWarning extends TextPosition {
  code: 'duplicate-key';
  key: string;
}

export type JsonParse =
  | { ok: true; node: JsonNode; warnings: JsonWarning[] }
  | { ok: false; error: JsonError; warnings: JsonWarning[] };

export function positionAt(text: string, offset: number): TextPosition {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  return { line, column: offset - start + 1, offset };
}

class Failure {
  constructor(
    readonly code: JsonErrorCode,
    readonly offset: number,
  ) {}
}

/** Parses JSON; `jsonc`: comments and trailing commas allowed (tsconfig, launch.json…). */
export function parseJson(text: string, options: { jsonc?: boolean } = {}): JsonParse {
  const jsonc = !!options.jsonc;
  const warnings: JsonWarning[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  const fail = (code: JsonErrorCode, at = i): never => {
    throw new Failure(code, at);
  };
  const skip = () => {
    for (;;) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') i++;
      else if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
        if (!jsonc) fail('comment');
        if (text[i + 1] === '/') {
          while (i < text.length && text[i] !== '\n') i++;
        } else {
          const end = text.indexOf('*/', i + 2);
          if (end < 0) fail('unexpected-end', text.length);
          i = end + 2;
        }
      } else return;
    }
  };
  const string = (): string => {
    const start = i;
    i++; // the quote
    let out = '';
    for (;;) {
      if (i >= text.length) fail('unterminated-string', start);
      const c = text[i];
      if (c === '"') {
        i++;
        return out;
      }
      if (c === '\n' || c === '\r') fail('unterminated-string', start);
      if (c < ' ') fail('control-character');
      if (c === '\\') {
        const e = text[i + 1];
        const simple: Record<string, string> = {
          '"': '"',
          '\\': '\\',
          '/': '/',
          b: '\b',
          f: '\f',
          n: '\n',
          r: '\r',
          t: '\t',
        };
        if (e in simple) {
          out += simple[e];
          i += 2;
        } else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
          out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
        } else fail('invalid-escape');
        continue;
      }
      out += c;
      i++;
    }
  };
  const number = (): JsonNode => {
    const match = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
    if (!match) fail('invalid-number');
    const after = text[i + match![0].length];
    if (after !== undefined && /[0-9.eE+-]/.test(after)) fail('invalid-number');
    i += match![0].length;
    return { kind: 'number', text: match![0] };
  };
  const literal = (word: string, node: JsonNode): JsonNode => {
    if (text.startsWith(word, i) && !/[A-Za-z0-9_]/.test(text[i + word.length] ?? '')) {
      i += word.length;
      return node;
    }
    return fail(i >= text.length ? 'unexpected-end' : 'unexpected-character');
  };
  const value = (depth: number): JsonNode => {
    if (depth > 512) fail('unexpected-character');
    skip();
    if (i >= text.length) fail('unexpected-end');
    const c = text[i];
    if (c === '{') {
      i++;
      const entries: { key: string; value: JsonNode }[] = [];
      const seen = new Set<string>();
      skip();
      if (text[i] === '}') {
        i++;
        return { kind: 'object', entries };
      }
      for (;;) {
        skip();
        if (text[i] === '}' && entries.length) {
          if (!jsonc) fail('trailing-comma');
          i++;
          return { kind: 'object', entries };
        }
        if (i >= text.length) fail('unexpected-end');
        if (text[i] !== '"') fail('expected-key');
        const at = i;
        const key = string();
        if (seen.has(key)) warnings.push({ code: 'duplicate-key', key, ...positionAt(text, at) });
        seen.add(key);
        skip();
        if (text[i] !== ':') fail(i >= text.length ? 'unexpected-end' : 'expected-colon');
        i++;
        entries.push({ key, value: value(depth + 1) });
        skip();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return { kind: 'object', entries };
        }
        fail(i >= text.length ? 'unexpected-end' : 'expected-comma');
      }
    }
    if (c === '[') {
      i++;
      const items: JsonNode[] = [];
      skip();
      if (text[i] === ']') {
        i++;
        return { kind: 'array', items };
      }
      for (;;) {
        skip();
        if (text[i] === ']' && items.length) {
          if (!jsonc) fail('trailing-comma');
          i++;
          return { kind: 'array', items };
        }
        items.push(value(depth + 1));
        skip();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') {
          i++;
          return { kind: 'array', items };
        }
        fail(i >= text.length ? 'unexpected-end' : 'expected-comma');
      }
    }
    if (c === '"') return { kind: 'string', value: string() };
    if (c === '-' || (c >= '0' && c <= '9')) return number();
    if (c === 't') return literal('true', { kind: 'boolean', value: true });
    if (c === 'f') return literal('false', { kind: 'boolean', value: false });
    if (c === 'n') return literal('null', { kind: 'null' });
    return fail('unexpected-character');
  };

  try {
    const node = value(0);
    skip();
    if (i < text.length) fail('trailing-content');
    return { ok: true, node, warnings };
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    const found = text[error.offset];
    return {
      ok: false,
      error: {
        code: error.code,
        ...positionAt(text, error.offset),
        ...(found !== undefined && error.code !== 'unexpected-end' ? { found } : {}),
      },
      warnings,
    };
  }
}

/** A string as JSON writes it (`"a\"b"`), non-ASCII kept as is. */
export const quote = (value: string) => JSON.stringify(value);

/**
 * The text of a node: `indent` spaces (or a tab) per level, `0` for one line (minified). Empty
 * objects and arrays stay `{}` and `[]`.
 */
export function printJson(node: JsonNode, indent: number | '\t' = 2): string {
  const unit = indent === '\t' ? '\t' : ' '.repeat(indent);
  const pretty = indent === '\t' || indent > 0;
  const out: string[] = [];
  const write = (n: JsonNode, level: number) => {
    switch (n.kind) {
      case 'object':
      case 'array': {
        const [open, close] = n.kind === 'object' ? ['{', '}'] : ['[', ']'];
        const children = n.kind === 'object' ? n.entries : n.items;
        if (!children.length) {
          out.push(open + close);
          return;
        }
        out.push(open);
        children.forEach((child, index) => {
          if (index) out.push(',');
          if (pretty) out.push('\n', unit.repeat(level + 1));
          if (n.kind === 'object') {
            const entry = child as { key: string; value: JsonNode };
            out.push(quote(entry.key), pretty ? ': ' : ':');
            write(entry.value, level + 1);
          } else write(child as JsonNode, level + 1);
        });
        if (pretty) out.push('\n', unit.repeat(level));
        out.push(close);
        return;
      }
      case 'string':
        out.push(quote(n.value));
        return;
      case 'number':
        out.push(n.text);
        return;
      case 'boolean':
        out.push(String(n.value));
        return;
      case 'null':
        out.push('null');
    }
  };
  write(node, 0);
  return out.join('');
}

/** The keys of every object in order (ordinal, as `StringComparer.Ordinal`); arrays keep theirs. */
export function sortKeys(node: JsonNode): JsonNode {
  if (node.kind === 'array') return { kind: 'array', items: node.items.map(sortKeys) };
  if (node.kind !== 'object') return node;
  return {
    kind: 'object',
    entries: [...node.entries]
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map((e) => ({ key: e.key, value: sortKeys(e.value) })),
  };
}

/** Size of a document: objects, arrays, values, deepest level. */
export function jsonStats(node: JsonNode) {
  const stats = { objects: 0, arrays: 0, values: 0, depth: 0 };
  const walk = (n: JsonNode, depth: number) => {
    stats.depth = Math.max(stats.depth, depth);
    if (n.kind === 'object') {
      stats.objects++;
      for (const e of n.entries) walk(e.value, depth + 1);
    } else if (n.kind === 'array') {
      stats.arrays++;
      for (const item of n.items) walk(item, depth + 1);
    } else stats.values++;
  };
  walk(node, 0);
  return stats;
}

/** A JSON path to a value (`$.orders[0].id`), for the tree view. */
export const pathPart = (key: string | number) =>
  typeof key === 'number'
    ? `[${key}]`
    : /^[A-Za-z_$][\w$]*$/.test(key)
      ? `.${key}`
      : `[${quote(key)}]`;

/* C# classes from a sample. */

export interface CSharpOptions {
  rootName: string;
  /** `record` with init properties, else `class` with get/set. */
  records: boolean;
  /** `[JsonPropertyName("…")]` on each property (System.Text.Json). */
  attributes: boolean;
}

type CsType =
  | { kind: 'scalar'; name: string; nullable: boolean }
  | { kind: 'object'; className: string; nullable: boolean }
  | { kind: 'list'; of: CsType; nullable: boolean };

const KEYWORDS = new Set(
  'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while'.split(
    ' ',
  ),
);

/** `order_lines` → `OrderLines`; a name C# accepts. */
export function pascalCase(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  let name = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (!name) name = 'Value';
  if (/^\d/.test(name)) name = `_${name}`;
  return KEYWORDS.has(name) ? `@${name}` : name;
}

/** `orders` → `Order`, `categories` → `Category`, `addresses` → `Address`. */
export function singular(name: string): string {
  if (/ies$/.test(name)) return `${name.slice(0, -3)}y`;
  if (/(ss|sh|ch|x)es$/.test(name)) return name.slice(0, -2);
  if (/[^s]s$/.test(name)) return name.slice(0, -1);
  return `${name}Item`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** C# types for a JSON sample: nested objects become classes, arrays `List<T>`. */
export function jsonToCSharp(node: JsonNode, options: CSharpOptions): string {
  // Classes by name, their properties merged over every sample seen (arrays of objects).
  const classes = new Map<string, Map<string, { key: string; type: CsType; seen: number }>>();
  const counts = new Map<string, number>();
  const used = new Set<string>();

  const unique = (base: string) => {
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}${n}`;
    used.add(name);
    return name;
  };

  const scalar = (n: JsonNode): CsType => {
    switch (n.kind) {
      case 'string':
        return {
          kind: 'scalar',
          name:
            ISO_DATE.test(n.value) && n.value.length > 10
              ? 'DateTimeOffset'
              : GUID.test(n.value)
                ? 'Guid'
                : 'string',
          nullable: false,
        };
      case 'number': {
        if (/[.eE]/.test(n.text)) return { kind: 'scalar', name: 'double', nullable: false };
        const big = BigInt(n.text);
        return {
          kind: 'scalar',
          name: big > 2147483647n || big < -2147483648n ? 'long' : 'int',
          nullable: false,
        };
      }
      case 'boolean':
        return { kind: 'scalar', name: 'bool', nullable: false };
      default:
        return { kind: 'scalar', name: 'object', nullable: true };
    }
  };

  /** Two samples of the same property: the type both fit in. */
  const merge = (a: CsType, b: CsType): CsType => {
    if (a.kind === 'scalar' && a.name === 'object' && a.nullable) return { ...b, nullable: true };
    if (b.kind === 'scalar' && b.name === 'object' && b.nullable) return { ...a, nullable: true };
    const nullable = a.nullable || b.nullable;
    if (a.kind === 'scalar' && b.kind === 'scalar') {
      if (a.name === b.name) return { ...a, nullable };
      const numbers = ['int', 'long', 'double'];
      if (numbers.includes(a.name) && numbers.includes(b.name))
        return {
          kind: 'scalar',
          name: numbers[Math.max(numbers.indexOf(a.name), numbers.indexOf(b.name))],
          nullable,
        };
      if (
        ['string', 'DateTimeOffset', 'Guid'].includes(a.name) &&
        ['string', 'DateTimeOffset', 'Guid'].includes(b.name)
      )
        return { kind: 'scalar', name: 'string', nullable };
      return { kind: 'scalar', name: 'object', nullable };
    }
    if (a.kind === 'list' && b.kind === 'list')
      return { kind: 'list', of: merge(a.of, b.of), nullable };
    if (a.kind === 'object' && b.kind === 'object') return { ...a, nullable };
    return { kind: 'scalar', name: 'object', nullable };
  };

  const typeOf = (n: JsonNode, nameHint: string, existing?: string): CsType => {
    if (n.kind === 'object') {
      const className = existing ?? unique(nameHint);
      collect(n, className);
      return { kind: 'object', className, nullable: false };
    }
    if (n.kind === 'array') {
      let element: CsType | undefined;
      let objectClass: string | undefined;
      for (const item of n.items) {
        const type = typeOf(
          item,
          singular(nameHint),
          item.kind === 'object' ? objectClass : undefined,
        );
        if (type.kind === 'object') objectClass = type.className;
        element = element ? merge(element, type) : type;
      }
      return {
        kind: 'list',
        of: element ?? { kind: 'scalar', name: 'object', nullable: true },
        nullable: false,
      };
    }
    return scalar(n);
  };

  function collect(n: Extract<JsonNode, { kind: 'object' }>, className: string) {
    let props = classes.get(className);
    if (!props) classes.set(className, (props = new Map()));
    counts.set(className, (counts.get(className) ?? 0) + 1);
    for (const { key, value } of n.entries) {
      const known = props.get(key);
      const hint = pascalCase(key).replace(/^@/, '');
      const type = typeOf(
        value,
        hint,
        known?.type.kind === 'object'
          ? known.type.className
          : known?.type.kind === 'list' && known.type.of.kind === 'object'
            ? known.type.of.className
            : undefined,
      );
      props.set(key, {
        key,
        type: known ? merge(known.type, type) : type,
        seen: (known?.seen ?? 0) + 1,
      });
    }
  }

  const root = pascalCase(options.rootName || 'Root').replace(/^@/, '') || 'Root';
  let top: CsType;
  if (node.kind === 'object') {
    used.add(root);
    collect(node, root);
    top = { kind: 'object', className: root, nullable: false };
  } else top = typeOf(node, root);

  const typeName = (type: CsType): string => {
    const base =
      type.kind === 'scalar'
        ? type.name
        : type.kind === 'object'
          ? type.className
          : `List<${typeName(type.of)}>`;
    return type.nullable ? `${base}?` : base;
  };

  const lines: string[] = [];
  if (options.attributes) lines.push('using System.Text.Json.Serialization;', '');
  if (top.kind !== 'object') lines.push(`// The root is ${typeName(top)}.`, '');
  const accessor = options.records ? '{ get; init; }' : '{ get; set; }';
  [...classes.entries()].forEach(([className, props], index) => {
    if (index) lines.push('');
    lines.push(`public ${options.records ? 'record' : 'class'} ${className}`, '{');
    const names = new Set<string>();
    for (const prop of props.values()) {
      // A property absent from some samples: nullable.
      const type =
        prop.seen < (counts.get(className) ?? 0) ? { ...prop.type, nullable: true } : prop.type;
      let name = pascalCase(prop.key);
      if (name === className) name = `${name}Value`;
      for (let n = 2; names.has(name); n++) name = `${pascalCase(prop.key)}${n}`;
      names.add(name);
      if (options.attributes) lines.push(`    [JsonPropertyName(${quote(prop.key)})]`);
      const init =
        type.nullable || (type.kind === 'scalar' && type.name !== 'string')
          ? ''
          : type.kind === 'scalar'
            ? ' = "";'
            : ' = new();';
      lines.push(`    public ${typeName(type)} ${name} ${accessor}${init}`);
    }
    lines.push('}');
  });
  return `${lines.join('\n')}\n`;
}

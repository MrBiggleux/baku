/*
 * Demo engine of the diagrams (issue #54): the project files of the demo solutions for the
 * dependency diagram, and what the simulated C# server (demoLsp.ts) answers the class and usage
 * diagrams like Roslyn LS: document symbols with their members, the type hierarchy
 * (`textDocument/prepareTypeHierarchy`, `typeHierarchy/supertypes|subtypes`) and the call
 * hierarchy (`textDocument/prepareCallHierarchy`, `callHierarchy/incomingCalls|outgoingCalls`),
 * computed from the demo sources by a small C# scanner (strings and comments masked, braces
 * matched, calls resolved by receiver). Only depends on types (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type { ProjectFacts } from '../types';
import { demoContent } from './demoFs';

interface Position {
  line: number;
  character: number;
}
interface Range {
  start: Position;
  end: Position;
}

// --- Project files ------------------------------------------------------------------------

const attribute = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1];

/** `src/Api/Api.csproj` + `..\Domain\Domain.csproj` → `src/Domain/Domain.csproj`. */
function resolve(project: string, reference: string) {
  const parts = project.split('/').slice(0, -1);
  for (const part of reference.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length) parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

/** Reads the demo project files like `baku_core::diagrams::project_facts`. */
export async function demoProjectFacts(root: string, projects: string[]): Promise<ProjectFacts[]> {
  return Promise.all(
    projects.map(async (path) => {
      const text = await demoContent(root, path);
      if (text === undefined)
        return {
          path,
          sdk: null,
          targetFrameworks: [],
          outputType: null,
          references: [],
          packages: [],
          error: { code: 'not-found', subject: path },
        };
      const frameworks = /<TargetFrameworks?>([^<]*)</.exec(text)?.[1] ?? '';
      return {
        path,
        sdk: attribute(/<Project\b[^>]*>/.exec(text)?.[0] ?? '', 'Sdk') ?? null,
        targetFrameworks: frameworks
          .split(';')
          .map((f) => f.trim())
          .filter(Boolean),
        outputType: /<OutputType>([^<]*)</.exec(text)?.[1] ?? null,
        references: [...text.matchAll(/<ProjectReference\b[^>]*>/g)].flatMap((m) => {
          const include = attribute(m[0], 'Include');
          return include ? [resolve(path, include)] : [];
        }),
        packages: [...text.matchAll(/<PackageReference\b[^>]*>/g)].flatMap((m) => {
          const name = attribute(m[0], 'Include');
          return name ? [{ name, version: attribute(m[0], 'Version') ?? null }] : [];
        }),
        error: null,
      };
    }),
  );
}

// --- A small C# scanner -------------------------------------------------------------------

/** The text with strings, characters and comments blanked (same length, lines kept). */
export function maskCode(text: string): string {
  const out = text.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (text.startsWith('"""', i)) {
      const end = text.indexOf('"""', i + 3);
      const stop = end < 0 ? text.length : end + 3;
      blank(i + 1, stop - 1);
      i = stop;
    } else if (c === '"' || c === "'") {
      const verbatim = text[i - 1] === '@' || (text[i - 1] === '$' && text[i - 2] === '@');
      let j = i + 1;
      while (j < text.length && text[j] !== '\n') {
        if (!verbatim && text[j] === '\\') j += 2;
        else if (text[j] === c && verbatim && text[j + 1] === c) j += 2;
        else if (text[j] === c) break;
        else j++;
      }
      blank(i + 1, j);
      i = j + 1;
    } else i++;
  }
  return out.join('');
}

/** Index of the brace closing the one at `open` (in masked text). */
function closing(code: string, open: number) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) return i;
  }
  return code.length;
}

/** End of a balanced `(…)` or `<…>` starting at `at`. */
function balanced(code: string, at: number, open: string, close: string) {
  let depth = 0;
  for (let i = at; i < code.length; i++) {
    if (code[i] === open) depth++;
    else if (code[i] === close && --depth === 0) return i + 1;
  }
  return code.length;
}

export interface CsMember {
  name: string;
  /** LSP SymbolKind. */
  kind: number;
  /** Offset of the name. */
  at: number;
  /** Offset of the declaration (its line, attributes excluded). */
  start: number;
  end: number;
}

export interface CsType {
  name: string;
  keyword: string;
  kind: number;
  namespace: string;
  at: number;
  start: number;
  end: number;
  /** Names of the base list (`: Base, IFoo`), with their offsets. */
  bases: { name: string; at: number }[];
  members: CsMember[];
}

const TYPE_KINDS: Record<string, number> = {
  class: 5,
  record: 5,
  interface: 11,
  enum: 10,
  struct: 23,
};
const MODIFIERS =
  /^(?:(?:public|private|protected|internal|static|abstract|virtual|override|sealed|async|new|readonly|partial|extern|required|unsafe|volatile|const|event)\s+)*/;

/** Types of a C# file and their members (one level, as Roslyn's document symbols). */
export function scanCsharp(text: string): CsType[] {
  const code = maskCode(text);
  const namespace = /\bnamespace\s+([\w.]+)/.exec(code)?.[1] ?? '';
  const types: CsType[] = [];
  for (const match of code.matchAll(/\b(class|record|interface|enum|struct)\s+([A-Za-z_]\w*)/g)) {
    // `where T : class`, `record struct`: not a declaration of this keyword.
    const before = code.slice(code.lastIndexOf('\n', match.index) + 1, match.index);
    if (/[:,]\s*$/.test(before) || /\brecord\s*$/.test(before)) continue;
    if (types.some((t) => match.index > t.at && match.index < t.end)) continue;
    const name = match[2];
    const at = match.index + match[0].length - name.length;
    let i = at + name.length;
    const skipSpace = () => {
      while (/\s/.test(code[i] ?? '')) i++;
    };
    skipSpace();
    if (code[i] === '<') i = balanced(code, i, '<', '>');
    skipSpace();
    if (code[i] === '(') i = balanced(code, i, '(', ')');
    skipSpace();
    const bases: { name: string; at: number }[] = [];
    if (code[i] === ':') {
      const stop = code.slice(i).search(/[{;]|\bwhere\b/);
      const list = code.slice(i + 1, stop < 0 ? code.length : i + stop);
      let depth = 0;
      let partStart = 0;
      const parts: [string, number][] = [];
      for (let j = 0; j <= list.length; j++) {
        const c = list[j];
        if (c === '<' || c === '(') depth++;
        else if (c === '>' || c === ')') depth--;
        else if ((c === ',' && depth === 0) || j === list.length) {
          parts.push([list.slice(partStart, j), partStart]);
          partStart = j + 1;
        }
      }
      for (const [part, offset] of parts) {
        const id = /[A-Za-z_][\w.]*/.exec(part);
        if (id) bases.push({ name: id[0].split('.').pop()!, at: i + 1 + offset + id.index });
      }
      i += stop < 0 ? 0 : stop;
    }
    const open = code.indexOf('{', i);
    const semicolon = code.indexOf(';', i);
    const hasBody = open >= 0 && (semicolon < 0 || open < semicolon);
    const end = hasBody ? closing(code, open) + 1 : semicolon + 1;
    const type: CsType = {
      name,
      keyword: match[1],
      kind: TYPE_KINDS[match[1]],
      namespace,
      at,
      start: code.lastIndexOf('\n', match.index) + 1,
      end,
      bases,
      members: hasBody ? scanMembers(code, open, end - 1, name, match[1] === 'enum') : [],
    };
    types.push(type);
  }
  return types;
}

function scanMembers(code: string, open: number, close: number, typeName: string, isEnum: boolean) {
  const members: CsMember[] = [];
  let depth = 0;
  let lineStart = open + 1;
  let lineDepth = 0;
  for (let i = open + 1; i < close; i++) {
    const c = code[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    if (c !== '\n') continue;
    const line = code.slice(lineStart, i);
    const startDepth = lineDepth;
    const offset = lineStart;
    lineStart = i + 1;
    lineDepth = depth;
    if (startDepth !== 0) continue;
    const trimmed = line.trim();
    // Attributes, braces and the continuation of an expression (`: throw …`, `.Where(…)`).
    if (!/^[A-Za-z_]/.test(trimmed)) continue;
    const indent = line.length - line.trimStart().length;
    const lead = MODIFIERS.exec(trimmed)?.[0] ?? '';
    const rest = trimmed.slice(lead.length);
    const at = (local: number) => offset + indent + lead.length + local;
    let found: Omit<CsMember, 'end'> | null = null;
    if (isEnum) {
      const m = /^([A-Za-z_]\w*)\s*(=[^,]*)?,?\s*$/.exec(rest);
      if (m) found = { name: m[1], kind: 22, at: at(0), start: offset + indent };
    } else {
      const ctor = new RegExp(`^${typeName}\\s*\\(`).exec(rest);
      const method = /^(.+?)\s+([A-Za-z_]\w*)\s*(<[^<>]*>)?\s*\(/.exec(rest);
      const property = /^(.+?)\s+([A-Za-z_]\w*)\s*(\{|=>)/.exec(rest);
      const field = /^(.+?)\s+([A-Za-z_]\w*)\s*(=|;)/.exec(rest);
      if (ctor) found = { name: typeName, kind: 9, at: at(0), start: offset + indent };
      else if (method && !/[=]/.test(method[1]))
        found = {
          name: method[2],
          kind: 6,
          at: at(method[0].indexOf(method[2], method[1].length)),
          start: offset + indent,
        };
      else if (property)
        found = {
          name: property[2],
          kind: 7,
          at: at(property[0].indexOf(property[2], property[1].length)),
          start: offset + indent,
        };
      else if (field)
        found = {
          name: field[2],
          kind: /\bconst\b/.test(lead) ? 14 : /\bevent\b/.test(lead) ? 24 : 8,
          at: at(field[0].indexOf(field[2], field[1].length)),
          start: offset + indent,
        };
    }
    if (found) members.push({ ...found, end: memberEnd(code, found.at, close) });
  }
  return members;
}

/** End of a member: its body `{…}`, or up to the `;` of an expression body or a field. */
function memberEnd(code: string, at: number, limit: number) {
  let parens = 0;
  for (let i = at; i < limit; i++) {
    const c = code[i];
    if (c === '(') parens++;
    else if (c === ')') parens--;
    else if (parens === 0 && c === '{') {
      const end = closing(code, i) + 1;
      // An auto-property with an initializer: `{ get; } = value;`.
      const after = /^\s*=[^;]*;/.exec(code.slice(end));
      return after ? end + after[0].length : end;
    } else if (parens === 0 && c === ';') return i + 1;
  }
  return limit;
}

// --- LSP answers --------------------------------------------------------------------------

function positionAt(text: string, offset: number): Position {
  let line = 0;
  let start = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) {
    line++;
    start = i + 1;
  }
  return { line, character: offset - start };
}

function offsetAt(text: string, { line, character }: Position) {
  let offset = 0;
  for (let l = 0; l < line; l++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return offset + character;
}

const range = (text: string, from: number, to: number): Range => ({
  start: positionAt(text, from),
  end: positionAt(text, to),
});

/** Roslyn-like hierarchical document symbols: types with their fields, properties, methods. */
export function demoDocumentSymbols(text: string) {
  return scanCsharp(text).map((type) => ({
    name: type.name,
    kind: type.kind,
    detail: type.namespace ? `${type.namespace}.${type.name}` : type.name,
    range: range(text, type.start, type.end),
    selectionRange: range(text, type.at, type.at + type.name.length),
    children: type.members.map((m) => ({
      name: m.name,
      kind: m.kind,
      range: range(text, m.start, m.end),
      selectionRange: range(text, m.at, m.at + m.name.length),
    })),
  }));
}

/** A source file of the simulated server. */
export interface DemoSource {
  path: string;
  text: string;
}

interface Indexed {
  source: DemoSource;
  type: CsType;
  member?: CsMember;
}

/** Variables of the demo code and their types: calls resolved by receiver. */
const RECEIVERS: Record<string, string> = {
  order: 'Order',
  previous: 'Order',
  orders: 'IOrderRepository',
  service: 'OrderService',
  existing: 'OrderLine',
  _lines: 'List',
  db: 'ShopDbContext',
};
const NOT_CALLS = new Set([
  'if',
  'for',
  'foreach',
  'while',
  'switch',
  'using',
  'nameof',
  'typeof',
  'return',
  'catch',
  'lock',
  'when',
]);

let cache: { key: string; types: Indexed[] } | null = null;

function index(sources: DemoSource[]): Indexed[] {
  const key = sources.map((s) => `${s.path}\n${s.text.length}`).join('\n');
  if (cache?.key === key) return cache.types;
  const types = sources.flatMap((source) =>
    scanCsharp(source.text).map((type) => ({ source, type })),
  );
  cache = { key, types };
  return types;
}

function item(root: string, found: Indexed) {
  const { source, type, member } = found;
  const named = member ?? type;
  return {
    name: named.name,
    kind: named.kind,
    detail: member ? `${type.namespace}.${type.name}` : type.namespace || undefined,
    uri: `file://${root}/${source.path}`,
    path: source.path,
    range: range(source.text, named.start, named.end),
    selectionRange: range(source.text, named.at, named.at + named.name.length),
    data: { path: source.path, type: type.name, member: member?.name ?? null },
  };
}

/** Base types outside the sources (framework types): items without a file. */
function external(name: string) {
  const zero = { line: 0, character: 0 };
  return {
    name,
    kind: name.startsWith('I') && /^I[A-Z]/.test(name) ? 11 : 5,
    detail: 'metadata',
    uri: `metadata:${name}`,
    range: { start: zero, end: zero },
    selectionRange: { start: zero, end: zero },
    data: { path: null, type: name, member: null },
  };
}

const wordAt = (text: string, offset: number) => {
  let start = offset;
  let end = offset;
  while (start > 0 && /\w/.test(text[start - 1])) start--;
  while (end < text.length && /\w/.test(text[end])) end++;
  return { word: text.slice(start, end), start };
};

/** Calls of a member's body: `[callee, offset of the call's name]`. */
function callsOf(found: Indexed, types: Indexed[]): [Indexed, number][] {
  const { source, type, member } = found;
  if (!member) return [];
  const code = maskCode(source.text).slice(member.at + member.name.length, member.end);
  const base = member.at + member.name.length;
  const out: [Indexed, number][] = [];
  for (const m of code.matchAll(/(?:\b(\w+)\s*\.\s*)?\b([A-Za-z_]\w*)\s*(?:<[^<>()]*>)?\s*\(/g)) {
    const [, receiver, name] = m;
    if (NOT_CALLS.has(name) || /\bnew\s*$/.test(code.slice(0, m.index))) continue;
    const owner = !receiver || receiver === 'this' ? type.name : (RECEIVERS[receiver] ?? receiver);
    const callee = types.find((t) => t.type.name === owner);
    const target = callee?.type.members.find(
      (c) => c.name === name && (c.kind === 6 || c.kind === 9),
    );
    if (callee && target)
      out.push([{ ...callee, member: target }, base + m.index + m[0].lastIndexOf(name)]);
  }
  return out;
}

const sameItem = (a: Indexed, b: Indexed) =>
  a.source.path === b.source.path &&
  a.type.name === b.type.name &&
  a.member?.name === b.member?.name;

/** Simulated hierarchy requests of the C# server; `undefined`: not one of them. */
export async function demoHierarchy(
  method: string,
  params: unknown,
  context: {
    root: string;
    path: string | null;
    text?: string;
    sources: () => Promise<DemoSource[]>;
  },
): Promise<unknown> {
  const p = (params ?? {}) as {
    position?: Position;
    item?: { data?: { path: string | null; type: string; member: string | null } };
  };
  if (!HIERARCHY_METHODS.has(method)) return undefined;
  const types = index(await context.sources());
  const { root } = context;
  const resolveItem = () => {
    const data = p.item?.data;
    if (!data?.path) return undefined;
    const type = types.find((t) => t.source.path === data.path && t.type.name === data.type);
    if (!type) return undefined;
    const member = data.member ? type.type.members.find((m) => m.name === data.member) : undefined;
    return member || !data.member ? { ...type, member } : undefined;
  };
  switch (method) {
    case 'textDocument/prepareTypeHierarchy':
    case 'textDocument/prepareCallHierarchy': {
      if (!context.path || context.text === undefined || !p.position) return null;
      const offset = offsetAt(context.text, p.position);
      const { word } = wordAt(context.text, offset);
      const here = types.filter((t) => t.source.path === context.path);
      if (method === 'textDocument/prepareTypeHierarchy') {
        const type =
          here.find((t) => offset >= t.type.start && offset < t.type.end && t.type.name === word) ??
          types.find((t) => t.type.name === word) ??
          here.find((t) => offset >= t.type.start && offset < t.type.end);
        return type ? [item(root, type)] : null;
      }
      // A declaration under the cursor, else the call it names.
      for (const t of here)
        for (const member of t.type.members)
          if (member.name === word && offset >= member.at && offset <= member.at + word.length)
            return [item(root, { ...t, member })];
      for (const t of here)
        for (const member of t.type.members)
          if (offset >= member.start && offset < member.end)
            for (const [callee, at] of callsOf({ ...t, member }, types))
              if (offset >= at && offset <= at + callee.member!.name.length)
                return [item(root, callee)];
      return null;
    }
    case 'typeHierarchy/supertypes': {
      const found = resolveItem();
      if (!found) return [];
      return found.type.bases.map((base) => {
        const known = types.find((t) => t.type.name === base.name);
        return known ? item(root, known) : external(base.name);
      });
    }
    case 'typeHierarchy/subtypes': {
      const name = p.item?.data?.type;
      return types
        .filter((t) => t.type.bases.some((b) => b.name === name))
        .map((t) => item(root, t));
    }
    case 'callHierarchy/outgoingCalls': {
      const found = resolveItem();
      if (!found?.member) return [];
      const calls = new Map<string, { to: ReturnType<typeof item>; fromRanges: Range[] }>();
      for (const [callee, at] of callsOf(found, types)) {
        const key = `${callee.source.path}#${callee.type.name}.${callee.member!.name}`;
        const entry = calls.get(key) ?? { to: item(root, callee), fromRanges: [] };
        entry.fromRanges.push(range(found.source.text, at, at + callee.member!.name.length));
        calls.set(key, entry);
      }
      return [...calls.values()];
    }
    case 'callHierarchy/incomingCalls': {
      const found = resolveItem();
      if (!found?.member) return [];
      const out = [];
      for (const caller of types)
        for (const member of caller.type.members) {
          const from = { ...caller, member };
          const ranges = callsOf(from, types)
            .filter(([callee]) => sameItem(callee, found))
            .map(([, at]) => range(caller.source.text, at, at + found.member!.name.length));
          if (ranges.length) out.push({ from: item(root, from), fromRanges: ranges });
        }
      return out;
    }
  }
  return undefined;
}

export const HIERARCHY_METHODS: ReadonlySet<string> = new Set([
  'textDocument/prepareTypeHierarchy',
  'typeHierarchy/supertypes',
  'typeHierarchy/subtypes',
  'textDocument/prepareCallHierarchy',
  'callHierarchy/incomingCalls',
  'callHierarchy/outgoingCalls',
]);

/** Capabilities the simulated C# server adds for the diagrams. */
export const HIERARCHY_CAPABILITIES = {
  typeHierarchyProvider: true,
  callHierarchyProvider: true,
};

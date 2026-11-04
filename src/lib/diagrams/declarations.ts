// Declarations read from the source text for the class diagrams (issue #54): the language
// servers give the symbols and their places, the text around them gives what the symbols leave
// out — visibility, `static`, `abstract`, the type of a field or property, the parameters and
// return type of a method, the base list of a type (servers without a type hierarchy:
// typescript-language-server). C# and TypeScript / JavaScript; pure and tested.
import type { Member, Visibility } from './model';

export type SourceLanguage = 'csharp' | 'typescript';

export const languageOfPath = (path: string): SourceLanguage =>
  /\.cs$/i.test(path) ? 'csharp' : 'typescript';

/** Offset of a 0-based line and character. */
export function offsetOf(text: string, line: number, character: number) {
  let offset = 0;
  for (let l = 0; l < line; l++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + character, text.length);
}

/**
 * Text of a declaration whose name is at `nameOffset`: from the start of its line to the end of
 * its signature (body, `=>`, `;` or `=` at depth 0), attributes and decorators of the line left
 * out, on one line.
 */
export function declarationAt(text: string, nameOffset: number) {
  const start = text.lastIndexOf('\n', nameOffset - 1) + 1;
  let depth = 0;
  let end = nameOffset;
  for (; end < text.length && end < nameOffset + 600; end++) {
    const c = text[end];
    if (c === '(' || c === '<' || c === '[') depth++;
    else if (c === ')' || c === '>' || c === ']') {
      // The end of the list the name is in (a constructor parameter property).
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === '{' || c === ';' || (c === '=' && text[end + 1] !== '=')))
      break;
  }
  const head = text.slice(start, nameOffset);
  const tail = text.slice(nameOffset, end);
  // `[HttpGet] public …`, `@Input() name`: the attribute or decorator is not the declaration.
  const cleanHead = head.replace(/^\s*(\[[^\]]*\]\s*|@\w+(\([^)]*\))?\s*)*/, '');
  return {
    before: cleanHead.replace(/\s+/g, ' ').trim(),
    after: tail.replace(/\s+/g, ' ').trim(),
    // `=` of an initializer or `=>` of an expression body (TS arrow-function properties).
    initializer: text[end] === '=' ? text.slice(end + 1, end + 120).trim() : '',
  };
}

const CS_MODIFIERS = new Set([
  'public',
  'private',
  'protected',
  'internal',
  'static',
  'abstract',
  'virtual',
  'override',
  'sealed',
  'readonly',
  'const',
  'async',
  'new',
  'required',
  'partial',
  'extern',
  'unsafe',
  'volatile',
  'event',
  'file',
]);
const TS_MODIFIERS = new Set([
  'export',
  'default',
  'public',
  'private',
  'protected',
  'static',
  'readonly',
  'abstract',
  'async',
  'override',
  'declare',
  'accessor',
  'get',
  'set',
  'const',
  'let',
  'var',
  'function',
]);

function visibilityOf(words: Set<string>): Visibility | undefined {
  if (words.has('private')) return words.has('protected') ? 'protected' : 'private';
  if (words.has('protected')) return 'protected';
  if (words.has('internal') || words.has('file')) return 'internal';
  if (words.has('public')) return 'public';
  return undefined;
}

/** Split of `before` (the text before the name) into its modifiers and the rest (a type). */
function splitModifiers(before: string, modifiers: Set<string>) {
  const words = before.split(' ').filter(Boolean);
  const found = new Set<string>();
  let i = 0;
  while (i < words.length && modifiers.has(words[i])) found.add(words[i++]);
  return { modifiers: found, rest: words.slice(i).join(' ') };
}

/** `(a: string, b = 2)` from `after` starting with the name: the parameter list, as written. */
function paramsOf(after: string): { params: string; rest: string } | null {
  const open = after.search(/[(<]/);
  if (open < 0) return null;
  let i = open;
  // Generic parameters of a method: `Find<T>(…)`.
  if (after[i] === '<') {
    let depth = 0;
    for (; i < after.length; i++) {
      if (after[i] === '<') depth++;
      else if (after[i] === '>' && --depth === 0) break;
    }
    i = after.indexOf('(', i);
    if (i < 0) return null;
  } else if (after.slice(0, open).trim().replace(/[?!]$/, '').includes(' ')) return null;
  let depth = 0;
  for (let j = i; j < after.length; j++) {
    if (after[j] === '(') depth++;
    else if (after[j] === ')' && --depth === 0)
      return { params: after.slice(i + 1, j).trim(), rest: after.slice(j + 1).trim() };
  }
  return { params: after.slice(i + 1).trim(), rest: '' };
}

/**
 * Details of a member from its declaration (`declarationAt`): visibility, static, abstract, type,
 * parameters. `inInterface`: members of an interface are public (and abstract) by default.
 */
export function parseMember(
  language: SourceLanguage,
  declaration: { before: string; after: string; initializer: string },
  kind: Member['kind'],
  inInterface = false,
): Partial<Member> {
  const { before, after } = declaration;
  const { modifiers, rest } = splitModifiers(
    before,
    language === 'csharp' ? CS_MODIFIERS : TS_MODIFIERS,
  );
  const out: Partial<Member> = {
    visibility:
      visibilityOf(modifiers) ??
      (language === 'csharp' && !inInterface && kind !== 'enum-member' ? 'private' : 'public'),
  };
  if (language === 'typescript' && /^#/.test(after)) out.visibility = 'private';
  if (modifiers.has('static') || modifiers.has('const')) out.isStatic = true;
  if (modifiers.has('abstract') || (inInterface && (kind === 'method' || kind === 'property')))
    out.isAbstract = true;
  if (kind === 'enum-member') return out;
  if (language === 'csharp') {
    if (kind === 'method' || kind === 'constructor') {
      const p = paramsOf(after);
      if (p) out.params = p.params;
      if (kind === 'method' && rest) out.type = rest;
    } else if (rest) out.type = rest.replace(/^event /, '');
    return out;
  }
  // TypeScript: `name(params): Type`, `name?: Type = …`, `name = inject(Service)`.
  const method = kind === 'method' || kind === 'constructor' ? paramsOf(after) : null;
  if (method) {
    out.params = method.params;
    const type = /^:\s*(.+)$/.exec(method.rest)?.[1];
    if (type) out.type = type.trim();
    return out;
  }
  const typed = /^[#\w$]+[?!]?\s*:\s*(.+)$/.exec(after)?.[1];
  if (typed) out.type = typed.trim();
  else {
    // An arrow function, `inject(Service)`, `new Map<K, V>()`, a literal: what it says.
    const init = declaration.initializer;
    const injected = /^inject\(\s*([A-Za-z_$][\w$]*)/.exec(init)?.[1];
    const created = /^new\s+([A-Za-z_$][\w$.]*(<[^>]*>)?)/.exec(init)?.[1];
    if (injected || created) out.type = injected ?? created;
    else if (/^['"`]/.test(init)) out.type = 'string';
    else if (/^-?\d/.test(init)) out.type = 'number';
    else if (/^(true|false)\b/.test(init)) out.type = 'boolean';
  }
  return out;
}

export interface TypeDeclaration {
  isAbstract?: boolean;
  isStatic?: boolean;
  isSealed?: boolean;
  /** Names of the base list, with the offset of each in the text and the clause it is in. */
  bases: { name: string; offset: number; clause: 'extends' | 'implements' | 'base' }[];
  /** Parameters of a positional record or a primary constructor (`Guid Id, int Quantity`). */
  primary?: string;
  keyword?: string;
}

/** Splits `A<B, C>, D(x)` at the commas of depth 0: `[text, offset]`. */
function splitList(list: string): [string, number][] {
  const parts: [string, number][] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= list.length; i++) {
    const c = list[i];
    if (c === '<' || c === '(' || c === '[' || c === '{') depth++;
    else if (c === '>' || c === ')' || c === ']' || c === '}') depth--;
    else if (i === list.length || (c === ',' && depth === 0)) {
      parts.push([list.slice(start, i), start]);
      start = i + 1;
    }
  }
  return parts;
}

/** Declaration of a type whose name is at `nameOffset`: modifiers and base list. */
export function parseTypeDeclaration(
  language: SourceLanguage,
  text: string,
  nameOffset: number,
): TypeDeclaration {
  const lineStart = text.lastIndexOf('\n', nameOffset - 1) + 1;
  const before = text.slice(lineStart, nameOffset).replace(/\[[^\]]*\]/g, ' ');
  const words = new Set(before.split(/\s+/).filter(Boolean));
  const keyword = [...words].pop();
  const out: TypeDeclaration = {
    bases: [],
    isAbstract: words.has('abstract') || undefined,
    isStatic: words.has('static') || undefined,
    isSealed: words.has('sealed') || undefined,
    keyword,
  };
  // The header: up to the body or the end of the declaration.
  let end = nameOffset;
  let depth = 0;
  for (; end < text.length && end < nameOffset + 2000; end++) {
    const c = text[end];
    if (c === '(' || c === '<') depth++;
    else if (c === ')' || c === '>') depth--;
    else if (depth === 0 && (c === '{' || c === ';')) break;
  }
  const header = text.slice(nameOffset, end);
  let i = (/^[\w$]+/.exec(header)?.[0].length ?? 0) as number;
  const skip = (open: string, close: string) => {
    while (/\s/.test(header[i] ?? '')) i++;
    if (header[i] !== open) return '';
    const from = i;
    let d = 0;
    for (; i < header.length; i++) {
      if (header[i] === open) d++;
      else if (header[i] === close && --d === 0) {
        i++;
        break;
      }
    }
    return header.slice(from + 1, i - 1);
  };
  skip('<', '>');
  const primary = language === 'csharp' ? skip('(', ')') : '';
  if (primary.trim()) out.primary = primary.replace(/\s+/g, ' ').trim();
  const rest = header.slice(i);
  const add = (
    list: string,
    offset: number,
    clause: TypeDeclaration['bases'][number]['clause'],
  ) => {
    for (const [part, at] of splitList(list)) {
      const id = /[A-Za-z_$][\w$.]*/.exec(part);
      if (!id || /^(where|class|struct|new|notnull|unmanaged)$/.test(id[0])) continue;
      const qualified = id[0];
      const name = qualified.split('.').pop()!;
      out.bases.push({
        name,
        offset: nameOffset + i + offset + at + id.index + qualified.length - name.length,
        clause,
      });
    }
  };
  if (language === 'csharp') {
    const colon = rest.indexOf(':');
    if (colon >= 0) {
      const whereAt = rest.slice(colon).search(/\bwhere\b/);
      const list = rest.slice(colon + 1, whereAt < 0 ? undefined : colon + whereAt);
      add(list, colon + 1, 'base');
    }
    return out;
  }
  for (const m of rest.matchAll(/\b(extends|implements)\b/g)) {
    const from = m.index + m[0].length;
    const next = rest.slice(from).search(/\b(extends|implements)\b/);
    add(
      rest.slice(from, next < 0 ? undefined : from + next),
      from,
      m[1] as 'extends' | 'implements',
    );
  }
  return out;
}

/** Type names inside a type (`IReadOnlyList<OrderLine>?` → IReadOnlyList, OrderLine). */
export function typeNames(type: string): string[] {
  return [...type.matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]);
}

const COLLECTIONS =
  /^(IEnumerable|IReadOnlyList|IReadOnlyCollection|IList|ICollection|List|HashSet|ISet|IReadOnlySet|Set|ReadonlyArray|Array|ImmutableArray|ImmutableList|DbSet|IQueryable|Observable|Signal|Promise|Task|ValueTask|Lazy|Nullable|Partial|Readonly)$/;

/**
 * Targets of an association from a member type: the names known to the diagram (`known`), with
 * `many` when a collection holds them (`List<OrderLine>`, `OrderLine[]`).
 */
export function associationTargets(type: string, known: (name: string) => boolean) {
  const names = typeNames(type);
  const many =
    /\[\]/.test(type) ||
    names.some((n) =>
      /^(I?(Enumerable|ReadOnlyList|ReadOnlyCollection|List|Collection|Set)|HashSet|ReadonlyArray|Array|ImmutableArray|ImmutableList|DbSet|IQueryable|Map|Dictionary|IDictionary|IReadOnlyDictionary|Record)$/.test(
        n,
      ),
    );
  return names
    .filter((n) => known(n) && !COLLECTIONS.test(n))
    .filter((n, i, all) => all.indexOf(n) === i)
    .map((name) => ({ name, many }));
}

/** Type in a hover (`(property) Square.side: number`, ```` ```csharp\nint Order.Count ````). */
export function typeFromHover(contents: unknown, name: string): string | undefined {
  const text = hoverText(contents);
  const line = /```\w*\n([^\n]+)/.exec(text)?.[1] ?? text.split('\n')[0] ?? '';
  // TypeScript: `(property) Type.name: T`, `const name: T`.
  const ts = new RegExp(`\\b${escape(name)}\\??\\s*:\\s*(.+)$`).exec(line);
  if (ts) return ts[1].trim();
  // C#: `T Type.name { get; }`, `T Type.name`.
  const cs = new RegExp(`^(?:\\(\\w+\\)\\s*)?(.+?)\\s+[\\w.]*\\b${escape(name)}\\b`).exec(line);
  return cs?.[1].trim() || undefined;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function hoverText(contents: unknown): string {
  if (typeof contents === 'string') return contents;
  if (Array.isArray(contents)) return contents.map(hoverText).join('\n');
  if (contents && typeof contents === 'object') {
    const c = contents as { value?: string; language?: string };
    if (c.language) return `\`\`\`${c.language}\n${c.value ?? ''}\n\`\`\``;
    return c.value ?? '';
  }
  return '';
}

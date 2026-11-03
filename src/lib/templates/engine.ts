// Text engine of the pattern templates (issue #55, format in docs/templates.md): placeholders
// with filters (`{{name | camel}}`), conditions (`{{#if records}}…{{#elif …}}…{{else}}…{{/if}}`),
// lists (`{{#each strategies}}{{this}}{{/each}}`), the nullable marks `{{?}}` and `{{!}}`, and
// comments (`{{-- … --}}`). A line holding only block tags disappears with its line break, so
// templates stay readable. Pure, tested (engine.test.ts); no `eval`, no access outside the values.
import { camel, csharpKeyword, kebab, pascal, plural, snake } from './names';

/** Values a template sees: parameters and facts of the project. */
export type TemplateValue = string | number | boolean | readonly string[] | undefined;
export type TemplateValues = Readonly<Record<string, TemplateValue>>;

/** A mistake in a template (unknown name, unclosed block…), with its line in the template. */
export class TemplateError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(`${message} (line ${line})`);
    this.name = 'TemplateError';
  }
}

const FILTERS: Record<string, (text: string) => string> = {
  pascal,
  camel,
  kebab,
  snake,
  plural,
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  // A C# parameter or local: camelCase, `@` before a keyword (`@event`).
  arg: (s) => (csharpKeyword(camel(s)) ? `@${camel(s)}` : camel(s)),
};

/** Filters of a list (before the others): its first or last item. */
const LIST_FILTERS: Record<string, (list: readonly string[]) => string> = {
  first: (list) => list[0] ?? '',
  last: (list) => list.at(-1) ?? '',
};

export const FILTER_NAMES = [...Object.keys(FILTERS), ...Object.keys(LIST_FILTERS)];

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'value'; name: string; filters: string[]; line: number }
  | { kind: 'mark'; mark: '?' | '!' }
  | { kind: 'if'; branches: { condition: Condition; body: Node[] }[]; otherwise: Node[] }
  | { kind: 'each'; name: string; body: Node[]; line: number };

// --- Conditions: `a`, `!a`, `a == "x"`, `n >= 17`, `a && (b || !c)`.

type Condition =
  | { kind: 'name'; name: string; line: number }
  | { kind: 'literal'; value: string | number | boolean }
  | { kind: 'not'; operand: Condition }
  | { kind: 'and' | 'or'; left: Condition; right: Condition }
  | { kind: 'compare'; op: string; left: Condition; right: Condition };

const CONDITION_TOKEN = /\s*(\|\||&&|==|!=|>=|<=|[!()<>]|"[^"]*"|'[^']*'|-?\d+(?:\.\d+)?|[@\w.]+)/y;

function parseCondition(source: string, line: number): Condition {
  const tokens: string[] = [];
  CONDITION_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while (CONDITION_TOKEN.lastIndex < source.length && (match = CONDITION_TOKEN.exec(source)))
    tokens.push(match[1]);
  if (source.slice(CONDITION_TOKEN.lastIndex).trim() || !tokens.length)
    throw new TemplateError(`invalid condition "${source}"`, line);
  let i = 0;
  const peek = () => tokens[i];
  const or = (): Condition => {
    let left = and();
    while (peek() === '||') {
      i++;
      left = { kind: 'or', left, right: and() };
    }
    return left;
  };
  const and = (): Condition => {
    let left = compare();
    while (peek() === '&&') {
      i++;
      left = { kind: 'and', left, right: compare() };
    }
    return left;
  };
  const compare = (): Condition => {
    const left = unary();
    if (['==', '!=', '>=', '<=', '<', '>'].includes(peek())) {
      const op = tokens[i++];
      return { kind: 'compare', op, left, right: unary() };
    }
    return left;
  };
  const unary = (): Condition => {
    const token = tokens[i++];
    if (token === '!') return { kind: 'not', operand: unary() };
    if (token === '(') {
      const inner = or();
      if (tokens[i++] !== ')') throw new TemplateError(`missing ")" in "${source}"`, line);
      return inner;
    }
    if (token === undefined || /^(\|\||&&|==|!=|>=|<=|[)<>])$/.test(token))
      throw new TemplateError(`invalid condition "${source}"`, line);
    if (/^["']/.test(token)) return { kind: 'literal', value: token.slice(1, -1) };
    if (/^-?\d/.test(token)) return { kind: 'literal', value: Number(token) };
    if (token === 'true' || token === 'false') return { kind: 'literal', value: token === 'true' };
    return { kind: 'name', name: token, line };
  };
  const condition = or();
  if (i < tokens.length) throw new TemplateError(`invalid condition "${source}"`, line);
  return condition;
}

const truthy = (value: TemplateValue) =>
  Array.isArray(value)
    ? value.length > 0
    : value !== undefined && value !== '' && value !== 0 && value !== false;

// --- Parsing.

/** Block tags alone on their line take the line break with them (as Mustache's standalone tags). */
const STANDALONE =
  /^[ \t]*((?:\{\{\s*(?:#if|#elif|else|\/if|#each|\/each|--)[^}]*\}\}[ \t]*)+)\r?\n/gm;
const TAG = /\{\{([\s\S]*?)\}\}/g;

function parse(source: string): Node[] {
  // Line numbers are counted on the original text: a standalone tag keeps a marker of its break.
  // `\{{` is a literal `{{` (Angular interpolations): hidden from the tags, given back as text.
  const text = source
    .replace(/\\\{\{/g, '\uE001')
    .replace(STANDALONE, (_all, tags: string) => `${tags.trim()}\uE000`);
  const plain = (chunk: string) => chunk.replace(/\uE000/g, '').replace(/\uE001/g, '{{');
  const root: Node[] = [];
  const stack: {
    node: Extract<Node, { kind: 'if' | 'each' }>;
    body: Node[];
    line: number;
    tag: 'if' | 'each';
  }[] = [];
  let body = root;
  let line = 1;
  let last = 0;
  const lineOf = (chunk: string) => (chunk.match(/\n|\uE000/g) ?? []).length;
  for (const match of text.matchAll(TAG)) {
    const before = text.slice(last, match.index);
    if (before) body.push({ kind: 'text', text: plain(before) });
    line += lineOf(before);
    last = match.index + match[0].length;
    const tag = match[1].trim();
    if (tag.startsWith('--')) {
      // Comment: nothing.
    } else if (tag === '?' || tag === '!') body.push({ kind: 'mark', mark: tag });
    else if (tag.startsWith('#if ')) {
      const node: Node = { kind: 'if', branches: [], otherwise: [] };
      const branch = { condition: parseCondition(tag.slice(4), line), body: [] as Node[] };
      node.branches.push(branch);
      body.push(node);
      stack.push({ node, body, line, tag: 'if' });
      body = branch.body;
    } else if (tag.startsWith('#elif ') || tag === 'else') {
      const top = stack.at(-1);
      if (top?.tag !== 'if' || top.node.kind !== 'if' || top.node.otherwise.length)
        throw new TemplateError(`"${tag.split(' ')[0]}" outside of an "#if"`, line);
      if (tag === 'else') {
        // Marked by a placeholder so that a second else or a later elif is refused.
        top.node.otherwise = [{ kind: 'text', text: '' }];
        body = top.node.otherwise;
      } else {
        const branch = { condition: parseCondition(tag.slice(6), line), body: [] as Node[] };
        top.node.branches.push(branch);
        body = branch.body;
      }
    } else if (tag.startsWith('#each ')) {
      const name = tag.slice(6).trim();
      if (!/^[\w.]+$/.test(name)) throw new TemplateError(`invalid list "${name}"`, line);
      const node: Node = { kind: 'each', name, body: [], line };
      body.push(node);
      stack.push({ node, body, line, tag: 'each' });
      body = node.body;
    } else if (tag === '/if' || tag === '/each') {
      const top = stack.pop();
      if (!top || `/${top.tag}` !== tag) throw new TemplateError(`unexpected "${tag}"`, line);
      body = top.body;
    } else if (/^[#/]/.test(tag)) throw new TemplateError(`unknown block "${tag}"`, line);
    else {
      const [name, ...filters] = tag.split('|').map((s) => s.trim());
      if (!/^[@\w.]+$/.test(name)) throw new TemplateError(`invalid placeholder "${tag}"`, line);
      for (const filter of filters)
        if (!FILTERS[filter] && !LIST_FILTERS[filter])
          throw new TemplateError(`unknown filter "${filter}"`, line);
      body.push({ kind: 'value', name, filters, line });
    }
    line += lineOf(match[0]);
  }
  const rest = text.slice(last);
  if (rest) body.push({ kind: 'text', text: plain(rest) });
  const open = stack.pop();
  if (open) throw new TemplateError(`"#${open.tag}" is not closed`, open.line);
  return root;
}

// --- Rendering.

interface Scope {
  values: TemplateValues;
  /** Items of the innermost `#each` and the index of the current one (`this`). */
  loop?: { items: readonly string[]; index: number };
  parent?: Scope;
}

function lookup(scope: Scope, name: string, line: number): TemplateValue {
  if (name === 'this' || name.startsWith('@')) {
    if (!scope.loop) throw new TemplateError(`"${name}" outside of an "#each"`, line);
    const { items, index } = scope.loop;
    switch (name) {
      case 'this':
        return items[index];
      case '@index':
        return index;
      case '@first':
        return index === 0;
      case '@last':
        return index === items.length - 1;
      case '@next':
        return items[index + 1] ?? '';
      case '@previous':
        return items[index - 1] ?? '';
    }
    throw new TemplateError(`unknown name "${name}"`, line);
  }
  for (let s: Scope | undefined = scope; s; s = s.parent)
    if (Object.hasOwn(s.values, name)) return s.values[name];
  throw new TemplateError(`unknown name "${name}"`, line);
}

function evaluate(condition: Condition, scope: Scope): TemplateValue {
  switch (condition.kind) {
    case 'literal':
      return condition.value;
    case 'name':
      return lookup(scope, condition.name, condition.line);
    case 'not':
      return !truthy(evaluate(condition.operand, scope));
    case 'and':
      return truthy(evaluate(condition.left, scope)) && truthy(evaluate(condition.right, scope));
    case 'or':
      return truthy(evaluate(condition.left, scope)) || truthy(evaluate(condition.right, scope));
    case 'compare': {
      const left = evaluate(condition.left, scope);
      const right = evaluate(condition.right, scope);
      const numbers = typeof left === 'number' || typeof right === 'number';
      const a = numbers ? Number(left) : String(left ?? '');
      const b = numbers ? Number(right) : String(right ?? '');
      switch (condition.op) {
        case '==':
          return a === b;
        case '!=':
          return a !== b;
        case '>=':
          return a >= b;
        case '<=':
          return a <= b;
        case '>':
          return a > b;
        default:
          return a < b;
      }
    }
  }
}

function render(nodes: readonly Node[], scope: Scope, out: string[]) {
  for (const node of nodes)
    switch (node.kind) {
      case 'text':
        out.push(node.text);
        break;
      case 'mark':
        // `string{{?}}` → `string?`, `default{{!}}` → `default!` when nullable is enabled.
        if (truthy(lookup(scope, 'nullable', 0))) out.push(node.mark);
        break;
      case 'value': {
        let value = lookup(scope, node.name, node.line);
        const filters = [...node.filters];
        if (Array.isArray(value) && LIST_FILTERS[filters[0]])
          value = LIST_FILTERS[filters.shift()!](value);
        let text = Array.isArray(value) ? value.join(', ') : String(value ?? '');
        for (const filter of filters) {
          if (!FILTERS[filter]) throw new TemplateError(`"${filter}" needs a list`, node.line);
          text = FILTERS[filter](text);
        }
        out.push(text);
        break;
      }
      case 'if': {
        const branch = node.branches.find((b) => truthy(evaluate(b.condition, scope)));
        render(branch ? branch.body : node.otherwise, scope, out);
        break;
      }
      case 'each': {
        const list = lookup(scope, node.name, node.line);
        if (list !== undefined && !Array.isArray(list))
          throw new TemplateError(`"${node.name}" is not a list`, node.line);
        const items = (list ?? []) as readonly string[];
        items.forEach((_item, index) =>
          render(node.body, { values: {}, loop: { items, index }, parent: scope }, out),
        );
        break;
      }
    }
}

const cache = new Map<string, Node[]>();

/**
 * Renders a template with its values; throws a `TemplateError` on a mistake of the template.
 * `loop`: the file is one of a list (`each` of the manifest): `this`, `@index`, `@next`… apply.
 */
export function renderTemplate(
  source: string,
  values: TemplateValues,
  loop?: { items: readonly string[]; index: number },
): string {
  let nodes = cache.get(source);
  if (!nodes) {
    nodes = parse(source);
    if (cache.size > 500) cache.clear();
    cache.set(source, nodes);
  }
  const out: string[] = [];
  render(nodes, { values, loop }, out);
  return out.join('');
}

/** Evaluates a condition (`when` of a file, a parameter or the registration). */
export function testCondition(
  source: string | undefined,
  values: TemplateValues,
  loop?: { items: readonly string[]; index: number },
): boolean {
  if (!source?.trim()) return true;
  return truthy(evaluate(parseCondition(source, 1), { values, loop }));
}

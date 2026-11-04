/*
 * Demo engine: a simulated TypeScript server (issue #27), answering like
 * typescript-language-server (its token legend and modifiers, LSP shapes) from the text of the
 * demo files and small tables about them: completion of the members of `this`, of arrays
 * (`this.items().`), of a `Product`, of the services; hovers, signatures, definitions in the
 * other demo files, symbols, semantic tokens (declarations, `const` and `readonly` included),
 * and a type error. Pure functions of the text, used by demoLsp.ts. Only depends on types.
 */

interface Position {
  line: number;
  character: number;
}
interface Range {
  start: Position;
  end: Position;
}

function positionAt(text: string, offset: number): Position {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { line, character: offset - (before.lastIndexOf('\n') + 1) };
}

const rangeOf = (text: string, start: number, length: number): Range => ({
  start: positionAt(text, start),
  end: positionAt(text, start + length),
});

/** typescript-language-server's legend (its `initialize` answer). */
export const TS_LEGEND = {
  tokenTypes: [
    'class',
    'enum',
    'interface',
    'namespace',
    'typeParameter',
    'type',
    'parameter',
    'variable',
    'enumMember',
    'property',
    'function',
    'member',
  ],
  tokenModifiers: ['declaration', 'static', 'async', 'readonly', 'defaultLibrary', 'local'],
};
const TYPE = (name: string) => TS_LEGEND.tokenTypes.indexOf(name);
const DECLARATION = 1;
const READONLY = 8;
const DEFAULT_LIBRARY = 16;
const LOCAL = 32;

const KEYWORDS = new Set(
  (
    'abstract any as async await boolean break case catch class const constructor continue ' +
    'declare default delete do else enum export extends false finally for from function get ' +
    'if implements import in instanceof interface keyof let new null number of private ' +
    'protected public readonly return set static string super switch this throw true try type ' +
    'typeof undefined unknown var void while yield never object'
  ).split(' '),
);
/** Interfaces and type aliases of the demo and of its libraries. */
const INTERFACES = new Set(['Product', 'OrderSummary', 'Routes', 'OrderStatus']);
/** Callable values (decorators, `inject`…): TypeScript colours them as functions. */
const CALLABLES = new Set(['Component', 'Injectable', 'Pipe', 'Directive', 'NgModule']);
/** Globals of the standard library. */
const LIBRARY = new Set(['console', 'Math', 'JSON', 'Date', 'Promise', 'Array', 'Object']);

/** What a file declares and imports, found by a first pass over its text. */
interface Symbols {
  classes: Set<string>;
  interfaces: Set<string>;
  functions: Set<string>;
  variables: Map<string, boolean>;
  properties: Map<string, boolean>;
  methods: Set<string>;
  parameters: Set<string>;
}

function symbolsOf(text: string): Symbols {
  const s: Symbols = {
    classes: new Set(),
    interfaces: new Set(),
    functions: new Set(),
    variables: new Map(),
    properties: new Map(),
    methods: new Set(),
    parameters: new Set(),
  };
  for (const m of text.matchAll(/import\s*\{([^}]*)\}/g))
    for (const raw of m[1].split(',')) {
      const name = raw.replace(/^\s*type\s+/, '').trim();
      if (!name) continue;
      if (INTERFACES.has(name)) s.interfaces.add(name);
      else if (/^[A-Z]/.test(name) && !CALLABLES.has(name)) s.classes.add(name);
      else s.functions.add(name);
    }
  for (const m of text.matchAll(/\bclass\s+(\w+)/g)) s.classes.add(m[1]);
  for (const m of text.matchAll(/\b(?:interface|type)\s+(\w+)/g)) s.interfaces.add(m[1]);
  for (const m of text.matchAll(/\bfunction\s+(\w+)/g)) s.functions.add(m[1]);
  for (const m of text.matchAll(/\b(const|let)\s+(\w+)/g)) s.variables.set(m[2], m[1] === 'const');
  // Members of the class (after its `class X {`, not the keys of its decorator).
  const body = /\bclass\s+\w+[^{]*\{/.exec(text);
  const members = body ? text.slice(body.index) : '';
  for (const m of members.matchAll(
    /^ {2}((?:(?:private|protected|public|readonly|static)\s+)*)(\w+)\s*(=|\(|:)/gm,
  )) {
    if (KEYWORDS.has(m[2])) continue;
    if (m[3] === '(') s.methods.add(m[2]);
    else s.properties.set(m[2], /readonly/.test(m[1]));
  }
  // Parameters of the methods and of the arrow functions.
  for (const m of members.matchAll(/^ {2}(?:\w+\s+)*\w+\s*\(([^)]*)\)/gm))
    for (const p of m[1].matchAll(/(\w+)\??\s*[:=]/g)) s.parameters.add(p[1]);
  for (const m of text.matchAll(/\(([\w\s,]*)\)\s*=>|(\w+)\s*=>/g))
    for (const p of (m[1] ?? m[2]).split(',')) if (p.trim()) s.parameters.add(p.trim());
  return s;
}

/** Text with strings, template literals and comments blanked (same offsets). */
function codeOnly(text: string): string {
  return text.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g,
    (s) => s.replace(/[^\n]/g, ' '),
  );
}

/** Semantic tokens of a TypeScript text (relative encoding, typescript-language-server legend). */
export function tsSemanticTokens(text: string): number[] {
  const s = symbolsOf(text);
  const code = codeOnly(text);
  const data: number[] = [];
  let lastLine = 0;
  let lastStart = 0;
  let line = 0;
  let lineStart = 0;
  for (const m of code.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const word = m[0];
    const at = m.index;
    if (KEYWORDS.has(word)) continue;
    const before = code.slice(Math.max(0, at - 40), at);
    const after = code.slice(at + word.length, at + word.length + 3).trimStart();
    const member = /\.\s*$/.test(before);
    const declared = /\b(class|interface|type|function|const|let|enum)\s+$/.test(before);
    let type = -1;
    let modifiers = 0;
    if (member) {
      const ofThis = /\bthis\.\s*$/.test(before);
      const library = /\b(console|Math|JSON)\.\s*$/.test(before);
      type = after.startsWith('(') ? TYPE('member') : TYPE('property');
      if (ofThis && s.properties.get(word)) modifiers |= READONLY;
      if (library) modifiers |= DEFAULT_LIBRARY;
    } else if (s.classes.has(word)) {
      type = TYPE('class');
      if (declared) modifiers |= DECLARATION;
    } else if (s.interfaces.has(word)) {
      type = TYPE(/\btype\s+$/.test(before) || word === 'Routes' ? 'type' : 'interface');
      if (declared) modifiers |= DECLARATION;
    } else if (s.functions.has(word) || CALLABLES.has(word)) {
      type = TYPE('function');
      if (declared) modifiers |= DECLARATION;
    } else if (LIBRARY.has(word)) {
      type = TYPE(/^[A-Z]/.test(word) ? 'class' : 'variable');
      modifiers |= DEFAULT_LIBRARY | READONLY;
    } else if (s.variables.has(word)) {
      type = TYPE('variable');
      if (s.variables.get(word)) modifiers |= READONLY;
      if (declared) modifiers |= DECLARATION;
      // Declared in a function body: local.
      if (/^ {2,}/.test(text.slice(text.lastIndexOf('\n', at) + 1, at))) modifiers |= LOCAL;
    } else if (s.parameters.has(word)) {
      type = TYPE('parameter');
      if (/^\??\s*:/.test(after) || /^\)?\s*=>/.test(code.slice(at + word.length).trimStart()))
        modifiers |= DECLARATION;
    }
    if (type < 0) {
      // Class members at their declaration.
      const indent = code.slice(code.lastIndexOf('\n', at) + 1, at);
      if (/^ {2}(?:(?:private|protected|public|readonly|static)\s+)*$/.test(indent)) {
        if (s.methods.has(word)) type = TYPE('member');
        else if (s.properties.has(word)) {
          type = TYPE('property');
          if (s.properties.get(word)) modifiers |= READONLY;
        }
        if (type >= 0) modifiers |= DECLARATION;
      } else if (/^\s*:/.test(after) && /[{,]\s*$/.test(code.slice(Math.max(0, at - 80), at)))
        // Key of an object literal (`selector: …`, `initialValue: …`).
        type = TYPE('property');
    }
    if (type < 0) continue;
    while (true) {
      const next = text.indexOf('\n', lineStart);
      if (next < 0 || next >= at) break;
      line++;
      lineStart = next + 1;
    }
    const character = at - lineStart;
    const deltaLine = line - lastLine;
    data.push(
      deltaLine,
      deltaLine ? character : character - lastStart,
      word.length,
      type,
      modifiers,
    );
    lastLine = line;
    lastStart = character;
  }
  return data;
}

// LSP completion item kinds.
const METHOD = 2;
const FUNCTION = 3;
const VARIABLE = 6;
const CLASS = 7;
const INTERFACE = 8;
const PROPERTY = 10;
const KEYWORD = 14;

type Member = [label: string, kind: number, detail: string, doc?: string];

const ARRAY = (t: string): Member[] => [
  ['at', METHOD, `(method) Array<${t}>.at(index: number): ${t} | undefined`],
  [
    'concat',
    METHOD,
    `(method) Array<${t}>.concat(...items: ConcatArray<${t}>[]): ${t}[] (+1 overload)`,
  ],
  ['entries', METHOD, `(method) Array<${t}>.entries(): ArrayIterator<[number, ${t}]>`],
  [
    'every',
    METHOD,
    `(method) Array<${t}>.every(predicate: (value: ${t}, index: number, array: ${t}[]) => unknown, thisArg?: any): boolean (+1 overload)`,
    'Determines whether all the members of an array satisfy the specified test.',
  ],
  [
    'filter',
    METHOD,
    `(method) Array<${t}>.filter(predicate: (value: ${t}, index: number, array: ${t}[]) => unknown, thisArg?: any): ${t}[] (+1 overload)`,
    'Returns the elements of an array that meet the condition specified in a callback function.',
  ],
  [
    'find',
    METHOD,
    `(method) Array<${t}>.find(predicate: (value: ${t}, index: number, obj: ${t}[]) => unknown, thisArg?: any): ${t} | undefined (+1 overload)`,
    'Returns the value of the first element in the array where predicate is true, and undefined otherwise.',
  ],
  [
    'findIndex',
    METHOD,
    `(method) Array<${t}>.findIndex(predicate: (value: ${t}, index: number, obj: ${t}[]) => unknown, thisArg?: any): number`,
  ],
  [
    'flatMap',
    METHOD,
    `(method) Array<${t}>.flatMap<U>(callback: (value: ${t}, index: number, array: ${t}[]) => U | readonly U[]): U[]`,
  ],
  [
    'forEach',
    METHOD,
    `(method) Array<${t}>.forEach(callbackfn: (value: ${t}, index: number, array: ${t}[]) => void, thisArg?: any): void`,
  ],
  [
    'includes',
    METHOD,
    `(method) Array<${t}>.includes(searchElement: ${t}, fromIndex?: number): boolean`,
  ],
  [
    'indexOf',
    METHOD,
    `(method) Array<${t}>.indexOf(searchElement: ${t}, fromIndex?: number): number`,
  ],
  ['join', METHOD, `(method) Array<${t}>.join(separator?: string): string`],
  [
    'length',
    PROPERTY,
    `(property) Array<${t}>.length: number`,
    'Gets or sets the length of the array.',
  ],
  [
    'map',
    METHOD,
    `(method) Array<${t}>.map<U>(callbackfn: (value: ${t}, index: number, array: ${t}[]) => U, thisArg?: any): U[]`,
    'Calls a defined callback function on each element of an array, and returns an array that contains the results.',
  ],
  [
    'reduce',
    METHOD,
    `(method) Array<${t}>.reduce<U>(callbackfn: (previousValue: U, currentValue: ${t}, currentIndex: number, array: ${t}[]) => U, initialValue: U): U (+2 overloads)`,
  ],
  ['slice', METHOD, `(method) Array<${t}>.slice(start?: number, end?: number): ${t}[]`],
  [
    'some',
    METHOD,
    `(method) Array<${t}>.some(predicate: (value: ${t}, index: number, array: ${t}[]) => unknown, thisArg?: any): boolean`,
  ],
  [
    'toSorted',
    METHOD,
    `(method) Array<${t}>.toSorted(compareFn?: (a: ${t}, b: ${t}) => number): ${t}[]`,
  ],
];

const MEMBERS: Record<string, Member[]> = {
  Product: [
    ['id', PROPERTY, '(property) Product.id: string'],
    ['name', PROPERTY, '(property) Product.name: string'],
    ['price', PROPERTY, '(property) Product.price: number'],
    ['stock', PROPERTY, '(property) Product.stock: number'],
  ],
  ProductsService: [
    ['list', METHOD, '(method) ProductsService.list(): Observable<Product[]>'],
    [
      'updateStock',
      METHOD,
      '(method) ProductsService.updateStock(id: string, stock: number): Observable<void>',
    ],
  ],
  OrdersService: [
    ['cancel', METHOD, '(method) OrdersService.cancel(id: string): Observable<void>'],
    [
      'list',
      METHOD,
      '(method) OrdersService.list(page?: number, pageSize?: number): Observable<OrderSummary[]>',
    ],
  ],
  console: [
    ['error', METHOD, '(method) Console.error(...data: any[]): void'],
    ['info', METHOD, '(method) Console.info(...data: any[]): void'],
    ['log', METHOD, '(method) Console.log(...data: any[]): void'],
    ['warn', METHOD, '(method) Console.warn(...data: any[]): void'],
  ],
};

/** Type of the receivers of the demo files. */
const RECEIVERS: Record<string, string> = {
  product: 'Product',
  'this.products': 'ProductsService',
  'this.service': 'OrdersService',
  console: 'console',
};

const HOVERS: Record<string, [signature: string, doc?: string]> = {
  Product: [
    'interface Product',
    'A product as served by `GET /api/products` (Contoso.Shop.Api, ProductsController).',
  ],
  ProductsService: ['class ProductsService'],
  ProductListComponent: [
    'class ProductListComponent',
    'Products of the shop, with their stock (low stock highlighted).',
  ],
  OrdersService: ['class OrdersService'],
  OrderSummary: ['interface OrderSummary'],
  inject: [
    'function inject<T>(token: ProviderToken<T>): T (+3 overloads)',
    'Injects a token from the currently active injector.',
  ],
  signal: [
    'function signal<T>(initialValue: T, options?: CreateSignalOptions<T>): WritableSignal<T>',
    'Create a `Signal` that can be set or updated directly.',
  ],
  toSignal: [
    'function toSignal<T, U extends T | null | undefined>(source: Observable<T> | Subscribable<T>, options: ToSignalOptions<T> & { initialValue: U; }): Signal<T | U> (+4 overloads)',
    'Get the current value of an `Observable` as a reactive `Signal`.',
  ],
  items: ['(property) ProductListComponent.items: Signal<Product[]>'],
  lowStock: ['(property) ProductListComponent.lowStock: WritableSignal<number>'],
  isLow: ['(method) ProductListComponent.isLow(product: Product): boolean'],
  restock: ['(method) ProductListComponent.restock(product: Product): void'],
  products: ['(property) ProductListComponent.products: ProductsService'],
  product: ['(parameter) product: Product'],
};
for (const members of Object.values(MEMBERS))
  for (const [label, , detail, doc] of members) HOVERS[label] ??= [detail, doc];

/** Declarations in the demo files: symbol → candidate files (relative to the server root). */
const DECLARATIONS: Record<string, [path: string, needle: string][]> = {
  Product: [['src/app/products/product.ts', 'export interface Product']],
  ProductsService: [['src/app/products/products.service.ts', 'export class ProductsService']],
  list: [
    ['src/app/products/products.service.ts', '  list('],
    ['src/shop-web/src/app/orders/orders.service.ts', '  list('],
  ],
  updateStock: [['src/app/products/products.service.ts', '  updateStock(']],
  environment: [['src/environments/environment.ts', 'export const environment']],
  OrdersService: [['src/shop-web/src/app/orders/orders.service.ts', 'export class OrdersService']],
  OrderSummary: [
    ['src/shop-web/src/app/orders/orders.service.ts', 'export interface OrderSummary'],
  ],
};

export const tsDeclarations = (word: string) => DECLARATIONS[word] ?? [];

const SIGNATURES: Record<string, [label: string, parameters: string[]]> = {
  updateStock: [
    'updateStock(id: string, stock: number): Observable<void>',
    ['id: string', 'stock: number'],
  ],
  signal: [
    'signal<T>(initialValue: T, options?: CreateSignalOptions<T>): WritableSignal<T>',
    ['initialValue: T', 'options?: CreateSignalOptions<T>'],
  ],
  inject: ['inject<T>(token: ProviderToken<T>): T', ['token: ProviderToken<T>']],
  filter: [
    'filter(predicate: (value: Product, index: number, array: Product[]) => unknown, thisArg?: any): Product[]',
    ['predicate: (value: Product, index: number, array: Product[]) => unknown', 'thisArg?: any'],
  ],
  map: [
    'map<U>(callbackfn: (value: Product, index: number, array: Product[]) => U, thisArg?: any): U[]',
    ['callbackfn: (value: Product, index: number, array: Product[]) => U', 'thisArg?: any'],
  ],
};

/** Completion at an offset of a TypeScript text. */
export function tsCompletion(text: string, offset: number) {
  const before = text.slice(0, offset);
  const prefix = /([\w$]*)$/.exec(before)?.[1] ?? '';
  const head = before.slice(0, before.length - prefix.length);
  let items: Member[];
  const receiver = /((?:this\.)?[\w$]+)\s*\.\s*$/.exec(head)?.[1];
  if (/(\)|\])\s*\.\s*$/.test(head)) items = ARRAY('Product');
  else if (receiver === 'this') {
    const s = symbolsOf(text);
    const owner = /\bclass\s+(\w+)/.exec(text)?.[1] ?? 'this';
    items = [
      ...[...s.properties].map(([name]): Member => [
        name,
        PROPERTY,
        HOVERS[name]?.[0] ?? `(property) ${owner}.${name}`,
      ]),
      ...[...s.methods].map((name): Member => [
        name,
        METHOD,
        HOVERS[name]?.[0] ?? `(method) ${owner}.${name}()`,
      ]),
    ].sort((a, b) => a[0].localeCompare(b[0]));
  } else if (receiver) items = MEMBERS[RECEIVERS[receiver] ?? receiver] ?? [];
  else {
    const s = symbolsOf(text);
    items = [
      ...[...s.classes].map((n): Member => [n, CLASS, HOVERS[n]?.[0] ?? `class ${n}`]),
      ...[...s.interfaces].map((n): Member => [n, INTERFACE, HOVERS[n]?.[0] ?? `interface ${n}`]),
      ...[...s.functions].map((n): Member => [n, FUNCTION, HOVERS[n]?.[0] ?? `function ${n}`]),
      ...[...s.parameters].map((n): Member => [n, VARIABLE, `(parameter) ${n}`]),
      ...['const', 'let', 'return', 'this'].map((k): Member => [k, KEYWORD, k]),
    ].sort((a, b) => a[0].localeCompare(b[0]));
  }
  const range = rangeOf(text, offset - prefix.length, prefix.length);
  return {
    isIncomplete: false,
    items: items.map(([label, kind, detail, documentation], i) => ({
      label,
      kind,
      sortText: `11${String(i).padStart(4, '0')}`,
      textEdit: { range, newText: label },
      data: { label, detail, documentation },
    })),
  };
}

export function tsHover(word: string) {
  const hover = HOVERS[word];
  if (!hover) return null;
  return {
    kind: 'markdown',
    value: `\`\`\`typescript\n${hover[0]}\n\`\`\`${hover[1] ? `\n\n${hover[1]}` : ''}`,
  };
}

export function tsSignatureHelp(text: string, offset: number) {
  let depth = 0;
  let commas = 0;
  for (let i = offset - 1; i >= 0; i--) {
    const c = text[i];
    if (c === ')') depth++;
    else if (c === '(') {
      if (depth === 0) {
        const name = /(\w+)\s*$/.exec(text.slice(0, i))?.[1];
        const signature = name && SIGNATURES[name];
        if (!signature) return null;
        return {
          signatures: [
            { label: signature[0], parameters: signature[1].map((label) => ({ label })) },
          ],
          activeSignature: 0,
          activeParameter: Math.min(commas, signature[1].length - 1),
        };
      }
      depth--;
    } else if (c === ',' && depth === 0) commas++;
    else if (c === ';' || c === '{') return null;
  }
  return null;
}

/**
 * End of a declaration starting at `start` (in `code`, strings and comments blanked): the first
 * `;` or line end outside brackets, so a body or a multi-line initialiser is part of it.
 */
function declarationEnd(code: string, start: number): number {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth <= 0 && (c === ';' || c === '\n')) return c === ';' ? i + 1 : i;
  }
  return code.length;
}

/**
 * Document symbols of a TypeScript text: classes and interfaces with their members, functions
 * and constants, as typescript-language-server gives them (`DocumentSymbol`, the whole
 * declaration as `range`, its name as `selectionRange`: the Outline panel follows the cursor).
 */
export function tsSymbols(text: string) {
  const s = symbolsOf(text);
  const code = codeOnly(text);
  const out: {
    name: string;
    kind: number;
    range: Range;
    selectionRange: Range;
    children: unknown[];
  }[] = [];
  const starts: number[] = [];
  const declared = (from: number, name: string, at: number) => ({
    range: rangeOf(text, from, declarationEnd(code, from) - from),
    selectionRange: rangeOf(text, at, name.length),
  });
  for (const m of text.matchAll(
    /^(?:export\s+)?(?:abstract\s+)?(class|interface)\s+(\w+)[^{]*\{/gm,
  )) {
    const at = m.index + m[0].indexOf(m[2], m[0].indexOf(m[1]) + m[1].length);
    out.push({
      name: m[2],
      kind: m[1] === 'class' ? 5 : 11,
      ...declared(m.index, m[2], at),
      children: [],
    });
    starts.push(m.index);
  }
  for (const m of text.matchAll(
    /^ {2}(?:(?:private|protected|public|readonly|static)\s+)*(\w+)\s*[=(:?]/gm,
  )) {
    const name = m[1];
    // In the last class or interface declared before it (none: a decorator's keys).
    const owner = starts.findLastIndex((start) => start < m.index);
    if (owner < 0 || KEYWORDS.has(name)) continue;
    const from = m.index + 2;
    out[owner].children.push({
      name,
      kind: s.methods.has(name) ? 6 : 7,
      ...declared(from, name, m.index + m[0].lastIndexOf(name)),
    });
  }
  for (const m of text.matchAll(/^(?:export\s+)?(const|function)\s+(\w+)/gm)) {
    const at = m.index + m[0].length - m[2].length;
    out.push({
      name: m[2],
      kind: m[1] === 'const' ? 14 : 12,
      ...declared(m.index, m[2], at),
      children: [],
    });
  }
  // In the order of the document, as the server gives them.
  return out.sort((a, b) => a.range.start.line - b.range.start.line);
}

/** Simulated type checker: a string assigned to a number. */
export function tsDiagnostics(text: string) {
  return [...text.matchAll(/:\s*number\s*=\s*('[^'\n]*')/g)].map((m) => ({
    range: rangeOf(text, m.index + m[0].length - m[1].length, m[1].length),
    severity: 1,
    code: 2322,
    source: 'typescript',
    message: "Type 'string' is not assignable to type 'number'.",
  }));
}

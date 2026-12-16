/*
 * Demo engine: a simulated C# language server, for the screenshots and the development of
 * the Monaco bridge (src/editor/lsp.ts) in a browser; TypeScript is simulated by
 * demoTypescript.ts (server keys `typescript` and `typescript@<folder id>`). It answers like Roslyn LS (LSP shapes,
 * Roslyn's token legend) from small tables about the Contoso.Shop demo files: completion of
 * the members of `orders`, `order`, `logger`…, hover, signatures, definitions in the other
 * demo files and in decompiled assemblies (demoDecompiled.ts), symbols, semantic tokens, and
 * diagnostics recomputed after each change.
 * Only depends on types (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type { LspEvent, LspTextChange, ToolStatus } from '../types';
import { DEMO_FILES } from './demoData';
import { demoContent } from './demoFs';
import { NETFX_ROOT } from './demoNetfxData';
import { demoInlayHints } from './demoInlayHints';
import {
  tsCompletion,
  tsDeclarations,
  tsDiagnostics,
  tsHover,
  tsSemanticTokens,
  tsSignatureHelp,
  tsSymbols,
  TS_LEGEND,
} from './demoTypescript';
import {
  demoDocumentSymbols,
  demoHierarchy,
  HIERARCHY_CAPABILITIES,
  HIERARCHY_METHODS,
} from './demoDiagrams';

interface Position {
  line: number;
  character: number;
}
interface Range {
  start: Position;
  end: Position;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Open documents by `tab\nkey\npath`; servers by `tab\nkey`. */
const docs = new Map<string, { text: string; root: string; typescript: boolean }>();
const servers = new Map<string, Promise<void>>();
/** Root of each server (`tab\nkey`): `workspace/symbol` and rename read its other files. */
const serverRoots = new Map<string, string>();
const listeners = new Set<(event: LspEvent) => void>();
const downloaded = new Set<string>();

/** Language of a server key (`typescript@ui` → `typescript`). */
const languageOf = (key: string) => key.split('@')[0];
const docKey = (tabId: string, key: string, path: string) => `${tabId}\n${key}\n${path}`;

/** Documents above this size (characters) are not analysed by the simulated servers. */
const DEMO_MAX_TEXT = 1_000_000;

const emit = (event: LspEvent) => listeners.forEach((listener) => listener(event));

/** Offset of a 0-based position in a text. */
export function offsetAt(text: string, { line, character }: Position): number {
  let offset = 0;
  for (let l = 0; l < line; l++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(offset + character, text.length);
}

/** Line starts of the last text asked about (symbols and diagnostics ask many positions). */
let lineIndex: { text: string; starts: number[] } = { text: '', starts: [0] };

/**
 * Position of an offset: a binary search in the line starts, computed once per text (a search
 * from the start each time froze the page for 20 s on the 50 000-line file: issue #29).
 */
export function positionAt(text: string, offset: number): Position {
  if (lineIndex.text !== text) {
    const starts = [0];
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    lineIndex = { text, starts };
  }
  const { starts } = lineIndex;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low, character: offset - starts[low] };
}

/** Applies LSP incremental changes, in order. */
export function applyChanges(text: string, changes: LspTextChange[]): string {
  for (const change of changes) {
    const start = offsetAt(text, { line: change.startLine, character: change.startCharacter });
    const end = offsetAt(text, { line: change.endLine, character: change.endCharacter });
    text = text.slice(0, start) + change.text + text.slice(end);
  }
  return text;
}

const rangeOf = (text: string, start: number, length: number): Range => ({
  start: positionAt(text, start),
  end: positionAt(text, start + length),
});

/** Simulated analyzers: a performance warning on logging calls, a type error. */
export function demoDiagnostics(text: string) {
  const out: unknown[] = [];
  for (const match of text.matchAll(/\blogger\.(Log(?:Information|Warning|Error|Debug))\(/g))
    out.push({
      range: rangeOf(text, match.index + 'logger.'.length, match[1].length),
      severity: 2,
      code: 'CA1848',
      source: 'Microsoft.CodeAnalysis.NetAnalyzers',
      message: `For improved performance, use the LoggerMessage delegates instead of calling 'LoggerExtensions.${match[1]}(ILogger, string?, params object?[])'`,
    });
  for (const match of text.matchAll(/\bint\s+\w+\s*=\s*("[^"\n]*")/g))
    out.push({
      range: rangeOf(text, match.index + match[0].length - match[1].length, match[1].length),
      severity: 1,
      code: 'CS0029',
      message: "Cannot implicitly convert type 'string' to 'int'",
    });
  // A type of a namespace not imported: its quick fixes add the `using` (demoCodeActions.ts).
  if (!/^using System\.Text;/m.test(text))
    for (const match of text.matchAll(/\bStringBuilder\b/g))
      out.push({
        range: rangeOf(text, match.index, 'StringBuilder'.length),
        severity: 1,
        code: 'CS0246',
        message:
          "The type or namespace name 'StringBuilder' could not be found (are you missing a using directive or an assembly reference?)",
      });
  return out;
}

// LSP completion item kinds.
const METHOD = 2;
const FIELD = 5;
const VARIABLE = 6;
const CLASS = 7;
const INTERFACE = 8;
const PROPERTY = 10;
const ENUM = 13;
const KEYWORD = 14;
const ENUM_MEMBER = 20;
const STRUCT = 22;

type Member = [label: string, kind: number, detail: string, doc?: string];

const MEMBERS: Record<string, Member[]> = {
  IOrderRepository: [
    [
      'AddAsync',
      METHOD,
      'Task IOrderRepository.AddAsync(Order order, CancellationToken cancellationToken)',
      'Adds a new order and saves it.',
    ],
    [
      'FindAsync',
      METHOD,
      'Task<Order?> IOrderRepository.FindAsync(Guid id, CancellationToken cancellationToken)',
      'The order with this id, with its lines; `null` if there is none.',
    ],
    [
      'ListAsync',
      METHOD,
      'Task<IReadOnlyList<Order>> IOrderRepository.ListAsync(int page, int pageSize, CancellationToken cancellationToken)',
      'A page of orders, the most recent first.',
    ],
    [
      'SaveAsync',
      METHOD,
      'Task IOrderRepository.SaveAsync(CancellationToken cancellationToken)',
      'Saves the changes of the tracked orders.',
    ],
    ['Equals', METHOD, 'bool object.Equals(object? obj)'],
    ['GetHashCode', METHOD, 'int object.GetHashCode()'],
    ['GetType', METHOD, 'Type object.GetType()'],
    ['ToString', METHOD, 'string? object.ToString()'],
  ],
  Order: [
    ['AddLine', METHOD, 'void Order.AddLine(Guid productId, int quantity, decimal unitPrice)'],
    ['Cancel', METHOD, 'void Order.Cancel(string reason)'],
    ['CancellationReason', PROPERTY, 'string? Order.CancellationReason { get; private set; }'],
    ['CreatedAt', PROPERTY, 'DateTimeOffset Order.CreatedAt { get; }'],
    ['CustomerId', PROPERTY, 'Guid Order.CustomerId { get; }'],
    ['Id', PROPERTY, 'Guid Order.Id { get; }'],
    ['Lines', PROPERTY, 'IReadOnlyList<OrderLine> Order.Lines { get; }'],
    ['Place', METHOD, 'void Order.Place()'],
    ['Status', PROPERTY, 'OrderStatus Order.Status { get; private set; }'],
    ['Total', PROPERTY, 'decimal Order.Total { get; }'],
  ],
  ILogger: [
    ['BeginScope', METHOD, 'IDisposable? ILogger.BeginScope<TState>(TState state)'],
    ['IsEnabled', METHOD, 'bool ILogger.IsEnabled(LogLevel logLevel)'],
    ['Log', METHOD, 'void ILogger.Log<TState>(LogLevel logLevel, EventId eventId, …)'],
    [
      'LogCritical',
      METHOD,
      '(extension) void ILogger.LogCritical(string? message, params object?[] args)',
    ],
    [
      'LogDebug',
      METHOD,
      '(extension) void ILogger.LogDebug(string? message, params object?[] args)',
    ],
    [
      'LogError',
      METHOD,
      '(extension) void ILogger.LogError(string? message, params object?[] args)',
    ],
    [
      'LogInformation',
      METHOD,
      '(extension) void ILogger.LogInformation(string? message, params object?[] args)',
      'Formats and writes an informational log message.',
    ],
    [
      'LogWarning',
      METHOD,
      '(extension) void ILogger.LogWarning(string? message, params object?[] args)',
    ],
  ],
  CreateOrderRequest: [
    ['CustomerId', PROPERTY, 'Guid CreateOrderRequest.CustomerId { get; init; }'],
    ['Lines', PROPERTY, 'IReadOnlyList<CreateOrderLine> CreateOrderRequest.Lines { get; init; }'],
  ],
  OrderStatus: [
    ['Cancelled', ENUM_MEMBER, 'OrderStatus.Cancelled = 3'],
    ['Draft', ENUM_MEMBER, 'OrderStatus.Draft = 0'],
    ['Placed', ENUM_MEMBER, 'OrderStatus.Placed = 1'],
    ['Shipped', ENUM_MEMBER, 'OrderStatus.Shipped = 2'],
  ],
  OrderFactory: [['Create', METHOD, 'Order Order.Create(Guid customerId)']],
  Console: [
    ['ReadLine', METHOD, 'string? Console.ReadLine()'],
    ['Write', METHOD, 'void Console.Write(string? value) (+ 17 overloads)'],
    ['WriteLine', METHOD, 'void Console.WriteLine(string? value) (+ 18 overloads)'],
  ],
};

/** Type of the receivers of the demo files. */
const RECEIVERS: Record<string, string> = {
  orders: 'IOrderRepository',
  order: 'Order',
  existing: 'Order',
  logger: 'ILogger',
  request: 'CreateOrderRequest',
  OrderStatus: 'OrderStatus',
  Order: 'OrderFactory',
  Console: 'Console',
};

const GENERAL: Member[] = [
  ['await', KEYWORD, 'await keyword'],
  ['BadRequest', METHOD, 'BadRequestObjectResult ControllerBase.BadRequest(object? error)'],
  ['cancellationToken', VARIABLE, '(parameter) CancellationToken cancellationToken'],
  ['Conflict', METHOD, 'ConflictObjectResult ControllerBase.Conflict(object? error)'],
  ['CreatedAtAction', METHOD, 'CreatedAtActionResult ControllerBase.CreatedAtAction(…)'],
  ['Guid', STRUCT, 'struct System.Guid'],
  ['IOrderRepository', INTERFACE, 'interface Contoso.Shop.Domain.Orders.IOrderRepository'],
  ['logger', VARIABLE, '(parameter) ILogger<OrdersController> logger'],
  ['MaxPageSize', FIELD, '(constant) int OrdersController.MaxPageSize = 100'],
  ['NoContent', METHOD, 'NoContentResult ControllerBase.NoContent()'],
  ['NotFound', METHOD, 'NotFoundResult ControllerBase.NotFound()'],
  ['Ok', METHOD, 'OkObjectResult ControllerBase.Ok(object? value)'],
  ['Order', CLASS, 'class Contoso.Shop.Domain.Orders.Order'],
  ['orders', VARIABLE, '(parameter) IOrderRepository orders'],
  ['OrderStatus', ENUM, 'enum Contoso.Shop.Domain.Orders.OrderStatus'],
  ['return', KEYWORD, 'return keyword'],
  ['var', KEYWORD, 'var keyword'],
];

/** Hover texts of the symbols of the demo. */
const HOVERS: Record<string, [signature: string, doc?: string]> = {
  orders: ['(parameter) IOrderRepository orders'],
  logger: ['(parameter) ILogger<OrdersController> logger'],
  cancellationToken: ['(parameter) CancellationToken cancellationToken'],
  Order: [
    'class Contoso.Shop.Domain.Orders.Order',
    'An order of a customer, with its lines. Aggregate root.',
  ],
  IOrderRepository: ['interface Contoso.Shop.Domain.Orders.IOrderRepository'],
  OrderStatus: ['enum Contoso.Shop.Domain.Orders.OrderStatus'],
  OrderSummary: ['record Contoso.Shop.Api.Controllers.OrderSummary'],
  OrdersController: [
    'class Contoso.Shop.Api.Controllers.OrdersController',
    'Orders of the shop: list, details, creation and cancellation.',
  ],
  MaxPageSize: ['(constant) int OrdersController.MaxPageSize = 100'],
  // In the decompiled assembly too (demoDecompiled.ts, issue #78).
  ILogger: [
    'interface Microsoft.Extensions.Logging.ILogger',
    'Represents a type used to perform logging.',
  ],
};
for (const members of Object.values(MEMBERS))
  for (const [label, , detail, doc] of members) HOVERS[label] ??= [detail, doc];

/** Declarations in the demo files: symbol → file and text that declares it. */
const DECLARATIONS: Record<string, [path: string, needle: string]> = {
  Order: ['src/Contoso.Shop.Domain/Orders/Order.cs', 'public class Order'],
  OrderStatus: ['src/Contoso.Shop.Domain/Orders/Order.cs', 'public enum OrderStatus'],
  OrderLine: ['src/Contoso.Shop.Domain/Orders/OrderLine.cs', 'public sealed class OrderLine'],
  IOrderRepository: [
    'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs',
    'public interface IOrderRepository',
  ],
  ListAsync: ['src/Contoso.Shop.Domain/Orders/IOrderRepository.cs', '> ListAsync('],
  FindAsync: ['src/Contoso.Shop.Domain/Orders/IOrderRepository.cs', '> FindAsync('],
  AddAsync: ['src/Contoso.Shop.Domain/Orders/IOrderRepository.cs', 'Task AddAsync('],
  SaveAsync: ['src/Contoso.Shop.Domain/Orders/IOrderRepository.cs', 'Task SaveAsync('],
  AddLine: ['src/Contoso.Shop.Domain/Orders/Order.cs', 'void AddLine('],
  Cancel: ['src/Contoso.Shop.Domain/Orders/Order.cs', 'void Cancel('],
  Create: ['src/Contoso.Shop.Domain/Orders/Order.cs', 'Order Create('],
};
const IMPLEMENTATIONS: Record<string, [path: string, needle: string]> = {
  IOrderRepository: [
    'src/Contoso.Shop.Infrastructure/ShopDbContext.cs',
    'public sealed class OrderRepository',
  ],
  ListAsync: ['src/Contoso.Shop.Infrastructure/ShopDbContext.cs', '>> ListAsync('],
  FindAsync: ['src/Contoso.Shop.Infrastructure/ShopDbContext.cs', '?>> FindAsync('],
};

const SIGNATURES: Record<string, [label: string, parameters: string[]]> = {
  AddLine: [
    'void Order.AddLine(Guid productId, int quantity, decimal unitPrice)',
    ['Guid productId', 'int quantity', 'decimal unitPrice'],
  ],
  FindAsync: [
    'Task<Order?> IOrderRepository.FindAsync(Guid id, CancellationToken cancellationToken)',
    ['Guid id', 'CancellationToken cancellationToken'],
  ],
  ListAsync: [
    'Task<IReadOnlyList<Order>> IOrderRepository.ListAsync(int page, int pageSize, CancellationToken cancellationToken)',
    ['int page', 'int pageSize', 'CancellationToken cancellationToken'],
  ],
  LogInformation: [
    'void ILogger.LogInformation(string? message, params object?[] args)',
    ['string? message', 'params object?[] args'],
  ],
  WriteLine: ['void Console.WriteLine(string? value)', ['string? value']],
};

/** Roslyn's semantic token types (a subset, same names: the bridge maps them). */
const TOKEN_TYPES = [
  'namespace',
  'class',
  'interface',
  'enum',
  'struct',
  'recordClass',
  'parameter',
  'variable',
  'property',
  'enumMember',
  'method',
  'extensionMethod',
  'field',
  'punctuation',
];
const TYPE_TOKENS: Record<string, string> = {
  Order: 'class',
  OrderLine: 'class',
  OrdersController: 'class',
  ControllerBase: 'class',
  OrderSummary: 'recordClass',
  CreateOrderRequest: 'recordClass',
  CreateOrderLine: 'recordClass',
  IOrderRepository: 'interface',
  ILogger: 'interface',
  IReadOnlyList: 'interface',
  IActionResult: 'interface',
  ActionResult: 'class',
  Task: 'class',
  StatusCodes: 'class',
  OrderStatus: 'enum',
  Guid: 'struct',
  CancellationToken: 'struct',
  DateTimeOffset: 'struct',
};
const PARAMETERS = new Set(['orders', 'logger', 'page', 'pageSize', 'cancellationToken', 'id']);
const LOCALS = new Set(['result', 'order', 'line', 'request']);

/** Semantic tokens of a C# text (relative encoding, Roslyn legend). */
export function demoSemanticTokens(text: string): number[] {
  const data: number[] = [];
  let previousLine = 0;
  let previousStart = 0;
  const lines = text.split('\n');
  lines.forEach((line, lineNumber) => {
    const code = line
      .replace(/\/\/.*$/, '')
      .replace(/"(?:[^"\\]|\\.)*"/g, (s) => ' '.repeat(s.length));
    for (const match of code.matchAll(/\b[A-Za-z_]\w*\b/g)) {
      const word = match[0];
      const before = code.slice(0, match.index).trimEnd();
      const after = code.slice(match.index + word.length).trimStart();
      let type: string | undefined = TYPE_TOKENS[word];
      if (!type && before.endsWith('.'))
        type = after.startsWith('(')
          ? /\blogger\.$/.test(before)
            ? 'extensionMethod'
            : 'method'
          : /^OrderStatus\.$/.test(before.slice(-12))
            ? 'enumMember'
            : /^[A-Z]/.test(word)
              ? 'property'
              : undefined;
      if (!type && PARAMETERS.has(word)) type = 'parameter';
      if (!type && LOCALS.has(word) && !before.endsWith('.')) type = 'variable';
      if (!type && word === 'MaxPageSize') type = 'field';
      if (!type) continue;
      const deltaLine = lineNumber - previousLine;
      const deltaStart = deltaLine ? match.index : match.index - previousStart;
      data.push(deltaLine, deltaStart, word.length, TOKEN_TYPES.indexOf(type), 0);
      previousLine = lineNumber;
      previousStart = match.index;
    }
  });
  return data;
}

/** Document symbols (types and their methods) of a C# text. */
export function demoSymbols(text: string) {
  const types: {
    name: string;
    kind: number;
    range: Range;
    selectionRange: Range;
    children: unknown[];
  }[] = [];
  const kinds: Record<string, number> = {
    class: 5,
    record: 5,
    interface: 11,
    enum: 10,
    struct: 23,
  };
  const declaration =
    /\b(class|record|interface|enum|struct)\s+(\w+)|^\s*(?:public|private|protected|internal)(?![^\n]*\b(?:class|record|interface|enum|struct)\b)[^=;{(\n]*?\s(\w+)\s*\(/gm;
  for (const match of text.matchAll(declaration)) {
    const name = match[2] ?? match[3];
    const start = match.index + match[0].lastIndexOf(name);
    const range = rangeOf(text, start, name.length);
    if (match[1])
      types.push({ name, kind: kinds[match[1]], range, selectionRange: range, children: [] });
    else if (types.length && name !== types[types.length - 1].name)
      types[types.length - 1].children.push({ name, kind: 6, range, selectionRange: range });
  }
  return types;
}

const wordAt = (text: string, offset: number) => {
  let start = offset;
  let end = offset;
  while (start > 0 && /\w/.test(text[start - 1])) start--;
  while (end < text.length && /\w/.test(text[end])) end++;
  return { word: text.slice(start, end), start, end };
};

async function locationOf(root: string, [path, needle]: [string, string]) {
  const files = await import('./demoFiles');
  const text = files.DEMO_CONTENTS[root]?.[path];
  if (!text) return null;
  const at = text.indexOf(needle);
  if (at < 0) return null;
  const name = /(\w+)\s*\(?$/.exec(needle)?.[1] ?? needle;
  const start = text.indexOf(name, at);
  return { uri: `file://${root}/${path}`, path, range: rangeOf(text, start, name.length) };
}

function completion(text: string, offset: number) {
  // The current line only: a regular expression anchored at the end of the whole text before
  // the cursor scans all of it (100 ms a key in the 50 000-line file).
  const before = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset);
  const member = /(\w+)\s*\.\s*(\w*)$/.exec(before);
  const prefix = member ? member[2] : (/(\w*)$/.exec(before)?.[1] ?? '');
  const items = member ? (MEMBERS[RECEIVERS[member[1]]] ?? []) : GENERAL;
  const range = rangeOf(text, offset - prefix.length, prefix.length);
  return {
    isIncomplete: false,
    items: items.map(([label, kind, detail], i) => ({
      label,
      kind,
      sortText: String(i).padStart(4, '0'),
      filterText: label,
      textEdit: { range, newText: label },
      data: { label, detail },
    })),
  };
}

function signatureHelp(text: string, offset: number) {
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
            {
              label: signature[0],
              parameters: signature[1].map((label) => ({ label })),
            },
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

function scheduleDiagnostics(tabId: string, language: string, path: string) {
  setTimeout(() => {
    const doc = docs.get(docKey(tabId, language, path));
    if (doc)
      emit({
        kind: 'diagnostics',
        tabId,
        language,
        path,
        diagnostics: doc.typescript ? tsDiagnostics(doc.text) : demoDiagnostics(doc.text),
      });
  }, 350);
}

/** First document of a language in a tab: simulated download (once), start, project load. */
function startServer(tabId: string, language: string): Promise<void> {
  const key = `${tabId}\n${language}`;
  let started = servers.get(key);
  if (!started) {
    started = (async () => {
      const typescript = languageOf(language) === 'typescript';
      const state = (state: 'downloading' | 'starting' | 'loading' | 'ready', extra = {}) =>
        emit({
          kind: 'state',
          tabId,
          language,
          state,
          server: typescript ? 'TypeScript' : 'Roslyn',
          restarted: false,
          ...extra,
        });
      if (typescript) {
        // typescript-language-server, then TypeScript itself (first use only).
        for (const [server, total] of [
          ['TypeScript Language Server', 517_038],
          ['TypeScript', 4_515_854],
        ] as const)
          for (let i = 0; i <= 4 && !downloaded.has('typescript'); i++) {
            state('downloading', {
              server,
              download: { phase: 'download', received: Math.round((total * i) / 4), total },
            });
            await sleep(60);
          }
        downloaded.add('typescript');
        state('starting');
        await sleep(200);
        state('ready');
        const progress = (done: boolean) =>
          emit({
            kind: 'progress',
            tabId,
            language,
            token: 'init',
            title: 'Initializing JS/TS language features…',
            done,
          });
        progress(false);
        await sleep(300);
        progress(true);
        return;
      }
      if (!downloaded.has('csharp')) {
        const total = 66_639_284;
        for (let i = 0; i <= 8; i++) {
          state('downloading', {
            server: 'Roslyn Language Server',
            download: { phase: 'download', received: Math.round((total * i) / 8), total },
          });
          await sleep(90);
        }
        downloaded.add('csharp');
      }
      state('starting');
      await sleep(250);
      state('loading');
      const progress = (percentage: number, done = false) =>
        emit({
          kind: 'progress',
          tabId,
          language,
          token: 'load',
          title: 'Loading projects...',
          message: done ? 'Loaded 4 project(s)' : 'Loading 4 project(s)...',
          percentage,
          done,
        });
      for (const percentage of [0, 40, 80]) {
        progress(percentage);
        await sleep(150);
      }
      progress(100, true);
      state('ready');
      // What Roslyn logs when a project loads without something (Baku shows it): a reference
      // of the legacy WPF tool that is not on this machine.
      emit({
        kind: 'load-problems',
        tabId,
        language,
        problems:
          serverRoots.get(key) === NETFX_ROOT
            ? [
                {
                  project: 'tools/Tailspin.Intranet.Admin/Tailspin.Intranet.Admin.csproj',
                  error: false,
                  message:
                    'Could not resolve this reference. Could not locate the assembly "Tailspin.Interop.Printing". Check to make sure the assembly exists on disk.',
                },
              ]
            : [],
      });
    })();
    servers.set(key, started);
  }
  return started;
}

/** A request about a TypeScript document (demoTypescript.ts). */
async function typescriptRequest(
  doc: { text: string; root: string },
  path: string,
  method: string,
  offset: number,
) {
  const { word, start } = wordAt(doc.text, offset);
  switch (method) {
    case 'textDocument/completion':
      return tsCompletion(doc.text, offset);
    case 'textDocument/hover': {
      const contents = tsHover(word);
      return contents ? { contents, range: rangeOf(doc.text, start, word.length) } : null;
    }
    case 'textDocument/signatureHelp':
      return tsSignatureHelp(doc.text, offset);
    case 'textDocument/definition':
    case 'textDocument/implementation': {
      for (const target of tsDeclarations(word)) {
        const location = await locationOf(doc.root, target);
        if (location) return [location];
      }
      return [];
    }
    case 'textDocument/references':
      return word
        ? [...doc.text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map((m) => ({
            uri: `file://${doc.root}/${path}`,
            path,
            range: rangeOf(doc.text, m.index, word.length),
          }))
        : [];
    case 'textDocument/documentSymbol':
      return tsSymbols(doc.text);
    case 'textDocument/semanticTokens/full':
      return { data: tsSemanticTokens(doc.text) };
    default:
      return null;
  }
}

// --- Rename and workspace symbols (issue #41) ------------------------------------------------

const KEYWORDS = new Set(
  'abstract as async await base bool break case catch class const continue decimal default delegate do double else enum event explicit export extends false finally fixed float for foreach from function get if implements implicit import in init int interface internal is let lock long namespace new null object operator out override params private protected public readonly record ref return sealed set short static string struct switch this throw true try type typeof uint ulong using var virtual void volatile while yield'.split(
    ' ',
  ),
);

/** Source files of a server's root (C# or TypeScript), with their current text. */
async function sourcesOf(tabId: string, key: string, root: string) {
  const typescript = languageOf(key) === 'typescript';
  const extension = typescript ? /\.(ts|tsx|js|jsx)$/ : /\.cs$/;
  const files = (DEMO_FILES[root] ?? []).filter((f) => !f.ignored && extension.test(f.path));
  return Promise.all(
    files.map(async (f) => ({
      path: f.path,
      text: docs.get(docKey(tabId, key, f.path))?.text ?? (await demoContent(root, f.path)) ?? '',
    })),
  );
}

/** Every occurrence of `word` in the sources of the server: a simulated rename. */
async function renameEdits(
  tabId: string,
  key: string,
  root: string,
  word: string,
  newName: string,
) {
  const documentChanges = [];
  for (const { path, text } of await sourcesOf(tabId, key, root)) {
    if (text.length > DEMO_MAX_TEXT) continue;
    const edits = [...text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map((m) => ({
      range: rangeOf(text, m.index, word.length),
      newText: newName,
    }));
    if (edits.length)
      documentChanges.push({
        textDocument: { uri: `file://${root}/${path}`, path, version: null },
        edits,
      });
  }
  return { documentChanges };
}

/** Symbols of the sources of the server whose name contains the letters of `query`. */
async function workspaceSymbols(tabId: string, key: string, root: string, query: string) {
  const q = query.toLowerCase();
  const matches = (name: string) => {
    let at = 0;
    for (const c of name.toLowerCase()) if (c === q[at]) at++;
    return at === q.length;
  };
  const typescript = languageOf(key) === 'typescript';
  const out: {
    name: string;
    kind: number;
    containerName: string;
    location: { uri: string; path: string; range: Range };
  }[] = [];
  for (const { path, text } of await sourcesOf(tabId, key, root)) {
    if (text.length > DEMO_MAX_TEXT) continue;
    type Sym = { name: string; kind: number; range: Range; children?: unknown[] };
    const visit = (symbols: Sym[], container: string) => {
      for (const s of symbols) {
        if (matches(s.name))
          out.push({
            name: s.name,
            kind: s.kind,
            containerName: container,
            location: { uri: `file://${root}/${path}`, path, range: s.range },
          });
        visit((s.children ?? []) as Sym[], s.name);
      }
    };
    visit((typescript ? tsSymbols(text) : demoSymbols(text)) as Sym[], '');
  }
  return out.slice(0, 100);
}

export const demoLsp = {
  async open(
    tabId: string,
    language: string,
    root: string,
    path: string,
    text: string,
  ): Promise<void> {
    const typescript = languageOf(language) === 'typescript';
    if (language !== 'csharp' && !typescript) return;
    // A real server works in its own process; this one runs on the page's thread: it leaves the
    // generated 50 000-line file alone, so that the editor benchmarks (scripts/bench.mjs)
    // measure the editor, not the simulation (a full analysis on each key: 100 ms).
    if (text.length > DEMO_MAX_TEXT) return;
    docs.set(docKey(tabId, language, path), { text, root, typescript });
    serverRoots.set(`${tabId}\n${language}`, root);
    await startServer(tabId, language);
    scheduleDiagnostics(tabId, language, path);
  },
  async change(tabId: string, language: string, path: string, changes: LspTextChange[]) {
    const doc = docs.get(docKey(tabId, language, path));
    if (!doc) return;
    doc.text = applyChanges(doc.text, changes);
    scheduleDiagnostics(tabId, language, path);
  },
  async close(tabId: string, language: string, path: string) {
    docs.delete(docKey(tabId, language, path));
  },
  async request(
    tabId: string,
    language: string,
    path: string | null,
    method: string,
    params: unknown,
  ) {
    const doc = path ? docs.get(docKey(tabId, language, path)) : undefined;
    const p = (params ?? {}) as { position?: Position; data?: { label: string; detail: string } };
    if (method === 'completionItem/resolve') {
      const item = params as {
        label: string;
        data?: { detail: string; documentation?: string };
      };
      const doc = item.data?.documentation ?? HOVERS[item.label]?.[1];
      return {
        ...item,
        detail: item.data?.detail,
        documentation: doc ? { kind: 'markdown', value: doc } : undefined,
      };
    }
    // Code lenses as Roslyn resolves them: "N references" of a declaration of the workspace.
    if (method === 'codeLens/resolve') {
      const lens = params as { data?: { name: string; root: string } };
      const name = lens.data?.name ?? '';
      const sources = lens.data ? await sourcesOf(tabId, language, lens.data.root) : [];
      const pattern = new RegExp(`\\b${name}\\b`, 'g');
      const count = Math.max(
        0,
        sources.reduce((n, source) => n + (source.text.match(pattern)?.length ?? 0), 0) - 1,
      );
      return {
        ...lens,
        command: {
          title: `${count} ${count === 1 ? 'reference' : 'references'}`,
          command: 'roslyn.client.peekReferences',
        },
      };
    }
    if (method === 'workspace/symbol') {
      const root = serverRoots.get(`${tabId}\n${language}`);
      const query = (params as { query?: string })?.query ?? '';
      return root ? workspaceSymbols(tabId, language, root, query) : null;
    }
    // Type and call hierarchies of the diagrams (demoDiagrams.ts, issue #54).
    if (languageOf(language) === 'csharp' && HIERARCHY_METHODS.has(method)) {
      const root = doc?.root ?? serverRoots.get(`${tabId}\n${language}`) ?? '';
      return demoHierarchy(method, params, {
        root,
        path,
        text: doc?.text,
        sources: () => sourcesOf(tabId, language, root),
      });
    }
    if (!doc || !path) return null;
    // Code actions and formatting (issue #50): demoCodeActions.ts, loaded on first use.
    if (/codeAction|ormatting|executeCommand/.test(method)) {
      const { demoCodeActions } = await import('./demoCodeActions');
      const answer = await demoCodeActions(
        {
          root: doc.root,
          path,
          text: doc.text,
          typescript: doc.typescript,
          sources: () => sourcesOf(tabId, language, doc.root),
        },
        method,
        params,
      );
      if (answer !== undefined) return answer;
    }
    const offset = p.position ? offsetAt(doc.text, p.position) : 0;
    if (method === 'textDocument/prepareRename' || method === 'textDocument/rename') {
      const { word, start } = wordAt(doc.text, offset);
      if (!word || KEYWORDS.has(word) || /^\d/.test(word)) return null;
      if (method === 'textDocument/prepareRename')
        return { range: rangeOf(doc.text, start, word.length), placeholder: word };
      const newName = (params as { newName?: string }).newName ?? word;
      return renameEdits(tabId, language, doc.root, word, newName);
    }
    if (doc.typescript) return typescriptRequest(doc, path, method, offset);
    switch (method) {
      case 'textDocument/completion':
        return completion(doc.text, offset);
      case 'textDocument/hover': {
        const { word, start } = wordAt(doc.text, offset);
        const hover = HOVERS[word];
        if (!hover) return null;
        return {
          contents: {
            kind: 'markdown',
            value: `\`\`\`csharp\n${hover[0]}\n\`\`\`${hover[1] ? `\n\n${hover[1]}` : ''}`,
          },
          range: rangeOf(doc.text, start, word.length),
        };
      }
      case 'textDocument/signatureHelp':
        return signatureHelp(doc.text, offset);
      case 'textDocument/definition':
      case 'textDocument/implementation': {
        const { word } = wordAt(doc.text, offset);
        // A type or method of an assembly: Roslyn's decompiled document (issue #78).
        if (method === 'textDocument/definition') {
          const { demoAssemblyLocation } = await import('./demoDecompiled');
          const decompiled = demoAssemblyLocation(word);
          if (decompiled) return [decompiled];
        }
        const table = method === 'textDocument/definition' ? DECLARATIONS : IMPLEMENTATIONS;
        const target = table[word];
        const location = target && (await locationOf(doc.root, target));
        return location ? [location] : [];
      }
      case 'textDocument/references': {
        // Every source of the server, the current file first (its text as edited).
        const { word } = wordAt(doc.text, offset);
        if (!word) return [];
        const others = (await sourcesOf(tabId, language, doc.root)).filter((f) => f.path !== path);
        return [{ path, text: doc.text }, ...others].flatMap((f) =>
          f.text.length > DEMO_MAX_TEXT
            ? []
            : [...f.text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map((m) => ({
                uri: `file://${doc.root}/${f.path}`,
                path: f.path,
                range: rangeOf(f.text, m.index, word.length),
              })),
        );
      }
      case 'textDocument/documentSymbol':
        return demoDocumentSymbols(doc.text);
      case 'textDocument/codeLens': {
        if (languageOf(language) !== 'csharp') return [];
        // Types and members declared in the file (their name), resolved later.
        const declaration =
          /\b(?:class|record|interface|struct|enum)\s+(\w+)|\b(?:public|internal|private|protected)\s+(?:static\s+|async\s+|virtual\s+|override\s+)*[\w<>?,[\] ]+?\s+(\w+)\s*\(/g;
        return [...doc.text.matchAll(declaration)].map((m) => {
          const name = m[1] ?? m[2];
          const index = m.index + m[0].lastIndexOf(name);
          return { range: rangeOf(doc.text, index, name.length), data: { name, root: doc.root } };
        });
      }
      case 'textDocument/inlayHint': {
        // Types of `var` and names of literal arguments (demoInlayHints.ts).
        const range = (params as { range?: { start: Position; end: Position } }).range;
        const from = range ? offsetAt(doc.text, range.start) : 0;
        const to = range ? offsetAt(doc.text, range.end) : doc.text.length;
        const sources = (await sourcesOf(tabId, language, doc.root)).map((source) => source.text);
        return demoInlayHints(doc.text, from, to, sources);
      }
      case 'textDocument/semanticTokens/full':
      case 'textDocument/semanticTokens/full/delta':
        return { resultId: String(Date.now()), data: demoSemanticTokens(doc.text) };
      default:
        return null;
    }
  },
  capabilities(tabId: string, language: string) {
    if (!servers.has(`${tabId}\n${language}`)) return null;
    if (languageOf(language) === 'typescript')
      return {
        completionProvider: {
          triggerCharacters: ['.', '"', "'", '/', '@', '<'],
          resolveProvider: true,
        },
        signatureHelpProvider: { triggerCharacters: ['(', ',', '<'], retriggerCharacters: [')'] },
        hoverProvider: true,
        definitionProvider: true,
        implementationProvider: true,
        referencesProvider: true,
        documentSymbolProvider: true,
        workspaceSymbolProvider: true,
        renameProvider: { prepareProvider: true },
        semanticTokensProvider: { legend: TS_LEGEND, full: true, range: true },
        codeActionProvider: {
          codeActionKinds: ['quickfix', 'refactor', 'source.organizeImports.ts'],
        },
        executeCommandProvider: { commands: ['_typescript.applyRefactoring'] },
        documentFormattingProvider: true,
        documentRangeFormattingProvider: true,
      };
    if (language !== 'csharp') return null;
    return {
      completionProvider: { triggerCharacters: ['.', '<', '"'], resolveProvider: true },
      signatureHelpProvider: { triggerCharacters: ['(', ','], retriggerCharacters: [')'] },
      hoverProvider: true,
      definitionProvider: true,
      implementationProvider: true,
      referencesProvider: true,
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      renameProvider: { prepareProvider: true },
      inlayHintProvider: true,
      codeLensProvider: { resolveProvider: true },
      semanticTokensProvider: {
        legend: { tokenTypes: TOKEN_TYPES, tokenModifiers: ['static', 'deprecated'] },
        full: { delta: true },
      },
      diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false },
      codeActionProvider: { codeActionKinds: ['quickfix', 'refactor'], resolveProvider: true },
      documentFormattingProvider: true,
      documentRangeFormattingProvider: true,
      ...HIERARCHY_CAPABILITIES,
    };
  },
  async restart(tabId: string, language: string) {
    servers.delete(`${tabId}\n${language}`);
    const server = languageOf(language) === 'typescript' ? 'TypeScript' : 'Roslyn';
    emit({ kind: 'state', tabId, language, state: 'stopped', server, restarted: false });
  },
  async stop(tabId: string) {
    for (const key of [...servers.keys()]) if (key.startsWith(`${tabId}\n`)) servers.delete(key);
    for (const key of [...docs.keys()]) if (key.startsWith(`${tabId}\n`)) docs.delete(key);
  },
  listen(listener: (event: LspEvent) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async toolsStatus(): Promise<ToolStatus[]> {
    return [
      {
        name: 'roslyn',
        displayName: 'Roslyn Language Server',
        version: '5.13.0-1.26514.10',
        license: 'MIT',
        installed: downloaded.has('csharp'),
        available: true,
        size: 66_639_284,
      },
      {
        name: 'typescript-language-server',
        displayName: 'TypeScript Language Server',
        version: '6.0.2',
        license: 'Apache-2.0 AND MIT',
        installed: downloaded.has('typescript'),
        available: true,
        size: 517_038,
      },
      {
        name: 'typescript',
        displayName: 'TypeScript',
        version: '6.0.3',
        license: 'Apache-2.0',
        installed: downloaded.has('typescript'),
        available: true,
        size: 4_515_854,
      },
    ];
  },
};

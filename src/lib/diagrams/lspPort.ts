// What the class and usage diagrams (issue #54) ask of the language servers, behind an interface
// so that the builders (classes.ts, usages.ts) are pure and tested with recorded answers. The real
// port is `diagramPort` of src/editor/lsp.ts (open documents through the bridge, with the Angular
// companion merged; other files opened in the server for the time of the request); paths of the
// answers are already locations of the workspace (`@<id>/…` in an attached folder).

export interface LspPosition {
  line: number;
  character: number;
}
export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

/** `DocumentSymbol` (hierarchical) or `SymbolInformation` (flat). */
export interface LspSymbol {
  name: string;
  kind: number;
  detail?: string;
  containerName?: string;
  range?: LspRange;
  selectionRange?: LspRange;
  location?: { path?: string; range: LspRange };
  children?: LspSymbol[];
}

/** `TypeHierarchyItem` / `CallHierarchyItem` (kept whole: sent back as is). */
export interface HierarchyItem {
  name: string;
  kind: number;
  detail?: string;
  uri: string;
  /** Location added by the engine next to the URI (absent outside the workspace). */
  path?: string;
  range: LspRange;
  selectionRange: LspRange;
  data?: unknown;
}

/** `Location` or `LocationLink`, with the engine's paths. */
export interface LspLocation {
  path?: string;
  range?: LspRange;
  targetPath?: string;
  targetRange?: LspRange;
  targetSelectionRange?: LspRange;
}

export interface LspPort {
  /** Key of the server of a file (`csharp`, `typescript`, `typescript@ui`), `null`: none. */
  serverOf(path: string): Promise<string | null>;
  /** Capabilities of a server (started if needed), `null` when it does not run. */
  capabilities(server: string): Promise<Record<string, unknown> | null>;
  /** A request about a file (`textDocument/…`); `null` when it failed or was cancelled. */
  file<T>(path: string, method: string, params: object, signal?: AbortSignal): Promise<T | null>;
  /** A request about a hierarchy item (`typeHierarchy/…`, `callHierarchy/…`). */
  item<T>(server: string, method: string, params: object, signal?: AbortSignal): Promise<T | null>;
  /** Text of a file (declarations are read from it), `null` when unreadable. */
  text(path: string): Promise<string | null>;
}

/**
 * The real port, registered by the editor's bridge when the editor chunk loads (the diagram
 * window loads that chunk when no editor was shown yet): no static import of the editor here.
 */
let factory: ((tabId: string, root: string) => LspPort) | null = null;
export function setPortFactory(next: (tabId: string, root: string) => LspPort) {
  factory = next;
}
export const portFactory = () => factory;

/** Thrown when the diagram was closed or asked again: the builders stop. */
export class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

export function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw new Cancelled();
}

/**
 * `fn` over `items`, `limit` at a time, results in order: a server answers one request at a
 * time per document anyway, a few in flight keep it busy without flooding it.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      checkSignal(signal);
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  checkSignal(signal);
  return out;
}

/** Path and range of a location or a location link. */
export function locationOf(l: LspLocation): { path: string; range: LspRange } | null {
  const path = l.targetPath ?? l.path;
  const range = l.targetSelectionRange ?? l.targetRange ?? l.range;
  return path && range ? { path, range } : null;
}

/** A workspace location (relative, or `@<id>/…`), not a library's absolute path. */
export const inWorkspace = (path: string | undefined): path is string =>
  !!path && !/^(\/|[a-z]:)/i.test(path) && !path.includes('://');

/** Contains: `inner` starts inside `outer`. */
export function rangeContains(outer: LspRange, at: LspPosition) {
  const after =
    at.line > outer.start.line ||
    (at.line === outer.start.line && at.character >= outer.start.character);
  const before =
    at.line < outer.end.line || (at.line === outer.end.line && at.character <= outer.end.character);
  return after && before;
}

/** The symbols of a `documentSymbol` answer, hierarchical (flat answers nested by container). */
export function symbolTree(answer: unknown): LspSymbol[] {
  if (!Array.isArray(answer)) return [];
  const symbols = answer as LspSymbol[];
  if (!symbols.length || symbols[0].range) return symbols;
  // SymbolInformation[]: the container's children by name.
  const byName = new Map<string, LspSymbol>();
  const roots: LspSymbol[] = [];
  for (const s of symbols) {
    const node: LspSymbol = {
      ...s,
      range: s.location?.range,
      selectionRange: s.location?.range,
      children: [],
    };
    const parent = s.containerName ? byName.get(s.containerName) : undefined;
    if (parent) parent.children!.push(node);
    else roots.push(node);
    byName.set(s.name, node);
  }
  return roots;
}

/** LSP SymbolKind values the diagrams use. */
export const SK = {
  module: 2,
  namespace: 3,
  package: 4,
  class: 5,
  method: 6,
  property: 7,
  field: 8,
  constructor: 9,
  enum: 10,
  interface: 11,
  function: 12,
  variable: 13,
  constant: 14,
  enumMember: 22,
  struct: 23,
  event: 24,
} as const;

export const TYPE_KINDS: ReadonlySet<number> = new Set([
  SK.class,
  SK.enum,
  SK.interface,
  SK.struct,
]);
export const CALLABLE_KINDS: ReadonlySet<number> = new Set([
  SK.method,
  SK.constructor,
  SK.function,
  SK.property,
  SK.field,
  SK.event,
]);

/** `PlaceOrder(Guid, int)` → `PlaceOrder` (Roslyn names its methods with their parameters). */
export const bareName = (name: string) => name.replace(/\s*[(<].*$/s, '').trim() || name;

/** 1-based place of an LSP position. */
export const placeOf = (path: string, at: LspPosition) => ({
  path,
  line: at.line + 1,
  column: at.character + 1,
});

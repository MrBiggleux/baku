// Outline of a document (Outline panel, issue #70): the symbols of the active document of a main
// tab, whatever their source (language server, Markdown headings, JSON / XML structure), as one
// tree; and the pure operations of the panel on it: stable keys, visible rows (filter, sort,
// collapsed nodes), the symbol under the cursor. Tested in outline.test.ts.

/**
 * Kinds of symbols: LSP `SymbolKind` (1 file … 26 type parameter), and Baku's own beyond them
 * for the outlines that do not come from a language server.
 */
export const OUTLINE_KINDS = {
  string: 15,
  number: 16,
  boolean: 17,
  array: 18,
  object: 19,
  null: 21,
  /** A Markdown heading, or a title of a plain text. */
  heading: 101,
  /** An XML element. */
  element: 102,
} as const;

/** A position in a document: 1-based line and column (UTF-16 units, as Monaco). */
export interface OutlinePosition {
  line: number;
  column: number;
}

export interface OutlineSymbol {
  name: string;
  /** Secondary text (a signature, a value, the `Include` of an MSBuild item). */
  detail: string;
  kind: number;
  deprecated?: boolean;
  /** The whole symbol (its body included), end included. */
  start: OutlinePosition;
  end: OutlinePosition;
  /** Where to go: its name. */
  at: OutlinePosition;
  /** Length of the name at `at` (selected when going there). */
  length: number;
  /** Anchor of a heading in the Markdown preview. */
  anchor?: string;
  children: OutlineSymbol[];
}

/** What produced an outline. */
export type OutlineSource = 'lsp' | 'markdown' | 'json' | 'xml' | 'text';

export interface DocumentOutline {
  /** Document, relative to the workspace root. */
  path: string;
  source: OutlineSource;
  symbols: readonly OutlineSymbol[];
  /** The structure was cut after `MAX_NODES` nodes (a very large file). */
  truncated?: boolean;
}

/** Most nodes of a structural outline (JSON, XML): the rest of a huge file is left out. */
export const MAX_NODES = 10_000;

export type OutlineSort = 'position' | 'name' | 'kind';
export const OUTLINE_SORTS: readonly OutlineSort[] = ['position', 'name', 'kind'];

const before = (a: OutlinePosition, b: OutlinePosition) =>
  a.line < b.line || (a.line === b.line && a.column < b.column);

/** `position` is inside the symbol (both ends included). */
export const contains = (s: OutlineSymbol, position: OutlinePosition) =>
  !before(position, s.start) && !before(s.end, position);

// --- Equality (the store writes nothing when the outline did not change) --------------------

const samePosition = (a: OutlinePosition, b: OutlinePosition) =>
  a.line === b.line && a.column === b.column;

export function sameSymbols(a: readonly OutlineSymbol[], b: readonly OutlineSymbol[]): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      return (
        x.name === y.name &&
        x.detail === y.detail &&
        x.kind === y.kind &&
        !!x.deprecated === !!y.deprecated &&
        x.length === y.length &&
        x.anchor === y.anchor &&
        samePosition(x.start, y.start) &&
        samePosition(x.end, y.end) &&
        samePosition(x.at, y.at) &&
        sameSymbols(x.children, y.children)
      );
    })
  );
}

// --- Keys -----------------------------------------------------------------------------------

/** A symbol with its key: its parent's key and its name (`#2` for the second of that name). */
export interface KeyedSymbol {
  key: string;
  symbol: OutlineSymbol;
  children: KeyedSymbol[];
}

/**
 * Keys of the symbols, stable across edits that do not rename them (collapsed nodes and the
 * selection survive a refresh). Overloads get `#2`, `#3`… in the order of the document.
 */
export function keyed(symbols: readonly OutlineSymbol[], parent = ''): KeyedSymbol[] {
  const seen = new Map<string, number>();
  return symbols.map((symbol) => {
    const n = (seen.get(symbol.name) ?? 0) + 1;
    seen.set(symbol.name, n);
    const key = `${parent}/${symbol.name}${n > 1 ? `#${n}` : ''}`;
    return { key, symbol, children: keyed(symbol.children, key) };
  });
}

/** Keys of the nodes that have children (collapse all). */
export function expandableKeys(nodes: readonly KeyedSymbol[]): string[] {
  return nodes.flatMap((n) =>
    n.children.length ? [n.key, ...expandableKeys(n.children)] : expandableKeys(n.children),
  );
}

/**
 * The deepest symbol containing the position, with the keys of its ancestors (outermost
 * first); `null` outside every symbol.
 */
export function symbolAt(
  nodes: readonly KeyedSymbol[],
  position: OutlinePosition,
): { key: string; ancestors: string[] } | null {
  let found: { key: string; ancestors: string[] } | null = null;
  let level = nodes;
  const ancestors: string[] = [];
  for (;;) {
    // The last one that contains it: the innermost of symbols that share a start (a field and
    // its accessor), and the next sibling when one ends on the line where the other starts.
    let inner: KeyedSymbol | undefined;
    for (const node of level) if (contains(node.symbol, position)) inner = node;
    if (!inner) return found;
    found = { key: inner.key, ancestors: [...ancestors] };
    ancestors.push(inner.key);
    level = inner.children;
  }
}

// --- Rows -----------------------------------------------------------------------------------

export interface OutlineRow {
  key: string;
  symbol: OutlineSymbol;
  depth: number;
  expandable: boolean;
  expanded: boolean;
  /** Matches the filter (its ancestors are shown too, without matching). */
  match: boolean;
}

export interface RowOptions {
  collapsed: ReadonlySet<string>;
  /** Text searched in the names, case and accents ignored; empty: every symbol. */
  filter: string;
  sort: OutlineSort;
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Siblings in the chosen order (position: the document's, by start). */
function sorted(nodes: readonly KeyedSymbol[], sort: OutlineSort): readonly KeyedSymbol[] {
  const byPosition = (a: KeyedSymbol, b: KeyedSymbol) =>
    a.symbol.start.line - b.symbol.start.line || a.symbol.start.column - b.symbol.start.column;
  switch (sort) {
    case 'position':
      return [...nodes].sort(byPosition);
    case 'name':
      return [...nodes].sort(
        (a, b) => collator.compare(a.symbol.name, b.symbol.name) || byPosition(a, b),
      );
    case 'kind':
      return [...nodes].sort((a, b) => a.symbol.kind - b.symbol.kind || byPosition(a, b));
  }
}

/**
 * Visible rows of the tree: depth first, siblings sorted, children of collapsed nodes left out.
 * With a filter, the matching symbols and their ancestors (expanded whatever their state).
 */
export function outlineRows(nodes: readonly KeyedSymbol[], options: RowOptions): OutlineRow[] {
  const query = fold(options.filter.trim());
  const rows: OutlineRow[] = [];
  // Whether a node or one of its descendants matches, computed once per node.
  const hits = new Map<string, boolean>();
  const hit = (node: KeyedSymbol): boolean => {
    let found = hits.get(node.key);
    if (found === undefined) {
      found = fold(node.symbol.name).includes(query);
      for (const child of node.children) if (hit(child)) found = true;
      hits.set(node.key, found);
    }
    return found;
  };
  const visit = (level: readonly KeyedSymbol[], depth: number) => {
    for (const node of sorted(level, options.sort)) {
      if (query && !hit(node)) continue;
      const expandable = node.children.length > 0;
      const expanded = expandable && (!!query || !options.collapsed.has(node.key));
      rows.push({
        key: node.key,
        symbol: node.symbol,
        depth,
        expandable,
        expanded,
        match: !query || fold(node.symbol.name).includes(query),
      });
      if (expanded) visit(node.children, depth + 1);
    }
  };
  visit(nodes, 0);
  return rows;
}

/** Number of symbols of an outline. */
export const countSymbols = (symbols: readonly OutlineSymbol[]): number =>
  symbols.reduce((n, s) => n + 1 + countSymbols(s.children), 0);

// --- Markdown -------------------------------------------------------------------------------

/** A heading of a Markdown document (markdown/render.ts). */
export interface HeadingEntry {
  /** Depth, from 1 (`#`) to 6. */
  level: number;
  text: string;
  /** First line, 0-based. */
  line: number;
  anchor: string;
}

/**
 * Headings → tree: each heading holds the deeper ones that follow it, and its section runs to
 * the line before the next heading of its level or higher (or the end of the document).
 */
export function markdownOutline(
  headings: readonly HeadingEntry[],
  lineCount: number,
): OutlineSymbol[] {
  const roots: OutlineSymbol[] = [];
  const open: { level: number; symbol: OutlineSymbol }[] = [];
  const close = (level: number, line: number) => {
    while (open.length && open[open.length - 1].level >= level) {
      const { symbol } = open.pop()!;
      symbol.end = { line: Math.max(symbol.start.line, line), column: Number.MAX_SAFE_INTEGER };
    }
  };
  for (const h of headings) {
    // The section above ends on the line before this heading (`line` is 0-based).
    close(h.level, h.line);
    const symbol: OutlineSymbol = {
      name: h.text,
      detail: '',
      kind: OUTLINE_KINDS.heading,
      start: { line: h.line + 1, column: 1 },
      end: { line: h.line + 1, column: Number.MAX_SAFE_INTEGER },
      at: { line: h.line + 1, column: 1 },
      length: 0,
      anchor: h.anchor,
      children: [],
    };
    (open.length ? open[open.length - 1].symbol.children : roots).push(symbol);
    open.push({ level: h.level, symbol });
  }
  close(0, lineCount);
  return roots;
}

// LSP → Monaco conversions of the bridge (lsp.ts). Pure module, tested, without Monaco: the
// Monaco enumeration values are written as numbers (stable public API of monaco-editor).
//
// LSP positions are 0-based (line, UTF-16 character), Monaco's 1-based (line, column in UTF-16
// units too): only an offset of one, no re-encoding.
import type { OutlineSymbol } from '../lib/outline';
import type { LspTextChange } from '../lib/types';

export interface LspPosition {
  line: number;
  character: number;
}
export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}
export interface MonacoRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export const toRange = (range: LspRange): MonacoRange => ({
  startLineNumber: range.start.line + 1,
  startColumn: range.start.character + 1,
  endLineNumber: range.end.line + 1,
  endColumn: range.end.character + 1,
});

export const toPosition = (lineNumber: number, column: number): LspPosition => ({
  line: lineNumber - 1,
  character: column - 1,
});

/** A content change of a Monaco model (`IModelContentChange`). */
export interface ModelChange {
  range: MonacoRange;
  rangeOffset: number;
  text: string;
}

/**
 * Changes of one Monaco edit as LSP incremental changes. Monaco's ranges all refer to the text
 * before the edit, LSP applies them one after the other: from the end of the text, each
 * change leaves the positions of the next ones untouched.
 */
export function toTextChanges(changes: readonly ModelChange[]): LspTextChange[] {
  return [...changes]
    .sort((a, b) => b.rangeOffset - a.rangeOffset)
    .map((c) => ({
      startLine: c.range.startLineNumber - 1,
      startCharacter: c.range.startColumn - 1,
      endLine: c.range.endLineNumber - 1,
      endCharacter: c.range.endColumn - 1,
      text: c.text,
    }));
}

/** LSP `CompletionItemKind` (1-based) → Monaco `languages.CompletionItemKind`. */
const COMPLETION_KINDS: Record<number, number> = {
  1: 18, // Text
  2: 0, // Method
  3: 1, // Function
  4: 2, // Constructor
  5: 3, // Field
  6: 4, // Variable
  7: 5, // Class
  8: 7, // Interface
  9: 8, // Module
  10: 9, // Property
  11: 12, // Unit
  12: 13, // Value
  13: 15, // Enum
  14: 17, // Keyword
  15: 27, // Snippet
  16: 19, // Color
  17: 20, // File
  18: 21, // Reference
  19: 23, // Folder
  20: 16, // EnumMember
  21: 14, // Constant
  22: 6, // Struct
  23: 10, // Event
  24: 11, // Operator
  25: 24, // TypeParameter
};

/** LSP `MarkupContent`, `MarkedString` or an array of them → Monaco Markdown strings. */
export function toMarkdown(contents: unknown): { value: string }[] {
  if (contents == null) return [];
  if (Array.isArray(contents)) return contents.flatMap(toMarkdown);
  if (typeof contents === 'string') return contents ? [{ value: contents }] : [];
  const c = contents as { kind?: string; value?: string; language?: string };
  if (typeof c.value !== 'string' || !c.value) return [];
  if (c.language) return [{ value: `\`\`\`${c.language}\n${c.value}\n\`\`\`` }];
  // Plain text: escaped so that it is not read as Markdown.
  if (c.kind === 'plaintext')
    return [{ value: c.value.replace(/[\\`*_{}[\]()#+\-.!<>|]/g, '\\$&') }];
  return [{ value: c.value }];
}

const documentation = (doc: unknown) => {
  const parts = toMarkdown(doc);
  return parts.length ? { value: parts.map((p) => p.value).join('\n\n') } : undefined;
};

interface LspTextEdit {
  range?: LspRange;
  insert?: LspRange;
  replace?: LspRange;
  newText: string;
}

/** LSP `CompletionItem`, as the server sends it. */
export interface LspCompletionItem {
  label: string;
  labelDetails?: { detail?: string; description?: string };
  kind?: number;
  tags?: number[];
  detail?: string;
  documentation?: unknown;
  deprecated?: boolean;
  preselect?: boolean;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  insertTextFormat?: number;
  textEdit?: LspTextEdit;
  textEditText?: string;
  additionalTextEdits?: { range: LspRange; newText: string }[];
  commitCharacters?: string[];
  data?: unknown;
}

/** A converted item; `lsp` keeps the server's item for `completionItem/resolve`. */
export interface CompletionItem {
  label: string | { label: string; detail?: string; description?: string };
  kind: number;
  tags?: number[];
  detail?: string;
  documentation?: { value: string };
  sortText?: string;
  filterText?: string;
  preselect?: boolean;
  insertText: string;
  insertTextRules?: number;
  range: MonacoRange | { insert: MonacoRange; replace: MonacoRange };
  commitCharacters?: string[];
  additionalTextEdits?: { range: MonacoRange; text: string }[];
  lsp: LspCompletionItem;
}

/** Monaco's `CompletionItemInsertTextRule.InsertAsSnippet`. */
const INSERT_AS_SNIPPET = 4;

/**
 * LSP completion item → Monaco; `defaultRange`: the word at the cursor, for items without a
 * text edit (or `itemDefaults.editRange` of the list).
 */
export function toCompletionItem(
  item: LspCompletionItem,
  defaultRange: MonacoRange | { insert: MonacoRange; replace: MonacoRange },
): CompletionItem {
  const edit = item.textEdit;
  const range = edit
    ? edit.range
      ? toRange(edit.range)
      : { insert: toRange(edit.insert!), replace: toRange(edit.replace!) }
    : defaultRange;
  return {
    label: item.labelDetails
      ? {
          label: item.label,
          detail: item.labelDetails.detail,
          description: item.labelDetails.description,
        }
      : item.label,
    kind: COMPLETION_KINDS[item.kind ?? 1] ?? 18,
    tags: item.deprecated || item.tags?.includes(1) ? [1] : undefined,
    detail: item.detail,
    documentation: documentation(item.documentation),
    sortText: item.sortText,
    filterText: item.filterText,
    preselect: item.preselect,
    insertText: edit?.newText ?? item.textEditText ?? item.insertText ?? item.label,
    insertTextRules: item.insertTextFormat === 2 ? INSERT_AS_SNIPPET : undefined,
    range,
    commitCharacters: item.commitCharacters,
    additionalTextEdits: item.additionalTextEdits?.map((e) => ({
      range: toRange(e.range),
      text: e.newText,
    })),
    lsp: item,
  };
}

/** Details of a resolved item (`completionItem/resolve`) copied onto the Monaco item. */
export function resolveInto(item: CompletionItem, resolved: LspCompletionItem): CompletionItem {
  return {
    ...item,
    detail: resolved.detail ?? item.detail,
    documentation: documentation(resolved.documentation) ?? item.documentation,
    additionalTextEdits:
      resolved.additionalTextEdits?.map((e) => ({ range: toRange(e.range), text: e.newText })) ??
      item.additionalTextEdits,
  };
}

/** Items of a `textDocument/completion` answer (a list, an array or null). */
export function completionItems(answer: unknown): {
  items: LspCompletionItem[];
  incomplete: boolean;
  editRange?: LspRange | { insert: LspRange; replace: LspRange };
} {
  if (!answer) return { items: [], incomplete: false };
  if (Array.isArray(answer)) return { items: answer, incomplete: false };
  const list = answer as {
    items?: LspCompletionItem[];
    isIncomplete?: boolean;
    itemDefaults?: { editRange?: LspRange | { insert: LspRange; replace: LspRange } };
  };
  return {
    items: list.items ?? [],
    incomplete: !!list.isIncomplete,
    editRange: list.itemDefaults?.editRange,
  };
}

/** A place in the workspace: `path` relative to its root (added by the engine). */
export interface Place {
  path: string;
  range: MonacoRange;
  /** Highlighted part of the source (LocationLink). */
  origin?: MonacoRange;
}

/** `Location`, `Location[]`, `LocationLink[]` → places (URIs outside a file dropped). */
export function toPlaces(answer: unknown): Place[] {
  if (!answer) return [];
  const list = Array.isArray(answer) ? answer : [answer];
  const out: Place[] = [];
  for (const entry of list as Record<string, unknown>[]) {
    if (typeof entry.targetPath === 'string')
      out.push({
        path: entry.targetPath,
        range: toRange((entry.targetSelectionRange ?? entry.targetRange) as LspRange),
        origin: entry.originSelectionRange
          ? toRange(entry.originSelectionRange as LspRange)
          : undefined,
      });
    else if (typeof entry.path === 'string')
      out.push({ path: entry.path, range: toRange(entry.range as LspRange) });
  }
  return out;
}

/** A relative path of the workspace (not an absolute one outside of it). */
export const isRelative = (path: string) => !/^(\/|[a-z]:)/i.test(path);

/** LSP `SignatureHelp` → Monaco `SignatureHelp`. */
export function toSignatureHelp(answer: unknown) {
  const help = answer as {
    signatures?: {
      label: string;
      documentation?: unknown;
      parameters?: { label: string | [number, number]; documentation?: unknown }[];
      activeParameter?: number;
    }[];
    activeSignature?: number;
    activeParameter?: number;
  } | null;
  if (!help?.signatures?.length) return null;
  return {
    signatures: help.signatures.map((s) => ({
      label: s.label,
      documentation: documentation(s.documentation),
      parameters: (s.parameters ?? []).map((p) => ({
        label: p.label,
        documentation: documentation(p.documentation),
      })),
      activeParameter: s.activeParameter,
    })),
    activeSignature: help.activeSignature ?? 0,
    activeParameter: help.activeParameter ?? 0,
  };
}

/** A Monaco `DocumentSymbol`. */
export interface DocSymbol {
  name: string;
  detail: string;
  /** Monaco `SymbolKind` (LSP's minus one). */
  kind: number;
  tags: number[];
  range: MonacoRange;
  selectionRange: MonacoRange;
  children: DocSymbol[];
}

/** `DocumentSymbol[]` (hierarchical) or `SymbolInformation[]` (flat, nested here) → Monaco symbols. */
export function toSymbols(answer: unknown): DocSymbol[] {
  if (!Array.isArray(answer)) return [];
  const flat = answer.some((s) => !!s && typeof s === 'object' && 'location' in s);
  const symbols = answer.map((s: Record<string, unknown>): DocSymbol => {
    const range = toRange(
      (s.range ?? (s.location as { range: LspRange } | undefined)?.range) as LspRange,
    );
    return {
      name: String(s.name),
      detail: typeof s.detail === 'string' ? s.detail : '',
      kind: Math.max(0, Number(s.kind ?? 1) - 1),
      tags: (s.tags as number[] | undefined)?.includes(1) || s.deprecated ? [1] : [],
      range,
      selectionRange: s.selectionRange ? toRange(s.selectionRange as LspRange) : range,
      children: toSymbols(s.children),
    };
  });
  return flat
    ? nest(
        symbols,
        answer.map((s: { containerName?: unknown }) =>
          typeof s.containerName === 'string' ? s.containerName : '',
        ),
      )
    : symbols;
}

const startsBefore = (a: MonacoRange, b: MonacoRange) =>
  a.startLineNumber - b.startLineNumber || a.startColumn - b.startColumn;
const endsAfter = (a: MonacoRange, b: MonacoRange) =>
  a.endLineNumber - b.endLineNumber || a.endColumn - b.endColumn;

/** `outer` holds `inner` (and is not the same range). */
const holds = (outer: MonacoRange, inner: MonacoRange) =>
  startsBefore(outer, inner) <= 0 &&
  endsAfter(outer, inner) >= 0 &&
  (startsBefore(outer, inner) !== 0 || endsAfter(outer, inner) !== 0);

/**
 * Flat `SymbolInformation` → tree: each symbol goes into the innermost one whose range holds
 * its own; a server that only gives the range of the names is nested by `containerName` (the
 * last symbol of that name before it).
 */
export function nest(symbols: DocSymbol[], containers: string[]): DocSymbol[] {
  const order = symbols
    .map((symbol, i) => ({ symbol, container: containers[i] ?? '' }))
    .sort(
      (a, b) =>
        startsBefore(a.symbol.range, b.symbol.range) || -endsAfter(a.symbol.range, b.symbol.range),
    );
  const roots: DocSymbol[] = [];
  const stack: DocSymbol[] = [];
  const byName = new Map<string, DocSymbol>();
  for (const { symbol, container } of order) {
    while (stack.length && !holds(stack[stack.length - 1].range, symbol.range)) stack.pop();
    const parent =
      stack[stack.length - 1] ?? (container ? byName.get(container) : undefined) ?? null;
    (parent ? parent.children : roots).push(symbol);
    stack.push(symbol);
    byName.set(symbol.name, symbol);
  }
  return roots;
}

/** Monaco symbols → the outline's (Outline panel, issue #70); LSP kinds again (1-based). */
export function outlineOf(symbols: DocSymbol[]): OutlineSymbol[] {
  return symbols.map((s) => ({
    name: s.name,
    detail: s.detail,
    kind: s.kind + 1,
    deprecated: s.tags.includes(1) || undefined,
    start: { line: s.range.startLineNumber, column: s.range.startColumn },
    end: { line: s.range.endLineNumber, column: s.range.endColumn },
    at: { line: s.selectionRange.startLineNumber, column: s.selectionRange.startColumn },
    length:
      s.selectionRange.startLineNumber === s.selectionRange.endLineNumber
        ? s.selectionRange.endColumn - s.selectionRange.startColumn
        : 0,
    children: outlineOf(s.children),
  }));
}

/** LSP diagnostic, as the server sends it. */
export interface LspDiagnostic {
  range: LspRange;
  severity?: number;
  code?: string | number;
  codeDescription?: { href: string };
  source?: string;
  message: string;
  tags?: number[];
}

/** LSP `DiagnosticSeverity` (1 error … 4 hint) → Monaco `MarkerSeverity`. */
const SEVERITIES: Record<number, number> = { 1: 8, 2: 4, 3: 2, 4: 1 };

/** Diagnostic → Monaco marker data (the code's link is added by the bridge). */
export function toMarker(d: LspDiagnostic) {
  return {
    ...toRange(d.range),
    severity: SEVERITIES[d.severity ?? 1] ?? 8,
    message: d.message,
    source: d.source,
    code: d.code === undefined ? undefined : String(d.code),
    // Unnecessary (faded) and deprecated (struck through); Roslyn's own tags are ignored.
    tags: d.tags?.filter((t) => t === 1 || t === 2),
  };
}

/** An inlay hint for Monaco (`languages.InlayHint`, without the command and location parts). */
export interface MonacoInlayHint {
  label: string | { label: string; tooltip?: string }[];
  position: { lineNumber: number; column: number };
  /** 1: type, 2: parameter (the same values in LSP and Monaco). */
  kind?: 1 | 2;
  tooltip?: string;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

const tooltipText = (tooltip: unknown): string | undefined =>
  typeof tooltip === 'string'
    ? tooltip
    : tooltip &&
        typeof tooltip === 'object' &&
        typeof (tooltip as { value?: unknown }).value === 'string'
      ? (tooltip as { value: string }).value
      : undefined;

/**
 * `textDocument/inlayHint` → Monaco's hints (issue: inlay hints of parameter names and inferred
 * types). Label parts keep their text and tooltip; their locations and commands are dropped.
 */
export function toInlayHints(answer: unknown): MonacoInlayHint[] {
  if (!Array.isArray(answer)) return [];
  const out: MonacoInlayHint[] = [];
  for (const raw of answer as Record<string, unknown>[]) {
    const position = raw?.position as LspPosition | undefined;
    if (!position || typeof position.line !== 'number') continue;
    let label: MonacoInlayHint['label'];
    if (typeof raw.label === 'string') label = raw.label;
    else if (Array.isArray(raw.label))
      label = (raw.label as { value?: unknown; tooltip?: unknown }[])
        .filter((part) => typeof part?.value === 'string')
        .map((part) => {
          const tooltip = tooltipText(part.tooltip);
          return { label: part.value as string, ...(tooltip ? { tooltip } : {}) };
        });
    else continue;
    if (Array.isArray(label) && !label.length) continue;
    const tooltip = tooltipText(raw.tooltip);
    out.push({
      label,
      position: { lineNumber: position.line + 1, column: position.character + 1 },
      ...(raw.kind === 1 || raw.kind === 2 ? { kind: raw.kind } : {}),
      ...(tooltip ? { tooltip } : {}),
      ...(raw.paddingLeft === true ? { paddingLeft: true } : {}),
      ...(raw.paddingRight === true ? { paddingRight: true } : {}),
    });
  }
  return out;
}

/** A code lens of a server, kept to be resolved later (its title and command). */
export interface ServerCodeLens {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
  lsp: Record<string, unknown>;
}

/** `textDocument/codeLens` → the lenses, resolved later (`codeLens/resolve`). */
export function toCodeLenses(answer: unknown): ServerCodeLens[] {
  if (!Array.isArray(answer)) return [];
  return (answer as Record<string, unknown>[])
    .filter((lens) => lens && typeof lens === 'object' && lens.range)
    .map((lens) => ({ range: toRange(lens.range as Parameters<typeof toRange>[0]), lsp: lens }));
}

/**
 * Lines of the symbol a code lens stands for (a type or a member, its whole body): the innermost
 * symbol named on the lens's line, else the innermost containing it; `null` when none does.
 */
export function symbolLinesAt(
  symbols: readonly DocSymbol[],
  line: number,
): { start: number; end: number } | null {
  let named: DocSymbol | null = null;
  let containing: DocSymbol | null = null;
  const walk = (list: readonly DocSymbol[]) => {
    for (const symbol of list) {
      if (symbol.range.startLineNumber > line || symbol.range.endLineNumber < line) continue;
      containing = symbol;
      if (symbol.selectionRange.startLineNumber === line) named = symbol;
      walk(symbol.children);
    }
  };
  walk(symbols);
  const found = (named ?? containing) as DocSymbol | null;
  return found ? { start: found.range.startLineNumber, end: found.range.endLineNumber } : null;
}

/** What a resolved lens does in Baku: show the references or the implementations at a place. */
export interface LensAction {
  kind: 'references' | 'implementations';
  /** Count read from the server's title (`3 references`), shown in the UI's language. */
  count: number | null;
  title: string;
}

/**
 * The action of a resolved lens, from its command: Roslyn's `roslyn.client.peekReferences`,
 * rust-analyzer's `rust-analyzer.showReferences` (and their implementations); `null` for a
 * command Baku cannot run (run, debug…): the lens is then not shown.
 */
export function lensAction(lens: unknown): LensAction | null {
  const command = (lens as { command?: { title?: unknown; command?: unknown } })?.command;
  if (!command || typeof command.title !== 'string') return null;
  const id = typeof command.command === 'string' ? command.command : '';
  const title = command.title.trim();
  const kind =
    /implementation/i.test(id) || /implementation/i.test(title)
      ? 'implementations'
      : /reference/i.test(id) || /reference/i.test(title)
        ? 'references'
        : null;
  if (!kind) return null;
  const count = /^(\d+)\b/.exec(title);
  return { kind, count: count ? Number(count[1]) : null, title };
}

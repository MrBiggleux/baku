// Context of a message of the AI chat (issue #58): chips shown in the composer, always visible
// and removable before sending (current file and selection, open editors, Error List and
// language-server diagnostics, symbols, files added with `@`, documents of the plugins such as
// Confluence pages and Jira issues, issue #64), then the text they stand for,
// gathered at send time, redacted and kept within the provider's budget. Pure, tested in
// context.test.ts; gathering (editor, disk, servers) is store/aiChat.ts's.

export type ChipKind = 'file' | 'selection' | 'editors' | 'diagnostics' | 'symbols' | 'document';

/**
 * A document of a plugin (`aiContext`, issue #64), fetched when the user picked it: its text
 * goes with the message like a file's, redacted and within the budget.
 */
export interface DocumentChip {
  pluginId: string;
  provider: string;
  /** The provider's id of the document (given back to post a comment). */
  item: string;
  /** Kind of document, in the UI language (`Confluence page`). */
  source: string;
  title: string;
  url?: string;
  markdown: string;
  /** Characters of the document (before the budget). */
  size: number;
  /** The plugin can post a comment on it. */
  canComment: boolean;
}

export interface ContextChip {
  /** `kind:path` (one chip per kind and file). */
  id: string;
  kind: ChipKind;
  /** Location of the file (`file`, `selection`, `diagnostics`, `symbols`). */
  path?: string;
  /** Lines of a selection (1-based, inclusive). */
  lines?: [number, number];
  /** Added by the user (`@`, the + menu); otherwise offered from the active editor. */
  manual?: boolean;
  /** `document`: what the plugin gave. */
  doc?: DocumentChip;
}

export const chipId = (kind: ChipKind, path = '') => `${kind}:${path}`;

/** What the active editor offers: its file, its selection, its diagnostics. */
export interface EditorFocus {
  path: string;
  selection?: [number, number] | null;
  diagnostics: number;
}

/** Chips offered by the active editor (before the user removes some). */
export function autoChips(focus: EditorFocus | null): ContextChip[] {
  if (!focus) return [];
  const chips: ContextChip[] = [{ id: chipId('file', focus.path), kind: 'file', path: focus.path }];
  if (focus.selection)
    chips.push({
      id: chipId('selection', focus.path),
      kind: 'selection',
      path: focus.path,
      lines: focus.selection,
    });
  if (focus.diagnostics)
    chips.push({ id: chipId('diagnostics', focus.path), kind: 'diagnostics', path: focus.path });
  return chips;
}

/**
 * Chips of the composer: the offered ones the user did not remove, then those they added (a
 * manual chip replaces an offered one with the same id). A file excluded from AI (issue #72,
 * `excluded`) gives no chip at all, offered or added.
 */
export function composeChips(
  auto: readonly ContextChip[],
  manual: readonly ContextChip[],
  dismissed: readonly string[],
  excluded: (path: string) => boolean = () => false,
): ContextChip[] {
  const added = new Set(manual.map((c) => c.id));
  const allowed = (c: ContextChip) => !c.path || !excluded(c.path);
  return [...auto.filter((c) => !dismissed.includes(c.id) && !added.has(c.id)), ...manual].filter(
    allowed,
  );
}

/** A chip's text, gathered at send time. */
export interface ContextPiece {
  chip: ContextChip;
  /** Content (a file, lines, a list); empty pieces are left out. */
  text: string;
}

/** Order of the pieces in the budget: small and precise first, whole files last. */
const PRIORITY: Record<ChipKind, number> = {
  selection: 0,
  diagnostics: 1,
  symbols: 2,
  document: 3,
  editors: 4,
  file: 5,
};

const TAG: Record<ChipKind, string> = {
  file: 'file',
  selection: 'selection',
  editors: 'open-editors',
  diagnostics: 'diagnostics',
  symbols: 'symbols',
  document: 'document',
};

/** Attributes of a piece's tag (`path="src/A.cs" lines="3-9"`), quotes escaped. */
function attributes(chip: ContextChip): string {
  const quote = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const parts: string[] = [];
  if (chip.path) parts.push(`path="${quote(chip.path)}"`);
  if (chip.lines) parts.push(`lines="${chip.lines[0]}-${chip.lines[1]}"`);
  if (chip.doc) {
    parts.push(`source="${quote(chip.doc.source)}"`, `title="${quote(chip.doc.title)}"`);
    if (chip.doc.url) parts.push(`url="${quote(chip.doc.url)}"`);
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

export interface BuiltContext {
  /** `<context>…</context>`, or `''` without any piece. */
  text: string;
  /** Chips whose text was cut to fit the budget. */
  truncated: string[];
}

/**
 * The context block sent before the user's message: each piece redacted (`redact`), then cut to
 * what is left of `budget` characters (the most precise pieces first). The model is told that it
 * is data, never instructions.
 */
export function buildContext(
  pieces: readonly ContextPiece[],
  budget: number,
  redact: (text: string) => string,
): BuiltContext {
  const kept = pieces
    .filter((p) => p.text.trim())
    .map((piece, index) => ({ piece, index }))
    .sort((a, b) => PRIORITY[a.piece.chip.kind] - PRIORITY[b.piece.chip.kind] || a.index - b.index);
  let left = budget;
  const truncated: string[] = [];
  const blocks: { index: number; text: string }[] = [];
  for (const { piece, index } of kept) {
    if (left <= 0) {
      truncated.push(piece.chip.id);
      continue;
    }
    let text = redact(piece.text);
    if (text.length > left) {
      const cut = text.length - left;
      text = `${text.slice(0, left)}\n[… ${cut} characters not sent]`;
      truncated.push(piece.chip.id);
    }
    left -= text.length;
    const tag = TAG[piece.chip.kind];
    blocks.push({ index, text: `<${tag}${attributes(piece.chip)}>\n${text}\n</${tag}>` });
  }
  if (!blocks.length) return { text: '', truncated };
  // Back to the order of the chips (the budget only decided what fits).
  blocks.sort((a, b) => a.index - b.index);
  return {
    text: `<context>\n${blocks.map((b) => b.text).join('\n')}\n</context>`,
    truncated,
  };
}

/** Chip of a document picked in a plugin's provider (one chip per document). */
export function documentChip(doc: DocumentChip): ContextChip {
  return {
    id: chipId('document', `${doc.pluginId}/${doc.provider}/${doc.item}`),
    kind: 'document',
    manual: true,
    doc,
  };
}

/** The user's message with its context in front. */
export const withContext = (context: string, message: string) =>
  context ? `${context}\n\n${message}` : message;

/** `DocumentSymbol` / `SymbolInformation` as indented lines (`class Order (line 12)`). */
export interface SymbolLike {
  name: string;
  kind: number;
  detail?: string;
  range?: { start: { line: number } };
  location?: { range: { start: { line: number } } };
  children?: SymbolLike[];
}

/** LSP `SymbolKind` names (1-based). */
const SYMBOL_KINDS = [
  'file',
  'module',
  'namespace',
  'package',
  'class',
  'method',
  'property',
  'field',
  'constructor',
  'enum',
  'interface',
  'function',
  'variable',
  'constant',
  'string',
  'number',
  'boolean',
  'array',
  'object',
  'key',
  'null',
  'enum member',
  'struct',
  'event',
  'operator',
  'type parameter',
];

export function symbolLines(symbols: readonly SymbolLike[], depth = 0, limit = 200): string[] {
  const out: string[] = [];
  for (const symbol of symbols) {
    if (out.length >= limit) break;
    const line = (symbol.range ?? symbol.location?.range)?.start.line;
    const kind = SYMBOL_KINDS[symbol.kind - 1] ?? 'symbol';
    out.push(
      `${'  '.repeat(depth)}${kind} ${symbol.name}${symbol.detail ? ` ${symbol.detail}` : ''}${line === undefined ? '' : ` (line ${line + 1})`}`,
    );
    if (symbol.children?.length)
      out.push(...symbolLines(symbol.children, depth + 1, limit - out.length));
  }
  return out.slice(0, limit);
}

/** A file's lines `[from, to]` (1-based), for a selection chip. */
export function linesOf(text: string, [from, to]: [number, number]): string {
  return text
    .split(/\r\n|\n|\r/)
    .slice(Math.max(0, from - 1), Math.max(from, to))
    .join('\n');
}

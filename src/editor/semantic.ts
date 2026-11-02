// Semantic tokens of the language servers → Baku token types (scopes.ts), so that they take
// the `--syn-*` colours of the palette like the TextMate tokens. Pure module, tested.
//
// Monaco colours a semantic token with the theme rule of its type name (theme.ts defines one
// rule per Baku token type): the bridge (lsp.ts) gives Monaco Baku's own legend and maps the
// server's types onto it. Types without a Baku colour (punctuation, plain identifiers…) are
// dropped: the TextMate colour stays, never the default text colour.
//
// Two modifiers are kept (issue #27, "richer TypeScript colours"): `declaration` (the name
// where a symbol is declared, in bold) and `readonly` (`const` variables, `readonly`
// properties: the `--syn-readonly` colour). Monaco looks a token up as `type.modifier…` in the
// theme (`variable.declaration.readonly`), so theme.ts adds a rule for each combination
// (`SEMANTIC_RULES`).

/** Legend given to Monaco: Baku token types (TOKEN_STYLES keys). */
export const BAKU_LEGEND = {
  tokenTypes: [
    'namespace',
    'type',
    'interface',
    'struct',
    'enum',
    'function',
    'method',
    'parameter',
    'variable',
    'property',
    'constant',
    'keyword',
    'control',
    'string',
    'escape',
    'number',
    'regexp',
    'comment',
    'operator',
    'deprecated',
  ],
  /** Order matters: Monaco joins them in this order (`variable.declaration.readonly`). */
  tokenModifiers: ['declaration', 'readonly'],
};

/** Types whose declarations are shown in bold. */
const DECLARED = [
  'namespace',
  'type',
  'interface',
  'struct',
  'enum',
  'function',
  'method',
  'parameter',
  'variable',
  'property',
  'constant',
];
/** Types that can be read-only (`const`, `readonly`). */
const READONLY = ['variable', 'property'];

/**
 * Theme rules of the modifiers: token, colour (`--syn-*` name) and font style. A rule exists for
 * every combination Monaco may look up, the base type's own colour for a declaration.
 */
export function semanticRules(
  colorOf: (type: string) => string,
): { token: string; color: string; fontStyle?: string }[] {
  const rules: { token: string; color: string; fontStyle?: string }[] = [];
  for (const type of DECLARED) {
    const readonly = READONLY.includes(type);
    rules.push({ token: `${type}.declaration`, color: colorOf(type), fontStyle: 'bold' });
    if (readonly) {
      rules.push({ token: `${type}.readonly`, color: 'readonly' });
      rules.push({ token: `${type}.declaration.readonly`, color: 'readonly', fontStyle: 'bold' });
    }
  }
  return rules;
}

/** Server token type (LSP standard names and Roslyn's own) → Baku token type. */
const TOKEN_TYPES: Record<string, string> = {
  namespace: 'namespace',
  module: 'namespace',
  type: 'type',
  class: 'type',
  recordClass: 'type',
  delegate: 'type',
  typeParameter: 'type',
  interface: 'interface',
  struct: 'struct',
  recordStruct: 'struct',
  enum: 'enum',
  function: 'function',
  method: 'method',
  // typescript-language-server: methods are `member`.
  member: 'method',
  extensionMethod: 'method',
  operatorOverloaded: 'method',
  parameter: 'parameter',
  variable: 'variable',
  local: 'variable',
  label: 'variable',
  property: 'property',
  field: 'property',
  event: 'property',
  enumMember: 'constant',
  constant: 'constant',
  macro: 'keyword',
  keyword: 'keyword',
  modifier: 'keyword',
  preprocessorKeyword: 'keyword',
  controlKeyword: 'control',
  string: 'string',
  stringVerbatim: 'string',
  stringEscapeCharacter: 'escape',
  number: 'number',
  regexp: 'regexp',
  comment: 'comment',
  // Code excluded by `#if`: dimmed like a comment.
  excludedCode: 'comment',
  operator: 'operator',
};

export interface ServerLegend {
  tokenTypes: string[];
  tokenModifiers: string[];
}

/** Baku index of each server type index (-1: dropped). */
export function legendMap(legend: ServerLegend): Int32Array {
  const map = new Int32Array(legend.tokenTypes.length).fill(-1);
  legend.tokenTypes.forEach((type, i) => {
    const baku = TOKEN_TYPES[type] ?? (type.startsWith('regex') ? 'regexp' : undefined);
    if (baku) map[i] = BAKU_LEGEND.tokenTypes.indexOf(baku);
  });
  return map;
}

/**
 * Re-encodes server tokens (relative encoding, 5 integers per token) with Baku's legend:
 * mapped types, `deprecated` symbols struck through, the `declaration` and `readonly`
 * modifiers kept (for the types that show them), unknown types dropped (the positions of the
 * next tokens are recomputed).
 */
export function mapTokens(data: ArrayLike<number>, legend: ServerLegend): Uint32Array {
  const types = legendMap(legend);
  const bit = (name: string) => {
    const index = legend.tokenModifiers.indexOf(name);
    return index < 0 ? 0 : 1 << index;
  };
  const deprecatedBit = bit('deprecated');
  const declarationBit = bit('declaration');
  const readonlyBit = bit('readonly');
  const deprecated = BAKU_LEGEND.tokenTypes.indexOf('deprecated');
  const declared = new Set(DECLARED.map((t) => BAKU_LEGEND.tokenTypes.indexOf(t)));
  const readonlyTypes = new Set(READONLY.map((t) => BAKU_LEGEND.tokenTypes.indexOf(t)));
  const out = new Uint32Array(data.length);
  let length = 0;
  let line = 0;
  let start = 0;
  let lastLine = 0;
  let lastStart = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    line += data[i];
    start = data[i] ? data[i + 1] : start + data[i + 1];
    let type = types[data[i + 3]] ?? -1;
    const modifiers = data[i + 4];
    if (modifiers & deprecatedBit) type = deprecated;
    if (type < 0) continue;
    let baku = 0;
    if (modifiers & declarationBit && declared.has(type)) baku |= 1;
    if (modifiers & readonlyBit && readonlyTypes.has(type)) baku |= 2;
    out[length] = line - lastLine;
    out[length + 1] = line === lastLine ? start - lastStart : start;
    out[length + 2] = data[i + 2];
    out[length + 3] = type;
    out[length + 4] = baku;
    length += 5;
    lastLine = line;
    lastStart = start;
  }
  return out.slice(0, length);
}

/** LSP `SemanticTokensEdit`. */
export interface TokensEdit {
  start: number;
  deleteCount: number;
  data?: number[];
}

/** Applies the edits of a `semanticTokens/full/delta` answer to the previous data. */
export function applyTokenEdits(previous: ArrayLike<number>, edits: TokensEdit[]): number[] {
  const data = Array.from(previous);
  // From the end: the offsets of the edits refer to the previous data.
  for (const edit of [...edits].sort((a, b) => b.start - a.start))
    data.splice(edit.start, edit.deleteCount, ...(edit.data ?? []));
  return data;
}

// TextMate scopes → Baku token types → theme colours (`--syn-*`, styles/themes.css). Pure
// module, tested. The tokens provider (textmate.ts) gives Monaco one token type per token; the
// Monaco theme (theme.ts) gives each type the colour of its CSS variable, so a palette change
// only rebuilds the theme, never re-tokenises.

/**
 * Scope prefix → token type, most specific prefixes first in meaning (the longest prefix of
 * a scope wins). Inner scopes are tried before outer ones.
 */
const SCOPE_TOKENS: Record<string, string> = {
  comment: 'comment',
  'punctuation.definition.comment': 'comment',
  string: 'string',
  'punctuation.definition.string': 'string',
  'string.regexp': 'regexp',
  'constant.character.escape': 'escape',
  'constant.other.placeholder': 'escape',
  'constant.numeric': 'number',
  'keyword.other.unit': 'number',
  'constant.other.color': 'number',
  'constant.language': 'keyword',
  constant: 'constant',
  'variable.other.constant': 'constant',
  'variable.other.enummember': 'constant',
  'entity.name.variable.enum-member': 'constant',
  keyword: 'keyword',
  'keyword.control': 'control',
  'keyword.operator': 'operator',
  'keyword.operator.new': 'keyword',
  'keyword.operator.expression': 'keyword',
  'keyword.operator.logical.python': 'keyword',
  'keyword.type': 'keyword',
  storage: 'keyword',
  'storage.type': 'keyword',
  'storage.modifier': 'keyword',
  'variable.language': 'keyword',
  'meta.preprocessor': 'keyword',
  'punctuation.section.embedded': 'keyword',
  'entity.name.type': 'type',
  'entity.name.class': 'type',
  'entity.other.inherited-class': 'type',
  'support.class': 'type',
  'support.type': 'type',
  'entity.name.type.interface': 'interface',
  'entity.name.type.struct': 'struct',
  'entity.name.type.enum': 'enum',
  'entity.name.type.namespace': 'namespace',
  'entity.name.namespace': 'namespace',
  'entity.name.type.module': 'namespace',
  'entity.name.function': 'function',
  'support.function': 'function',
  'meta.function-call.generic': 'function',
  'entity.name.function.member': 'method',
  'entity.name.tag': 'tag',
  'entity.other.attribute-name': 'attribute',
  'entity.other.attribute-name.class.css': 'type',
  'entity.other.attribute-name.id.css': 'constant',
  variable: 'variable',
  'entity.name.variable': 'variable',
  'variable.parameter': 'parameter',
  'entity.name.variable.parameter': 'parameter',
  'variable.other.property': 'property',
  'variable.other.object.property': 'property',
  'support.variable.property': 'property',
  'entity.name.variable.property': 'property',
  'entity.name.variable.field': 'property',
  'meta.object-literal.key': 'property',
  'support.type.property-name': 'key',
  'entity.name.tag.yaml': 'key',
  'entity.name.section': 'heading',
  'markup.heading': 'heading',
  'markup.bold': 'bold',
  'markup.italic': 'italic',
  'markup.strikethrough': 'deprecated',
  'markup.inline.raw': 'string',
  'markup.fenced_code': 'string',
  'markup.quote': 'comment',
  'markup.list': 'keyword',
  'markup.underline.link': 'path',
  'string.other.link': 'path',
  'markup.inserted': 'string',
  'markup.deleted': 'tag',
  'invalid.deprecated': 'deprecated',
  invalid: 'invalid',
  punctuation: 'punctuation',
  'punctuation.definition.tag': 'punctuation',
  'meta.brace': 'punctuation',
};

/** Token type of one scope: its longest known prefix (`keyword.control.cs` → `control`). */
function tokenOfScope(scope: string): string | undefined {
  let prefix = scope;
  for (;;) {
    const token = SCOPE_TOKENS[prefix];
    if (token) return token;
    const dot = prefix.lastIndexOf('.');
    if (dot < 0) return undefined;
    prefix = prefix.slice(0, dot);
  }
}

const cache = new Map<string, string>();

/**
 * Token type of a TextMate token (its scopes, outer → inner): the innermost scope that has a
 * known prefix; '' for plain text. Cached: a file has only a few hundred distinct stacks.
 */
export function tokenOfScopes(scopes: readonly string[]): string {
  const key = scopes.join(' ');
  let token = cache.get(key);
  if (token === undefined) {
    token = '';
    for (let i = scopes.length - 1; i >= 0; i--) {
      const found = tokenOfScope(scopes[i]);
      if (found) {
        token = found;
        break;
      }
    }
    if (cache.size > 20_000) cache.clear();
    cache.set(key, token);
  }
  return token;
}

/** Colour of each token type: the `--syn-*` variable, and a font style. */
export const TOKEN_STYLES: Record<string, { color: string; fontStyle?: string }> = {
  comment: { color: 'comment', fontStyle: 'italic' },
  string: { color: 'string' },
  regexp: { color: 'regexp' },
  escape: { color: 'escape' },
  number: { color: 'number' },
  constant: { color: 'constant' },
  keyword: { color: 'keyword' },
  control: { color: 'control' },
  operator: { color: 'operator' },
  type: { color: 'type' },
  interface: { color: 'interface' },
  struct: { color: 'struct' },
  enum: { color: 'enum' },
  namespace: { color: 'namespace' },
  function: { color: 'function' },
  method: { color: 'method' },
  tag: { color: 'tag' },
  attribute: { color: 'attribute' },
  variable: { color: 'variable' },
  parameter: { color: 'parameter' },
  property: { color: 'property' },
  key: { color: 'key' },
  heading: { color: 'keyword', fontStyle: 'bold' },
  bold: { color: 'variable', fontStyle: 'bold' },
  italic: { color: 'variable', fontStyle: 'italic' },
  path: { color: 'path', fontStyle: 'underline' },
  deprecated: { color: 'deprecated', fontStyle: 'strikethrough' },
  invalid: { color: 'regexp', fontStyle: 'underline' },
  punctuation: { color: 'punctuation' },
};

/**
 * Token types by index, as the TextMate worker sends them (issue #41): `0` is plain text, then
 * the types of `TOKEN_STYLES`. The editor turns each index into Monaco's metadata of the theme.
 */
export const TOKEN_TYPES: readonly string[] = ['', ...Object.keys(TOKEN_STYLES)];

const TYPE_INDEX = new Map(TOKEN_TYPES.map((type, i) => [type, i]));

/** Index in `TOKEN_TYPES` of a token type (`0`, plain text, for an unknown one). */
export const typeIndex = (type: string) => TYPE_INDEX.get(type) ?? 0;

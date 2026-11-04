// Comments, brackets and auto-closing pairs of each language family (languages.ts), for
// Monaco's comment toggling, bracket matching and auto-closing, and the indentation rules of the
// brace and markup families (re-indent, issue #63; patterns of VS Code's language
// configurations, MIT). Baku's own, small and shared by families, instead of Monaco's
// per-language Monarch definitions.
import type { languages } from 'monaco-editor/editor/editor.api.js';
import type { LanguageFamily } from './languages';

const BRACKETS: languages.CharacterPair[] = [
  ['{', '}'],
  ['[', ']'],
  ['(', ')'],
];

const pairs = (...chars: string[]): languages.IAutoClosingPairConditional[] => [
  { open: '{', close: '}' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  ...chars.map((c) => ({ open: c, close: c, notIn: ['string', 'comment'] })),
];

const markup: languages.LanguageConfiguration = {
  comments: { blockComment: ['<!--', '-->'] },
  // An opened element that is not void nor closed on its line; a closing tag or `}` outdents.
  indentationRules: {
    increaseIndentPattern:
      /<(?!\?|(?:area|base|br|col|frame|hr|html|img|input|keygen|link|menuitem|meta|param|source|track|wbr)\b|[^>]*\/>)([-_.A-Za-z0-9]+)(?=\s|>)\b[^>]*>(?!.*<\/\1>)|<!--(?!.*-->)|\{[^}"']*$/i,
    decreaseIndentPattern: /^\s*(<\/(?!html)[-_.A-Za-z0-9]+\b[^>]*>|-->|\})/i,
  },
  brackets: [['<!--', '-->'], ['<', '>'], ...BRACKETS],
  autoClosingPairs: [...pairs('"', "'"), { open: '<!--', close: '-->', notIn: ['comment'] }],
  surroundingPairs: [
    { open: '"', close: '"' },
    { open: "'", close: "'" },
    { open: '<', close: '>' },
  ],
};

export const LANGUAGE_CONFIGS: Record<LanguageFamily, languages.LanguageConfiguration> = {
  c: {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: BRACKETS,
    // A bracket left open at the end of a line indents the next ones; a closing one outdents.
    indentationRules: {
      increaseIndentPattern: /^.*(\{[^}]*|\([^)]*|\[[^\]]*)$/,
      decreaseIndentPattern: /^\s*[}\])].*$/,
    },
    autoClosingPairs: [...pairs('"', "'", '`'), { open: '/**', close: ' */', notIn: ['string'] }],
    surroundingPairs: pairs('"', "'", '`'),
    folding: {
      markers: {
        start: /^\s*(#region\b|\/\/\s*#?region\b)/,
        end: /^\s*(#endregion\b|\/\/\s*#?endregion\b)/,
      },
    },
  },
  markup,
  hash: {
    comments: { lineComment: '#' },
    brackets: BRACKETS,
    autoClosingPairs: pairs('"', "'"),
    surroundingPairs: pairs('"', "'"),
  },
  ini: {
    comments: { lineComment: ';' },
    brackets: BRACKETS,
    autoClosingPairs: pairs('"'),
  },
  sql: {
    comments: { lineComment: '--', blockComment: ['/*', '*/'] },
    brackets: BRACKETS,
    autoClosingPairs: pairs("'", '"'),
  },
  json: {
    brackets: [
      ['{', '}'],
      ['[', ']'],
    ],
    indentationRules: {
      increaseIndentPattern: /^.*[{[][^}\]]*$/,
      decreaseIndentPattern: /^\s*[}\]],?\s*$/,
    },
    autoClosingPairs: pairs('"'),
  },
  text: {
    brackets: BRACKETS,
    autoClosingPairs: pairs('`'),
    surroundingPairs: pairs('"', "'", '`', '*', '_'),
  },
};

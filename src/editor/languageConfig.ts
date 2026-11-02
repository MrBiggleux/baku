// Comments, brackets and auto-closing pairs of each language family (languages.ts), for
// Monaco's comment toggling, bracket matching and auto-closing. Baku's own, small and
// shared by families, instead of Monaco's per-language Monarch definitions.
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
    autoClosingPairs: pairs('"'),
  },
  text: {
    brackets: BRACKETS,
    autoClosingPairs: pairs('`'),
    surroundingPairs: pairs('"', "'", '`', '*', '_'),
  },
};

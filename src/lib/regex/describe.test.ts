import { describe, expect, it } from 'vitest';
import { LANGUAGES, translate, type Translate } from '../../i18n';
import { regexCompletions, replacementCompletions } from './complete';
import { describeError, describeLine } from './describe';
import { explainRegex } from './explain';
import { REGEX_LIBRARY } from './library';
import { parseRegex, type RegexErrorCode } from './parse';

const PATTERNS: [string, 'dotnet' | 'js'][] = [
  ['^(?<year>\\d{4})-(\\d{2})$', 'dotnet'],
  ['(?i)a(?#c)b(?>c)(?<o>\\()(?<c-o>\\))[a-z-[aeiou]]\\A\\Z\\z\\G\\p{Lu}\\P{N}\\e\\a', 'dotnet'],
  ['(?=x)(?!y)(?<=z)(?<!w)(?:a|b|)c*?d+e?f{2}g{2,}h{2,3}\\k<n>\\1', 'js'],
  ['[^\\d\\D\\w\\W\\s\\S.\\b]\\x41\\u00e9\\cM\\0\\n\\t\\r\\f\\v.\\.', 'js'],
  ['(?s:.)(?m)^$', 'dotnet'],
  ['', 'dotnet'],
];

const ERROR_CODES: RegexErrorCode[] = [
  'unclosed-group',
  'unmatched-paren',
  'nothing-to-repeat',
  'nested-quantifier',
  'reversed-quantifier',
  'unclosed-class',
  'reversed-range',
  'class-in-range',
  'trailing-backslash',
  'unknown-escape',
  'unclosed-brace',
  'invalid-group',
  'invalid-group-name',
  'duplicate-group-name',
  'unknown-group',
  'unknown-option',
  'dotnet-only',
  'needs-unicode-flag',
  'possessive',
];

describe('regex texts', () => {
  for (const { code: language } of LANGUAGES)
    it(`has every phrase, fault and suggestion in ${language}`, () => {
      const t = ((key: string, params?: Record<string, string | number>) =>
        translate(language, key as never, params)) as unknown as Translate;
      const missing = (text: string) => /regex\.|\{\w+\}/.test(text);
      for (const [pattern, flavour] of PATTERNS) {
        const parsed = parseRegex(pattern, flavour, {});
        for (const line of explainRegex(parsed, { multiline: true, singleline: true }))
          expect(missing(describeLine(line, t)), `${pattern}: ${describeLine(line, t)}`).toBe(
            false,
          );
        for (const line of explainRegex(parsed, {}))
          expect(missing(describeLine(line, t)), describeLine(line, t)).toBe(false);
      }
      for (const code of ERROR_CODES) {
        const text = describeError({ code, start: 0, end: 1, severity: 'error', detail: 'x' }, t);
        expect(missing(text), code).toBe(false);
      }
      const loose = t as unknown as (key: string) => string;
      const groups = parseRegex('(?<a>x)(y)', 'dotnet').groups;
      const items = [
        ...regexCompletions('\\', 1, 'dotnet', {}, groups),
        ...regexCompletions('(?', 2, 'dotnet', {}, groups),
      ];
      for (const item of items)
        expect(missing(loose(`regex.complete.${item.key}`)), item.key).toBe(false);
      for (const item of replacementCompletions('$', 1, 'dotnet', groups))
        expect(missing(loose(`regex.complete.replacement.${item.key}`)), item.key).toBe(false);
      for (const p of REGEX_LIBRARY)
        expect(missing(loose(`regex.library.${p.id}`)), p.id).toBe(false);
    });
});

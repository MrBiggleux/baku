import { describe, expect, it } from 'vitest';
import {
  convertIndentation,
  DEFAULT_INDENT,
  DEFAULT_OVERRIDES,
  indentationEdits,
  indentLanguageOf,
  needsFinalNewline,
  parseRulers,
  resolveRules,
  trailingWhitespaceEdits,
  validIndent,
  validIndentOverrides,
  validRulers,
} from './textRules';

describe('text rules', () => {
  it('take .editorconfig first, then the language, then the global settings', () => {
    const global = { ...DEFAULT_INDENT, trimTrailingWhitespace: true };
    // Nothing configured: the global settings, indentation detected.
    expect(resolveRules(global, undefined, {})).toEqual({
      insertSpaces: true,
      tabSize: 4,
      indentSize: 4,
      detect: true,
      source: 'settings',
      trimTrailingWhitespace: true,
      insertFinalNewline: false,
      eol: undefined,
      encoding: undefined,
    });
    // A language override: no detection.
    const yaml = resolveRules(global, DEFAULT_OVERRIDES.yaml, {});
    expect(yaml).toMatchObject({ tabSize: 2, indentSize: 2, detect: false, source: 'language' });
    // An override of the save rules only keeps the detection.
    expect(resolveRules(global, { insertFinalNewline: true }, {})).toMatchObject({
      detect: true,
      source: 'settings',
      insertFinalNewline: true,
    });
    // .editorconfig wins over both.
    const config = resolveRules(global, DEFAULT_OVERRIDES.yaml, {
      indentStyle: 'tab',
      tabWidth: 8,
      endOfLine: 'crlf',
      trimTrailingWhitespace: false,
      charset: 'utf8-bom',
    });
    expect(config).toMatchObject({
      insertSpaces: false,
      tabSize: 8,
      indentSize: 8,
      detect: false,
      source: 'editorconfig',
      trimTrailingWhitespace: false,
      eol: 'crlf',
      encoding: 'utf8-bom',
    });
    // Only the line ends in .editorconfig: the indentation is still detected.
    expect(resolveRules(global, undefined, { endOfLine: 'lf' }).detect).toBe(true);
    expect(resolveRules({ ...global, detect: false }, undefined, {}).detect).toBe(false);
  });

  it('group the editor languages', () => {
    expect(indentLanguageOf('angular-ts')).toBe('typescript');
    expect(indentLanguageOf('jsonc')).toBe('json');
    expect(indentLanguageOf('scss')).toBe('css');
    expect(indentLanguageOf('angular-html')).toBe('html');
    expect(indentLanguageOf('sql')).toBeUndefined();
  });

  it('find the trailing whitespace and the missing final newline', () => {
    expect(trailingWhitespaceEdits(['a  ', 'b', '\t\t', 'c '])).toEqual([
      { line: 1, startColumn: 2, endColumn: 4, text: '' },
      { line: 3, startColumn: 1, endColumn: 3, text: '' },
    ]);
    expect(needsFinalNewline(['a', ''])).toBe(false);
    expect(needsFinalNewline(['a'])).toBe(true);
    expect(needsFinalNewline([''])).toBe(false);
  });

  it('convert the indentation', () => {
    expect(convertIndentation('\t\tx', true, 4)).toBe('        x');
    expect(convertIndentation('  \tx', true, 4)).toBe('    x');
    expect(convertIndentation('      x', false, 4)).toBe('\t  x');
    expect(convertIndentation('\tx', false, 4)).toBeNull();
    expect(convertIndentation('x', true, 4)).toBeNull();
    expect(indentationEdits(['\tif (a)', '\t\tb();', 'c'], true, 2)).toEqual([
      { line: 1, startColumn: 1, endColumn: 2, text: '  ' },
      { line: 2, startColumn: 1, endColumn: 3, text: '    ' },
    ]);
  });

  it('read the rulers and repair the saved settings', () => {
    expect(parseRulers('120, 80 80')).toEqual([80, 120]);
    expect(parseRulers('')).toEqual([]);
    expect(parseRulers('80, abc')).toBeNull();
    expect(parseRulers('0')).toBeNull();
    expect(validRulers([100, 'x', 80])).toEqual([80, 100]);
    expect(validRulers('80')).toEqual([]);
    expect(validIndent({ tabSize: 12, insertSpaces: false })).toEqual({
      ...DEFAULT_INDENT,
      insertSpaces: false,
    });
    expect(validIndentOverrides({ yaml: { tabSize: 2, insertSpaces: 'yes' }, cobol: {} })).toEqual({
      yaml: { tabSize: 2 },
    });
    expect(validIndentOverrides(undefined)).toBe(DEFAULT_OVERRIDES);
  });
});

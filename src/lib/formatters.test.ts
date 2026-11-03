import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMATTERS,
  formatterGroup,
  minimalEdit,
  needsDetection,
  resolveFormatter,
  validFormatters,
} from './formatters';

const none = { prettier: false, prettierConfig: false };
const installed = { prettier: true, prettierConfig: false };
const configured = { prettier: true, prettierConfig: true };

describe('formatters', () => {
  it('groups the editor languages', () => {
    expect(formatterGroup('scss')).toBe('css');
    expect(formatterGroup('angular-ts')).toBe('typescript');
    expect(formatterGroup('jsonc')).toBe('json');
    expect(formatterGroup('csharp')).toBe('csharp');
    expect(formatterGroup('xml')).toBeNull();
  });

  it('takes Prettier automatically only for a project set up for it', () => {
    expect(resolveFormatter('auto', 'typescript', configured)).toBe('prettier');
    expect(resolveFormatter('auto', 'typescript', installed)).toBe('lsp');
    expect(resolveFormatter('auto', 'json', none)).toBe('lsp');
    expect(resolveFormatter('auto', 'csharp', configured)).toBe('lsp');
  });

  it('falls back to the language server when the chosen tool is missing', () => {
    expect(resolveFormatter('prettier', 'css', installed)).toBe('prettier');
    expect(resolveFormatter('prettier', 'css', none)).toBe('lsp');
    expect(resolveFormatter('prettier', 'css', null)).toBe('lsp');
    expect(resolveFormatter('dotnet-format', 'csharp', null)).toBe('dotnet-format');
    expect(resolveFormatter('dotnet-format', 'typescript', null)).toBe('lsp');
    expect(resolveFormatter('lsp', 'html', configured)).toBe('lsp');
    expect(needsDetection('auto', 'csharp')).toBe(false);
    expect(needsDetection('prettier', 'json')).toBe(true);
    expect(needsDetection('lsp', 'json')).toBe(false);
  });

  it('repairs saved choices', () => {
    expect(validFormatters(null)).toEqual(DEFAULT_FORMATTERS);
    expect(
      validFormatters({ csharp: 'dotnet-format', json: 'dotnet-format', css: 'prettier', x: 1 }),
    ).toEqual({ ...DEFAULT_FORMATTERS, csharp: 'dotnet-format', css: 'prettier' });
  });

  it('turns a formatted text into one minimal edit', () => {
    expect(minimalEdit('same', 'same')).toBeNull();
    expect(minimalEdit('const a = "x"\n', "const a = 'x';\n")).toEqual({
      start: 10,
      end: 13,
      text: "'x';",
    });
    expect(minimalEdit('ab', 'abc')).toEqual({ start: 2, end: 2, text: 'c' });
    expect(minimalEdit('abc', 'ac')).toEqual({ start: 1, end: 2, text: '' });
  });
});

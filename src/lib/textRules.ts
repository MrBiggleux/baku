// Rules of the text of a document (issue #63): indentation (settings, per-language overrides,
// `.editorconfig`), line ends, encoding, what a save fixes (trailing whitespace, final newline),
// and the display of the hidden symbols. Pure and tested (textRules.test.ts); the editor facade
// (src/editor/textRules.ts) applies them to the Monaco models, the settings store keeps them.
import type { EditorConfigProps } from './editorconfig';
import type { TextEncoding } from './types';

/** Whitespace drawn by the editor (Monaco's `renderWhitespace`). */
export const WHITESPACE_MODES = ['none', 'boundary', 'selection', 'trailing', 'all'] as const;
export type WhitespaceMode = (typeof WHITESPACE_MODES)[number];

/** Indentation guides: none, plain, or coloured by bracket pair. */
export const INDENT_GUIDES = ['off', 'plain', 'brackets'] as const;
export type IndentGuides = (typeof INDENT_GUIDES)[number];

/** Tab and indentation sizes offered. */
export const INDENT_SIZES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** Languages with their own indentation settings (each a group of editor languages). */
export const INDENT_LANGUAGES = [
  'csharp',
  'typescript',
  'json',
  'xml',
  'razor',
  'markdown',
  'yaml',
  'css',
  'html',
] as const;
export type IndentLanguage = (typeof INDENT_LANGUAGES)[number];

/** Names of the groups (proper names, the same in every language). */
export const INDENT_LANGUAGE_NAMES: Record<IndentLanguage, string> = {
  csharp: 'C#',
  typescript: 'TypeScript / JavaScript',
  json: 'JSON',
  xml: 'XML (csproj, props, config)',
  razor: 'Razor',
  markdown: 'Markdown',
  yaml: 'YAML',
  css: 'CSS / SCSS / Less',
  html: 'HTML',
};

/** Group of each editor language (src/editor/languages.ts ids). */
const GROUP_OF: Record<string, IndentLanguage> = {
  csharp: 'csharp',
  typescript: 'typescript',
  'angular-ts': 'typescript',
  typescriptreact: 'typescript',
  javascript: 'typescript',
  javascriptreact: 'typescript',
  json: 'json',
  jsonc: 'json',
  xml: 'xml',
  razor: 'razor',
  markdown: 'markdown',
  yaml: 'yaml',
  css: 'css',
  scss: 'css',
  less: 'css',
  sass: 'css',
  html: 'html',
  'angular-html': 'html',
};

/** Group of an editor language; `undefined`: only the global settings apply. */
export const indentLanguageOf = (languageId: string): IndentLanguage | undefined =>
  GROUP_OF[languageId];

/** Global indentation settings (Settings › Editor). */
export interface IndentSettings {
  insertSpaces: boolean;
  /** Width of a tab character, in columns. */
  tabSize: number;
  /** Columns of an indentation level. */
  indentSize: number;
  /** Guess the indentation from the content when nothing configures it. */
  detect: boolean;
  /** On save: trailing spaces and tabs removed. */
  trimTrailingWhitespace: boolean;
  /** On save: a line end added after the last line. */
  insertFinalNewline: boolean;
}

/** What a language changes in the global settings (absent: the global value). */
export type IndentOverride = Partial<Omit<IndentSettings, 'detect'>>;
export type IndentOverrides = Partial<Record<IndentLanguage, IndentOverride>>;

export const DEFAULT_INDENT: IndentSettings = {
  insertSpaces: true,
  tabSize: 4,
  indentSize: 4,
  detect: true,
  trimTrailingWhitespace: false,
  insertFinalNewline: false,
};

/** Overrides until the user changes them. */
export const DEFAULT_OVERRIDES: IndentOverrides = {
  // Two spaces at the end of a Markdown line break it: kept, as VS Code does.
  markdown: { trimTrailingWhitespace: false },
  // YAML forbids tabs, and its files are usually indented by two spaces.
  yaml: { insertSpaces: true, tabSize: 2, indentSize: 2 },
};

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8;

/** Saved global settings repaired field by field (hand-edited, older version). */
export function validIndent(value: unknown): IndentSettings {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<IndentSettings>;
  const flag = (key: keyof IndentSettings) =>
    typeof v[key] === 'boolean' ? (v[key] as boolean) : (DEFAULT_INDENT[key] as boolean);
  return {
    insertSpaces: flag('insertSpaces'),
    tabSize: isSize(v.tabSize) ? v.tabSize : DEFAULT_INDENT.tabSize,
    indentSize: isSize(v.indentSize) ? v.indentSize : DEFAULT_INDENT.indentSize,
    detect: flag('detect'),
    trimTrailingWhitespace: flag('trimTrailingWhitespace'),
    insertFinalNewline: flag('insertFinalNewline'),
  };
}

/** Saved overrides repaired: known languages, valid values only. */
export function validIndentOverrides(value: unknown): IndentOverrides {
  if (!value || typeof value !== 'object') return DEFAULT_OVERRIDES;
  const out: IndentOverrides = {};
  for (const language of INDENT_LANGUAGES) {
    const o = (value as Record<string, unknown>)[language];
    if (!o || typeof o !== 'object') continue;
    const v = o as Record<string, unknown>;
    const clean: IndentOverride = {};
    for (const key of ['insertSpaces', 'trimTrailingWhitespace', 'insertFinalNewline'] as const)
      if (typeof v[key] === 'boolean') clean[key] = v[key] as boolean;
    for (const key of ['tabSize', 'indentSize'] as const) if (isSize(v[key])) clean[key] = v[key];
    if (Object.keys(clean).length) out[language] = clean;
  }
  return out;
}

/** Where the indentation of a document comes from (status bar tooltip). */
export type IndentSource = 'editorconfig' | 'language' | 'settings';

/** Rules of a document, from the settings, its language and `.editorconfig`. */
export interface TextRules {
  insertSpaces: boolean;
  tabSize: number;
  indentSize: number;
  /** Nothing configures the indentation: guess it from the content (Monaco). */
  detect: boolean;
  source: IndentSource;
  trimTrailingWhitespace: boolean;
  insertFinalNewline: boolean;
  /** Line ends written on save (`.editorconfig`); absent: those of the file. */
  eol?: 'lf' | 'crlf';
  /** Encoding written on save (`.editorconfig`); absent: the file's own. */
  encoding?: TextEncoding;
}

const INDENT_KEYS = ['insertSpaces', 'tabSize', 'indentSize'] as const;

/**
 * Rules of a document: `.editorconfig` wins, then the language override, then the global
 * settings; the indentation is detected only when neither `.editorconfig` nor the language sets
 * it (and the global setting asks for it).
 */
export function resolveRules(
  global: IndentSettings,
  override: IndentOverride | undefined,
  config: EditorConfigProps,
): TextRules {
  const configIndent =
    config.indentStyle !== undefined ||
    config.indentSize !== undefined ||
    config.tabWidth !== undefined;
  const languageIndent = !!override && INDENT_KEYS.some((key) => override[key] !== undefined);
  const insertSpaces =
    config.indentStyle !== undefined
      ? config.indentStyle === 'space'
      : (override?.insertSpaces ?? global.insertSpaces);
  const tabSize = config.tabWidth ?? override?.tabSize ?? global.tabSize;
  const indentSize =
    config.indentSize ?? config.tabWidth ?? override?.indentSize ?? global.indentSize;
  return {
    insertSpaces,
    tabSize,
    indentSize,
    detect: global.detect && !configIndent && !languageIndent,
    source: configIndent ? 'editorconfig' : languageIndent ? 'language' : 'settings',
    trimTrailingWhitespace:
      config.trimTrailingWhitespace ??
      override?.trimTrailingWhitespace ??
      global.trimTrailingWhitespace,
    insertFinalNewline:
      config.insertFinalNewline ?? override?.insertFinalNewline ?? global.insertFinalNewline,
    eol: config.endOfLine,
    encoding: config.charset,
  };
}

/** A range of a line (1-based line and columns, end excluded) and its replacement. */
export interface LineEdit {
  line: number;
  startColumn: number;
  endColumn: number;
  text: string;
}

/** Edits removing the spaces and tabs at the end of the lines (`lines[0]` is line 1). */
export function trailingWhitespaceEdits(lines: readonly string[]): LineEdit[] {
  const edits: LineEdit[] = [];
  lines.forEach((line, i) => {
    const match = /[ \t]+$/.exec(line);
    if (match)
      edits.push({
        line: i + 1,
        startColumn: match.index + 1,
        endColumn: line.length + 1,
        text: '',
      });
  });
  return edits;
}

/** The text lacks a line end after its last line (an empty document needs none). */
export const needsFinalNewline = (lines: readonly string[]) =>
  lines.length > 0 && lines[lines.length - 1] !== '';

/** Columns taken by leading whitespace (a tab goes to the next multiple of `tabSize`). */
function leadingColumns(whitespace: string, tabSize: number): number {
  let columns = 0;
  for (const c of whitespace)
    columns = c === '\t' ? columns + tabSize - (columns % tabSize) : columns + 1;
  return columns;
}

/**
 * The line with its indentation converted to spaces or to tabs (a tab is `tabSize` columns;
 * the columns left over stay spaces); `null` when it does not change.
 */
export function convertIndentation(
  line: string,
  toSpaces: boolean,
  tabSize: number,
): string | null {
  const leading = /^[ \t]*/.exec(line)![0];
  if (!leading) return null;
  const columns = leadingColumns(leading, tabSize);
  const indent = toSpaces
    ? ' '.repeat(columns)
    : '\t'.repeat(Math.floor(columns / tabSize)) + ' '.repeat(columns % tabSize);
  return indent === leading ? null : indent + line.slice(leading.length);
}

/** Edits converting the indentation of the lines (see `convertIndentation`). */
export function indentationEdits(
  lines: readonly string[],
  toSpaces: boolean,
  tabSize: number,
): LineEdit[] {
  const edits: LineEdit[] = [];
  lines.forEach((line, i) => {
    const converted = convertIndentation(line, toSpaces, tabSize);
    if (converted === null) return;
    const leading = /^[ \t]*/.exec(line)![0].length;
    edits.push({
      line: i + 1,
      startColumn: 1,
      endColumn: leading + 1,
      text: converted.slice(0, converted.length - (line.length - leading)),
    });
  });
  return edits;
}

/** Rulers typed in the settings (`80, 120`): columns from 1 to 500, sorted, without repeats. */
export function parseRulers(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const columns: number[] = [];
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n > 500) return null;
    columns.push(n);
  }
  return [...new Set(columns)].sort((a, b) => a - b);
}

/** Saved rulers repaired. */
export const validRulers = (value: unknown): number[] =>
  Array.isArray(value)
    ? (parseRulers(value.filter((n) => typeof n === 'number').join(' ')) ?? [])
    : [];

/** Display name of an encoding (status bar, menus): technical names, not translated. */
export const ENCODING_NAMES: Record<TextEncoding, string> = {
  utf8: 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
};

export const ENCODINGS = Object.keys(ENCODING_NAMES) as TextEncoding[];

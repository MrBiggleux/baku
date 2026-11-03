// Formatter of each language (issue #72): the language server's formatting (LSP), the
// workspace's own Prettier, or the SDK's `dotnet format`; "Automatic" takes Prettier when the
// project is set up for it (installed and configured) and the language server otherwise. Any
// choice falls back to the language server when its tool is missing. Pure, tested.
import type { FormatterInfo } from './languages/backend';

export type FormatterChoice = 'auto' | 'lsp' | 'prettier' | 'dotnet-format';
export type Formatter = 'lsp' | 'prettier' | 'dotnet-format';

/** Groups of editor languages that share a formatter setting, with the choices they offer. */
export const FORMATTER_GROUPS = {
  csharp: { languages: ['csharp'], choices: ['auto', 'lsp', 'dotnet-format'] },
  typescript: {
    languages: ['typescript', 'angular-ts', 'typescriptreact', 'javascript', 'javascriptreact'],
    choices: ['auto', 'lsp', 'prettier'],
  },
  html: { languages: ['html', 'angular-html'], choices: ['auto', 'lsp', 'prettier'] },
  css: { languages: ['css', 'scss', 'less'], choices: ['auto', 'lsp', 'prettier'] },
  json: { languages: ['json', 'jsonc'], choices: ['auto', 'lsp', 'prettier'] },
  markdown: { languages: ['markdown'], choices: ['auto', 'prettier'] },
  yaml: { languages: ['yaml'], choices: ['auto', 'prettier'] },
} as const satisfies Record<string, { languages: string[]; choices: FormatterChoice[] }>;

export type FormatterGroup = keyof typeof FORMATTER_GROUPS;
export const FORMATTER_GROUP_IDS = Object.keys(FORMATTER_GROUPS) as FormatterGroup[];

export const DEFAULT_FORMATTERS: Record<FormatterGroup, FormatterChoice> = {
  csharp: 'auto',
  typescript: 'auto',
  html: 'auto',
  css: 'auto',
  json: 'auto',
  markdown: 'auto',
  yaml: 'auto',
};

/** Group of an editor language (`scss` → `css`); `null` for a language without one. */
export function formatterGroup(language: string): FormatterGroup | null {
  for (const id of FORMATTER_GROUP_IDS)
    if ((FORMATTER_GROUPS[id].languages as readonly string[]).includes(language)) return id;
  return null;
}

/** Saved choices repaired: unknown groups dropped, a choice a group does not offer → auto. */
export function validFormatters(value: unknown): Record<FormatterGroup, FormatterChoice> {
  const saved = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_FORMATTERS };
  for (const id of FORMATTER_GROUP_IDS) {
    const choice = saved[id];
    if ((FORMATTER_GROUPS[id].choices as readonly unknown[]).includes(choice))
      out[id] = choice as FormatterChoice;
  }
  return out;
}

/**
 * The formatter that runs: the chosen one when its tool is there (`info`: what the file's
 * project has, asked only for Prettier), else the language server. "Automatic" is Prettier for
 * a project that installed and configured it, the language server otherwise (C# included:
 * Roslyn formats like `dotnet format whitespace`, without starting the SDK).
 */
export function resolveFormatter(
  choice: FormatterChoice,
  group: FormatterGroup,
  info: FormatterInfo | null,
): Formatter {
  switch (choice) {
    case 'lsp':
      return 'lsp';
    case 'dotnet-format':
      return group === 'csharp' ? 'dotnet-format' : 'lsp';
    case 'prettier':
      return group !== 'csharp' && info?.prettier ? 'prettier' : 'lsp';
    default:
      return group !== 'csharp' && info?.prettier && info.prettierConfig ? 'prettier' : 'lsp';
  }
}

/** The choice needs to know what the file's project has (Prettier installed, configured). */
export const needsDetection = (choice: FormatterChoice, group: FormatterGroup) =>
  group !== 'csharp' && (choice === 'auto' || choice === 'prettier');

/** One edit turning `before` into `after`: the differing middle (offsets in `before`). */
export function minimalEdit(
  before: string,
  after: string,
): { start: number; end: number; text: string } | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end])
    end++;
  return {
    start,
    end: before.length - end,
    text: after.slice(start, after.length - end),
  };
}

// Languages of the editor and their detection (ADR 0002: by file name, extension and shebang;
// modelines and content sniffing come later). Pure module, without Monaco: the shell (status
// bar, tab icons) may import it without loading the editor.

/** Comment and bracket conventions of a language (Monaco language configuration). */
export type LanguageFamily =
  | 'c' // C#, TypeScript, JavaScript, CSS…: // and /* */
  | 'markup' // HTML, XML, Razor: <!-- -->
  | 'hash' // YAML, shell, PowerShell, Dockerfile, TOML: #
  | 'ini' // INI, .editorconfig: ; and #
  | 'sql' // -- and /* */
  | 'json' // JSON: no comment
  | 'text'; // Markdown, plain text

export interface LanguageDef {
  /** Monaco language id. */
  id: string;
  /** Name shown in the status bar (a proper name, not translated); none for plain text. */
  name: string;
  /** Root scope of its TextMate grammar (src/editor/grammars.ts); none: plain text. */
  scope?: string;
  family: LanguageFamily;
  /** Lower-case extensions, without the dot; the longest one wins (`component.html`). */
  extensions?: string[];
  /** Exact lower-case file names (`dockerfile`, `tsconfig.json`). */
  filenames?: string[];
}

export const PLAIN_TEXT: LanguageDef = { id: 'plaintext', name: '', family: 'text' };

export const LANGUAGES: readonly LanguageDef[] = [
  { id: 'csharp', name: 'C#', scope: 'source.cs', family: 'c', extensions: ['cs'] },
  // C# scratches (`.csx`): C#'s grammar, served by the scratch host (editor/scratch.ts), not by
  // the language server (a script outside every project).
  {
    id: 'csharp-scratch',
    name: 'C# scratch',
    scope: 'source.cs',
    family: 'c',
    extensions: ['csx'],
  },
  {
    id: 'razor',
    name: 'Razor',
    scope: 'text.aspnetcorerazor',
    family: 'markup',
    extensions: ['cshtml', 'razor'],
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    scope: 'source.ts',
    family: 'c',
    extensions: ['ts', 'mts', 'cts'],
  },
  {
    // Angular components: TypeScript with inline templates and styles.
    id: 'angular-ts',
    name: 'Angular TypeScript',
    scope: 'source.ts.ng',
    family: 'c',
    extensions: ['component.ts'],
  },
  { id: 'typescriptreact', name: 'TSX', scope: 'source.tsx', family: 'c', extensions: ['tsx'] },
  {
    id: 'javascript',
    name: 'JavaScript',
    scope: 'source.js',
    family: 'c',
    extensions: ['js', 'mjs', 'cjs'],
  },
  { id: 'javascriptreact', name: 'JSX', scope: 'source.js.jsx', family: 'c', extensions: ['jsx'] },
  {
    id: 'html',
    name: 'HTML',
    scope: 'text.html.basic',
    family: 'markup',
    extensions: ['html', 'htm'],
  },
  {
    id: 'angular-html',
    name: 'Angular HTML',
    scope: 'text.html.derivative.ng',
    family: 'markup',
    extensions: ['component.html'],
  },
  { id: 'css', name: 'CSS', scope: 'source.css', family: 'c', extensions: ['css'] },
  { id: 'scss', name: 'SCSS', scope: 'source.css.scss', family: 'c', extensions: ['scss'] },
  { id: 'less', name: 'Less', scope: 'source.css.less', family: 'c', extensions: ['less'] },
  // Sass's indented syntax: highlighted, no language server (the CSS server reads SCSS and Less).
  { id: 'sass', name: 'Sass', scope: 'source.sass', family: 'c', extensions: ['sass'] },
  { id: 'json', name: 'JSON', scope: 'source.json', family: 'json', extensions: ['json'] },
  {
    // JSON with comments: what tsconfig, VS Code and .NET configuration files accept.
    id: 'jsonc',
    name: 'JSON with Comments',
    scope: 'source.json.comments',
    family: 'c',
    extensions: ['jsonc'],
    filenames: [
      'tsconfig.json',
      'jsconfig.json',
      'appsettings.json',
      'appsettings.development.json',
      'appsettings.production.json',
      'launchsettings.json',
      'devcontainer.json',
      'settings.json',
      'tasks.json',
      'launch.json',
    ],
  },
  {
    id: 'xml',
    name: 'XML',
    scope: 'text.xml',
    family: 'markup',
    extensions: [
      'xml',
      'csproj',
      'fsproj',
      'vbproj',
      'esproj',
      'sqlproj',
      'props',
      'targets',
      'resx',
      'config',
      'nuspec',
      'xaml',
      'axaml',
      'slnx',
      'runsettings',
      'xsd',
      'xsl',
      'xslt',
      'svg',
      'plist',
    ],
  },
  { id: 'yaml', name: 'YAML', scope: 'source.yaml', family: 'hash', extensions: ['yml', 'yaml'] },
  {
    id: 'markdown',
    name: 'Markdown',
    scope: 'text.html.markdown',
    family: 'text',
    extensions: ['md', 'markdown'],
  },
  { id: 'sql', name: 'SQL', scope: 'source.sql', family: 'sql', extensions: ['sql'] },
  {
    // Oracle PL/SQL packages, procedures and triggers (issue #71).
    id: 'plsql',
    name: 'PL/SQL',
    scope: 'source.plsql.oracle',
    family: 'sql',
    extensions: ['pls', 'plsql', 'pks', 'pkb', 'pck', 'pkg', 'prc', 'fnc', 'trg', 'tps', 'tpb'],
  },
  {
    id: 'powershell',
    name: 'PowerShell',
    scope: 'source.powershell',
    family: 'hash',
    extensions: ['ps1', 'psm1', 'psd1'],
  },
  {
    id: 'shellscript',
    name: 'Shell',
    scope: 'source.shell',
    family: 'hash',
    extensions: ['sh', 'bash', 'zsh'],
    filenames: ['.bashrc', '.zshrc', '.profile'],
  },
  {
    id: 'dockerfile',
    name: 'Dockerfile',
    scope: 'source.dockerfile',
    family: 'hash',
    extensions: ['dockerfile'],
    filenames: ['dockerfile', 'containerfile'],
  },
  {
    id: 'ini',
    name: 'INI',
    scope: 'source.ini',
    family: 'ini',
    extensions: ['ini', 'cfg', 'editorconfig', 'gitconfig', 'properties'],
    filenames: ['.editorconfig', '.gitconfig', '.npmrc'],
  },
  {
    // `.env`, `.env.local`, `.env.production`… (issue #71; `.env.*` in `detectLanguage`).
    id: 'dotenv',
    name: 'dotenv',
    scope: 'source.dotenv',
    family: 'hash',
    extensions: ['env'],
  },
  { id: 'toml', name: 'TOML', scope: 'source.toml', family: 'hash', extensions: ['toml'] },
  { id: 'http', name: 'HTTP', scope: 'source.http', family: 'hash', extensions: ['http', 'rest'] },
  // Boards of the Arduino ecosystem (ADR 0019): sketches are C++ with the Arduino preprocessing.
  {
    id: 'cpp',
    name: 'C++',
    scope: 'source.cpp',
    family: 'c',
    extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h', 'ipp', 'tpp'],
  },
  { id: 'c', name: 'C', scope: 'source.c', family: 'c', extensions: ['c'] },
  { id: 'arduino', name: 'Arduino', scope: 'source.cpp', family: 'c', extensions: ['ino', 'pde'] },
  // T4 text templates (editor/t4.ts): directives and C# blocks; generated by dotnet-t4.
  {
    id: 't4',
    name: 'T4',
    scope: 'source.t4',
    family: 'text',
    extensions: ['tt', 'ttinclude', 't4'],
  },
  // Rust and CMake (ADR 0020): rust-analyzer and clangd serve them (editor/lsp.ts).
  { id: 'rust', name: 'Rust', scope: 'source.rust', family: 'c', extensions: ['rs'] },
  {
    id: 'cmake',
    name: 'CMake',
    scope: 'source.cmake',
    family: 'hash',
    extensions: ['cmake'],
    filenames: ['cmakelists.txt'],
  },
];

const BY_NAME = new Map<string, LanguageDef>();
const BY_EXTENSION = new Map<string, LanguageDef>();
for (const language of LANGUAGES) {
  for (const name of language.filenames ?? []) BY_NAME.set(name, language);
  for (const extension of language.extensions ?? []) BY_EXTENSION.set(extension, language);
}

/** Interpreters of a shebang line (`#!/usr/bin/env node`). */
const SHEBANGS: Record<string, string> = {
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  dash: 'shellscript',
  node: 'javascript',
  deno: 'typescript',
  pwsh: 'powershell',
  powershell: 'powershell',
};

export const languageById = (id: string) => LANGUAGES.find((l) => l.id === id) ?? PLAIN_TEXT;

/**
 * Language of a file: exact file name, then the longest known extension (`component.html`
 * before `html`), then the shebang of its first line, else plain text.
 */
export function detectLanguage(path: string, firstLine = ''): LanguageDef {
  const name = (path.split('/').pop() ?? path).toLowerCase();
  const byName = BY_NAME.get(name);
  if (byName) return byName;
  const parts = name.split('.');
  for (let i = 1; i < parts.length; i++) {
    const byExtension = BY_EXTENSION.get(parts.slice(i).join('.'));
    if (byExtension) return byExtension;
  }
  // `Dockerfile.dev`, `api.Dockerfile`.
  if (name.startsWith('dockerfile.')) return languageById('dockerfile');
  // `.env.local`, `.env.development`.
  if (name.startsWith('.env.')) return languageById('dotenv');
  if (firstLine.startsWith('#!')) {
    // `#!/bin/bash`, `#!/usr/bin/env -S node --flag`: the program, after `env` and its options.
    const words = firstLine.slice(2).trim().split(/\s+/);
    let program = words[0]?.split('/').pop();
    if (program === 'env') program = words.slice(1).find((w) => !w.startsWith('-'));
    const id = program && SHEBANGS[program];
    if (id) return languageById(id);
  }
  return PLAIN_TEXT;
}

/** Info strings of Markdown code fences that are neither an id, a name nor an extension. */
const FENCE_ALIASES: Record<string, string> = {
  'c#': 'csharp',
  cshtml: 'razor',
  ts: 'typescript',
  js: 'javascript',
  node: 'javascript',
  sh: 'shellscript',
  bash: 'shellscript',
  shell: 'shellscript',
  zsh: 'shellscript',
  console: 'shellscript',
  ps: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  yml: 'yaml',
  docker: 'dockerfile',
  md: 'markdown',
  xaml: 'xml',
  svg: 'xml',
  json5: 'jsonc',
  env: 'dotenv',
  'pl/sql': 'plsql',
};

/**
 * Language of a Markdown code fence from its info string (` ```cs `, ` ```C# title="x" `):
 * alias, language id, displayed name, then file extension; `undefined` when unknown.
 */
export function languageOfFence(info: string): LanguageDef | undefined {
  const word = info
    .trim()
    .split(/\s+/)[0]
    ?.replace(/^\{|\}$/g, '')
    .toLowerCase();
  if (!word) return undefined;
  const id = FENCE_ALIASES[word] ?? word;
  return (
    LANGUAGES.find((l) => l.id === id) ??
    LANGUAGES.find((l) => l.name.toLowerCase() === word) ??
    BY_EXTENSION.get(word)
  );
}

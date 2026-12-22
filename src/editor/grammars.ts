// TextMate grammars shipped with Baku (ADR 0002), from the `tm-grammars` package (MIT; each
// grammar keeps its own licence, all recorded in docs/licenses.md). Each grammar is a lazy
// chunk: it is loaded the first time a file needs it, never at start-up. A scope that is not
// listed here (an embedded language Baku does not ship, as Java in XML) is simply not
// highlighted.

/** Raw grammar (JSON), as vscode-textmate reads it. */
export type RawGrammar = object;

type Loader = () => Promise<{ default: RawGrammar }>;

// React tip: nothing React here, but the same idea as `React.lazy`: an `import()` per grammar,
// with literal paths so that the bundler knows every chunk to produce.
export const GRAMMARS: Record<string, Loader> = {
  'source.cs': () => import('tm-grammars/grammars/csharp.json'),
  'text.aspnetcorerazor': () => import('tm-grammars/grammars/razor.json'),
  'source.ts': () => import('tm-grammars/grammars/typescript.json'),
  'source.tsx': () => import('tm-grammars/grammars/tsx.json'),
  'source.js': () => import('tm-grammars/grammars/javascript.json'),
  'source.js.jsx': () => import('tm-grammars/grammars/jsx.json'),
  'text.html.basic': () => import('tm-grammars/grammars/html.json'),
  'text.html.derivative': () => import('tm-grammars/grammars/html-derivative.json'),
  // Angular: templates (`*.component.html`) and components with inline templates.
  'text.html.derivative.ng': () => import('tm-grammars/grammars/angular-html.json'),
  'source.ts.ng': () => import('tm-grammars/grammars/angular-ts.json'),
  'expression.ng': () => import('tm-grammars/grammars/angular-expression.json'),
  'template.ng': () => import('tm-grammars/grammars/angular-template.json'),
  'template.blocks.ng': () => import('tm-grammars/grammars/angular-template-blocks.json'),
  'template.let.ng': () => import('tm-grammars/grammars/angular-let-declaration.json'),
  'inline-template.ng': () => import('tm-grammars/grammars/angular-inline-template.json'),
  'inline-styles.ng': () => import('tm-grammars/grammars/angular-inline-style.json'),
  'source.css': () => import('tm-grammars/grammars/css.json'),
  'source.css.scss': () => import('tm-grammars/grammars/scss.json'),
  'source.css.less': () => import('tm-grammars/grammars/less.json'),
  'source.sass': () => import('tm-grammars/grammars/sass.json'),
  'source.rust': () => import('tm-grammars/grammars/rust.json'),
  'source.cmake': () => import('tm-grammars/grammars/cmake.json'),
  // T4 text templates: Baku's own grammar (src/editor/grammars/t4.json, under its licence).
  'source.t4': () => import('./grammars/t4.json'),
  'source.json': () => import('tm-grammars/grammars/json.json'),
  'source.json.comments': () => import('tm-grammars/grammars/jsonc.json'),
  'text.xml': () => import('tm-grammars/grammars/xml.json'),
  'source.yaml': () => import('tm-grammars/grammars/yaml.json'),
  'text.html.markdown': () => import('tm-grammars/grammars/markdown.json'),
  'source.sql': () => import('tm-grammars/grammars/sql.json'),
  'source.plsql.oracle': () => import('tm-grammars/grammars/plsql.json'),
  'source.dotenv': () => import('tm-grammars/grammars/dotenv.json'),
  'source.powershell': () => import('tm-grammars/grammars/powershell.json'),
  'source.shell': () => import('tm-grammars/grammars/shellscript.json'),
  'source.dockerfile': () => import('tm-grammars/grammars/docker.json'),
  'source.ini': () => import('tm-grammars/grammars/ini.json'),
  'source.toml': () => import('tm-grammars/grammars/toml.json'),
  'source.http': () => import('tm-grammars/grammars/http.json'),
  // C and C++ (sketches, libraries and cores of the Arduino ecosystem, ADR 0019).
  'source.cpp': () => import('tm-grammars/grammars/cpp.json'),
  'source.c': () => import('tm-grammars/grammars/c.json'),
};

/** Grammars injected into others (Angular control flow and bindings in templates). */
export const INJECTIONS: Record<string, string[]> = {
  'text.html.derivative.ng': ['template.ng', 'template.blocks.ng', 'template.let.ng'],
  'source.ts.ng': [
    'inline-template.ng',
    'inline-styles.ng',
    'template.ng',
    'template.blocks.ng',
    'template.let.ng',
  ],
};

// Style sheets in Sass (SCSS and indented syntax) and Less, for Angular and AngularJS projects.
// Pure module (tested): the file an `@use` / `@forward` / `@import` points to, the style
// language of new Angular components (angular.json), and the "Web Compiler" configuration
// (`compilerconfig.json`, the Visual Studio extension used by ASP.NET MVC / AngularJS sites)
// that tells which source compiles to which CSS file on save.

export type StyleLanguage = 'css' | 'scss' | 'sass' | 'less';
export const STYLE_LANGUAGES: readonly StyleLanguage[] = ['css', 'scss', 'sass', 'less'];

/** Extension of a path when it is a style sheet Baku compiles or follows, else null. */
export function styleLanguageOf(path: string): StyleLanguage | null {
  const ext = path.split('.').pop()?.toLowerCase();
  return (STYLE_LANGUAGES as readonly string[]).includes(ext ?? '') ? (ext as StyleLanguage) : null;
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Joins and normalises `a/b/../c` (no leading slash: paths relative to the workspace). */
export function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const segment of parts.join('/').replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') out.pop();
    else out.push(segment);
  }
  return out.join('/');
}

/* ── Imports ─────────────────────────────────────────────────────────── */

export interface StyleImport {
  /** The written URL (`variables`, `~bootstrap/scss/bootstrap`, `../mixins.less`). */
  url: string;
  /** Offsets of the URL in the text. */
  start: number;
  end: number;
}

// `@use 'a' as b;`, `@forward "a"`, `@import 'a', 'b';`, Less's `@import (reference) "a";`,
// and the indented syntax's unquoted `@import a`.
const IMPORT_LINE = /@(?:use|forward|import)\b(?:\s*\([^)]*\))?\s+([^;\n]+)/g;
const URL_IN_LIST = /(['"])([^'"\n]+)\1|([^\s,'"();]+)/g;

/** The import URL under the offset (inside its quotes or on its word), else null. */
export function importAt(text: string, offset: number): StyleImport | null {
  for (const line of text.matchAll(IMPORT_LINE)) {
    const listStart = line.index + line[0].length - line[1].length;
    if (offset < line.index || offset > line.index + line[0].length) continue;
    for (const item of line[1].matchAll(URL_IN_LIST)) {
      const url = item[2] ?? item[3];
      // `as name`, `with (…)`, `show x`: keywords of `@use` / `@forward`, not URLs.
      if (!item[2] && /^(as|with|show|hide|url)$/.test(url)) break;
      const start = listStart + item.index + (item[2] ? 1 : 0);
      const end = start + url.length;
      if (offset >= start - 1 && offset <= end + 1) return { url, start, end };
    }
  }
  return null;
}

/**
 * Workspace paths an import may point to, in Sass's or Less's order: the file itself, its
 * partial (`_name`), its `_index` / `index`, beside the importing file then in each include
 * path; `~package/x` and bare package URLs in the `node_modules` folders above the file.
 */
export function importCandidates(
  url: string,
  from: string,
  includePaths: readonly string[] = [],
): string[] {
  const language = styleLanguageOf(from) ?? 'scss';
  if (/^(https?:)?\/\//.test(url) || url.startsWith('sass:')) return [];
  const clean = url.replace(/\?.*$/, '');
  const fromDir = dirOf(from);
  const bases: string[] = [];
  if (clean.startsWith('~')) {
    // Webpack's `~`: a package of node_modules (the nearest one first).
    for (let dir = fromDir; ; dir = dirOf(dir)) {
      bases.push(joinPath(dir, 'node_modules', clean.slice(1)));
      if (!dir) break;
    }
  } else {
    bases.push(joinPath(fromDir, clean));
    for (const include of includePaths) bases.push(joinPath(include, clean));
    // A bare URL may also be a package (`@use 'bootstrap/scss/bootstrap'`).
    if (!clean.startsWith('.') && !clean.startsWith('/'))
      for (let dir = fromDir; ; dir = dirOf(dir)) {
        bases.push(joinPath(dir, 'node_modules', clean));
        if (!dir) break;
      }
  }
  const out: string[] = [];
  const add = (path: string) => {
    if (path && !out.includes(path)) out.push(path);
  };
  for (const base of bases) {
    const name = base.split('/').pop()!;
    const dir = dirOf(base);
    const explicit = styleLanguageOf(name);
    if (language === 'less') {
      add(base);
      if (!explicit) {
        add(`${base}.less`);
        add(`${base}.css`);
      }
      continue;
    }
    if (explicit) {
      add(base);
      add(joinPath(dir, `_${name}`));
      continue;
    }
    for (const ext of ['scss', 'sass', 'css']) {
      add(`${base}.${ext}`);
      add(joinPath(dir, `_${name}.${ext}`));
    }
    for (const ext of ['scss', 'sass', 'css']) {
      add(joinPath(base, `_index.${ext}`));
      add(joinPath(base, `index.${ext}`));
    }
  }
  return out;
}

/* ── angular.json ────────────────────────────────────────────────────── */

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};

/** The project of angular.json a file belongs to (its `root` or `sourceRoot` contains it), else the first. */
function angularProject(angular: Json, file?: string): Json {
  const projects = Object.values(obj(angular.projects)).map(obj);
  const owner = file
    ? projects
        .filter((p) => {
          const root = String(p.root ?? '');
          return !root || file === root || file.startsWith(`${root}/`);
        })
        .sort((a, b) => String(b.root ?? '').length - String(a.root ?? '').length)[0]
    : undefined;
  return owner ?? projects[0] ?? {};
}

/**
 * Style language of new components: `schematics["@schematics/angular:component"].style` of the
 * project, else of the workspace, else the build's `inlineStyleLanguage`; `css` by default
 * (`file` relative to the folder of angular.json).
 */
export function angularStyle(angular: unknown, file?: string): StyleLanguage {
  const root = obj(angular);
  const project = angularProject(root, file);
  const style = (schematics: unknown) => {
    const value = obj(obj(schematics)['@schematics/angular:component']).style;
    return typeof value === 'string' ? value : undefined;
  };
  const inline = obj(obj(obj(project.architect).build).options).inlineStyleLanguage;
  const found = style(project.schematics) ?? style(root.schematics) ?? inline;
  return (STYLE_LANGUAGES as readonly unknown[]).includes(found) ? (found as StyleLanguage) : 'css';
}

/** `stylePreprocessorOptions.includePaths` of the build, relative to the workspace. */
export function angularIncludePaths(angular: unknown, angularDir: string, file?: string): string[] {
  const project = angularProject(obj(angular), file);
  const options = obj(obj(obj(project.architect).build).options);
  const paths = obj(options.stylePreprocessorOptions).includePaths;
  return Array.isArray(paths)
    ? paths.filter((p): p is string => typeof p === 'string').map((p) => joinPath(angularDir, p))
    : [];
}

/* ── Pages ───────────────────────────────────────────────────────────── */

/**
 * Style sheets linked by a page (`index.html`, an MVC `_Layout.cshtml`): the local hrefs of
 * `<link rel="stylesheet">`, relative to the workspace (`~/` and `/` are the site's folder).
 */
export function stylesheetLinks(html: string, page: string, site: string): string[] {
  const out: string[] = [];
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag[0])) continue;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag[0])?.[1];
    if (!href || /^([a-z]+:)?\/\//i.test(href) || href.includes('@')) continue;
    const clean = href.replace(/[?#].*$/, '');
    const path = /^~?\//.test(clean)
      ? joinPath(site, clean.replace(/^~?\//, ''))
      : joinPath(dirOf(page), clean);
    if (!out.includes(path)) out.push(path);
  }
  return out;
}

/* ── Web Compiler (compilerconfig.json) ──────────────────────────────── */

export interface CompileEntry {
  /** Workspace paths. */
  input: string;
  output: string;
  minify: boolean;
  sourceMap: boolean;
}

/** The style entries of a `compilerconfig.json` (relative to its folder); others are left out. */
export function parseCompilerConfig(text: string, configPath: string): CompileEntry[] {
  let list: unknown;
  try {
    list = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const dir = dirOf(configPath);
  return list.flatMap((item) => {
    const entry = obj(item);
    const input = typeof entry.inputFile === 'string' ? entry.inputFile : '';
    const output = typeof entry.outputFile === 'string' ? entry.outputFile : '';
    const language = styleLanguageOf(input);
    if (!input || !output || !language || language === 'css') return [];
    const options = obj(entry.options);
    return [
      {
        input: joinPath(dir, input),
        output: joinPath(dir, output),
        minify: entry.minify === true || obj(entry.minify).enabled === true,
        sourceMap: options.sourceMap === true,
      },
    ];
  });
}

/** Writes a `compilerconfig.json` with the entry added (or kept when already there). */
export function addCompilerEntry(text: string | null, configPath: string, input: string): string {
  let list: unknown[] = [];
  try {
    const parsed: unknown = text ? JSON.parse(text.replace(/^\uFEFF/, '')) : [];
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    list = [];
  }
  const dir = dirOf(configPath);
  const relative = relativeTo(dir, input);
  if (!list.some((e) => joinPath(dir, String(obj(e).inputFile ?? '')) === input))
    list.push({
      outputFile: relative.replace(/\.(scss|sass|less)$/i, '.css'),
      inputFile: relative,
    });
  return `${JSON.stringify(list, null, 2)}\n`;
}

/** Path of `target` from the folder `dir` (both relative to the workspace). */
export function relativeTo(dir: string, target: string): string {
  const from = dir ? dir.split('/') : [];
  const to = target.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/**
 * Entries to compile when `saved` is saved: its own; for another sheet (a partial such as
 * `_variables.scss` that the entries may import), every entry of the same family (Sass or
 * Less), as Web Compiler does with the files that depend on it.
 */
export function entriesFor(entries: readonly CompileEntry[], saved: string): CompileEntry[] {
  const own = entries.filter((e) => e.input === saved);
  if (own.length) return own;
  const family = (path: string) => (styleLanguageOf(path) === 'less' ? 'less' : 'sass');
  const language = styleLanguageOf(saved);
  return language && language !== 'css'
    ? entries.filter((e) => family(e.input) === family(saved))
    : [];
}

/** The command of an entry, run with npx in the folder of the workspace (`cwd` relative paths). */
export function compileCommand(entry: CompileEntry): { program: string; args: string[] } {
  const language = styleLanguageOf(entry.input);
  if (language === 'less')
    return {
      program: 'npx',
      args: [
        '--yes',
        '-p',
        'less',
        'lessc',
        ...(entry.sourceMap ? ['--source-map'] : []),
        entry.input,
        entry.output,
      ],
    };
  return {
    program: 'npx',
    args: [
      '--yes',
      'sass',
      '--no-error-css',
      entry.sourceMap ? '--source-map' : '--no-source-map',
      ...(entry.minify ? ['--style=compressed'] : []),
      `${entry.input}:${entry.output}`,
    ],
  };
}

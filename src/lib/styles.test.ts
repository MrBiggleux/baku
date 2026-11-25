import { describe, expect, it } from 'vitest';
import {
  addCompilerEntry,
  angularIncludePaths,
  angularStyle,
  compileCommand,
  entriesFor,
  importAt,
  importCandidates,
  parseCompilerConfig,
  relativeTo,
  stylesheetLinks,
} from './styles';

const at = (text: string, marker: string) => importAt(text, text.indexOf(marker));

describe('importAt', () => {
  it('reads the URL of @use, @forward and @import under the cursor', () => {
    const text = "@use 'sass:math';\n@use \"abstracts/variables\" as v;\n@import 'a', 'b/c';\n";
    expect(at(text, 'abstracts')?.url).toBe('abstracts/variables');
    expect(at(text, 'b/c')?.url).toBe('b/c');
    expect(at(text, "'a'")?.url).toBe('a');
    expect(at(text, 'as v')).toBeNull();
  });
  it('reads Less options and the unquoted imports of the indented syntax', () => {
    expect(at('@import (reference) "../mixins.less";', 'mixins')?.url).toBe('../mixins.less');
    expect(at('@import theme/colors\n', 'colors')?.url).toBe('theme/colors');
  });
  it('answers null outside an import', () => {
    expect(at('.a { color: red; }', 'color')).toBeNull();
  });
});

describe('importCandidates', () => {
  it('tries the file, its partial and its index, then the include paths', () => {
    const found = importCandidates('abstracts/variables', 'src/app/app.component.scss', [
      'src/styles',
    ]);
    expect(found.slice(0, 2)).toEqual([
      'src/app/abstracts/variables.scss',
      'src/app/abstracts/_variables.scss',
    ]);
    expect(found).toContain('src/app/abstracts/variables/_index.scss');
    expect(found).toContain('src/styles/abstracts/_variables.scss');
    expect(found).toContain('node_modules/abstracts/variables.scss');
  });
  it('resolves ~ in node_modules folders, nearest first', () => {
    const found = importCandidates('~bootstrap/scss/bootstrap', 'web/src/site.scss');
    expect(found[0]).toBe('web/src/node_modules/bootstrap/scss/bootstrap.scss');
    expect(found).toContain('node_modules/bootstrap/scss/_bootstrap.scss');
  });
  it('follows Less rules and skips built-in modules and URLs', () => {
    expect(importCandidates('../mixins', 'Content/site/main.less')).toEqual([
      'Content/mixins',
      'Content/mixins.less',
      'Content/mixins.css',
    ]);
    expect(importCandidates('sass:math', 'a.scss')).toEqual([]);
    expect(importCandidates('https://fonts.example/x.css', 'a.scss')).toEqual([]);
  });
});

describe('angular.json', () => {
  const angular = {
    schematics: { '@schematics/angular:component': { style: 'less' } },
    projects: {
      shop: {
        root: 'projects/shop',
        schematics: { '@schematics/angular:component': { style: 'sass' } },
        architect: {
          build: {
            options: { stylePreprocessorOptions: { includePaths: ['projects/shop/src/styles'] } },
          },
        },
      },
      admin: { root: '', architect: { build: { options: { inlineStyleLanguage: 'scss' } } } },
    },
  };
  it('reads the style of new components, the project first', () => {
    expect(angularStyle(angular, 'projects/shop/src/app')).toBe('sass');
    expect(angularStyle(angular, 'src/app')).toBe('less');
    expect(angularStyle({ projects: { a: {} } })).toBe('css');
    expect(
      angularStyle({
        projects: { a: { architect: { build: { options: { inlineStyleLanguage: 'scss' } } } } },
      }),
    ).toBe('scss');
  });
  it('reads the include paths relative to the workspace', () => {
    expect(angularIncludePaths(angular, 'web', 'projects/shop/x')).toEqual([
      'web/projects/shop/src/styles',
    ]);
  });
});

describe('compilerconfig.json', () => {
  const config = JSON.stringify([
    { outputFile: 'Content/site.css', inputFile: 'Content/site.scss', minify: { enabled: true } },
    {
      outputFile: 'Content/theme.css',
      inputFile: 'Content/theme.less',
      options: { sourceMap: true },
    },
    { outputFile: 'Scripts/app.js', inputFile: 'Scripts/app.ts' },
  ]);
  const entries = parseCompilerConfig(config, 'Web/compilerconfig.json');
  it('keeps the style entries, relative to the workspace', () => {
    expect(entries).toEqual([
      {
        input: 'Web/Content/site.scss',
        output: 'Web/Content/site.css',
        minify: true,
        sourceMap: false,
      },
      {
        input: 'Web/Content/theme.less',
        output: 'Web/Content/theme.css',
        minify: false,
        sourceMap: true,
      },
    ]);
    expect(parseCompilerConfig('not json', 'x.json')).toEqual([]);
  });
  it('compiles the entry saved, or the entries of its family for a partial', () => {
    expect(entriesFor(entries, 'Web/Content/site.scss')).toHaveLength(1);
    expect(entriesFor(entries, 'Web/Content/_variables.scss').map((e) => e.input)).toEqual([
      'Web/Content/site.scss',
    ]);
    expect(entriesFor(entries, 'Web/Content/site.css')).toEqual([]);
  });
  it('builds the sass and lessc commands', () => {
    expect(compileCommand(entries[0]).args).toEqual([
      '--yes',
      'sass',
      '--no-error-css',
      '--no-source-map',
      '--style=compressed',
      'Web/Content/site.scss:Web/Content/site.css',
    ]);
    expect(compileCommand(entries[1]).args).toEqual([
      '--yes',
      '-p',
      'less',
      'lessc',
      '--source-map',
      'Web/Content/theme.less',
      'Web/Content/theme.css',
    ]);
  });
  it('adds an entry once', () => {
    const once = addCompilerEntry(null, 'Web/compilerconfig.json', 'Web/Content/app/main.scss');
    expect(JSON.parse(once)).toEqual([
      { outputFile: 'Content/app/main.css', inputFile: 'Content/app/main.scss' },
    ]);
    expect(addCompilerEntry(once, 'Web/compilerconfig.json', 'Web/Content/app/main.scss')).toBe(
      once,
    );
    expect(relativeTo('a/b', 'a/c/d.scss')).toBe('../c/d.scss');
  });
});

describe('stylesheetLinks', () => {
  it('reads the local sheets of a page, ~/ and / from the site', () => {
    const html =
      '<link rel="stylesheet" href="~/Content/site.css?v=2" />\n' +
      '<link href="css/app.css" rel="stylesheet">\n' +
      '<link rel="icon" href="favicon.ico">\n' +
      '<link rel="stylesheet" href="https://cdn.example/x.css">\n' +
      '<link rel="stylesheet" href="@Url.Content(\'~/a.css\')">';
    expect(stylesheetLinks(html, 'Web/Views/Shared/_Layout.cshtml', 'Web')).toEqual([
      'Web/Content/site.css',
      'Web/Views/Shared/css/app.css',
    ]);
  });
});

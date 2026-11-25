// Pure parts of the editor facade: language detection, TextMate scopes → token types → theme
// colours, grammars shipped (and their licences). Monaco itself is not loaded here.
import { grammars, injections } from 'tm-grammars';
import { describe, expect, it } from 'vitest';
import css from '../styles/themes.css?raw';
import { THEMES } from '../lib/themes';
import { GRAMMARS, INJECTIONS } from './grammars';
import { detectLanguage, LANGUAGES } from './languages';
import { TOKEN_STYLES, tokenOfScopes } from './scopes';
import { buildTheme, toHex } from './theme';
import { semanticRules } from './semantic';

describe('language detection', () => {
  it('by file name, longest extension, then shebang', () => {
    const id = (path: string, firstLine?: string) => detectLanguage(path, firstLine).id;
    expect(id('src/Api/OrdersController.cs')).toBe('csharp');
    expect(id('Views/Home/Index.cshtml')).toBe('razor');
    expect(id('Api.csproj')).toBe('xml');
    expect(id('Directory.Build.props')).toBe('xml');
    expect(id('app/app.component.html')).toBe('angular-html');
    expect(id('index.html')).toBe('html');
    expect(id('orders/orders.component.ts')).toBe('angular-ts');
    expect(id('orders/orders.service.ts')).toBe('typescript');
    expect(id('tsconfig.json')).toBe('jsonc');
    expect(id('appsettings.Development.json')).toBe('jsonc');
    expect(id('package.json')).toBe('json');
    expect(id('.github/workflows/ci.yml')).toBe('yaml');
    expect(id('Dockerfile')).toBe('dockerfile');
    expect(id('api.Dockerfile')).toBe('dockerfile');
    expect(id('.editorconfig')).toBe('ini');
    expect(id('requests.http')).toBe('http');
    expect(id('.env')).toBe('dotenv');
    expect(id('ClientApp/.env.local')).toBe('dotenv');
    expect(id('db/orders_pkg.pkb')).toBe('plsql');
    expect(id('db/schema.sql')).toBe('sql');
    expect(id('deploy', '#!/usr/bin/env bash')).toBe('shellscript');
    expect(id('build', '#!/usr/bin/env pwsh')).toBe('powershell');
    expect(id('Contoso.Shop.sln')).toBe('plaintext');
    expect(id('LICENSE')).toBe('plaintext');
  });
});

describe('TextMate scopes', () => {
  it('maps the innermost known scope to a token type', () => {
    expect(tokenOfScopes(['source.cs', 'storage.modifier.public.cs'])).toBe('keyword');
    expect(tokenOfScopes(['source.cs', 'keyword.control.conditional.if.cs'])).toBe('control');
    expect(tokenOfScopes(['source.cs', 'entity.name.type.class.cs'])).toBe('type');
    expect(tokenOfScopes(['source.cs', 'entity.name.type.interface.cs'])).toBe('interface');
    expect(tokenOfScopes(['source.cs', 'entity.name.variable.parameter.cs'])).toBe('parameter');
    expect(
      tokenOfScopes([
        'source.cs',
        'comment.line.double-slash.cs',
        'punctuation.definition.comment.cs',
      ]),
    ).toBe('comment');
    expect(
      tokenOfScopes([
        'source.json',
        'meta.structure.dictionary.json',
        'support.type.property-name.json',
      ]),
    ).toBe('key');
    expect(tokenOfScopes(['text.html.basic', 'meta.tag', 'entity.other.attribute-name.html'])).toBe(
      'attribute',
    );
    expect(
      tokenOfScopes(['source.ts', 'string.quoted.single.ts', 'constant.character.escape.ts']),
    ).toBe('escape');
    expect(tokenOfScopes(['source.cs', 'meta.class.body.cs'])).toBe('');
  });

  it('every token type has a colour variable defined by every palette', () => {
    for (const theme of THEMES) {
      const block = new RegExp(`\\[data-palette='${theme.id}'\\] \\{([^}]*)\\}`).exec(css)?.[1];
      for (const style of Object.values(TOKEN_STYLES))
        expect(block, `${theme.id}: --syn-${style.color}`).toContain(`--syn-${style.color}:`);
      // And the colours of the semantic modifiers (`--syn-readonly`).
      for (const rule of semanticRules((type) => TOKEN_STYLES[type].color))
        expect(block, `${theme.id}: --syn-${rule.color}`).toContain(`--syn-${rule.color}:`);
    }
  });
});

describe('Monaco theme', () => {
  it('converts CSS colours', () => {
    expect(toHex('#abc')).toBe('#aabbcc');
    expect(toHex('#12111A')).toBe('#12111a');
    expect(toHex('#12111a', 0.5)).toBe('#12111a80');
    expect(toHex('rgba(5, 8, 15, 0.55)')).toBe('#05080f8c');
    expect(toHex('rgb(255 255 255 / 50%)')).toBe('#ffffff80');
    expect(toHex('var(--x)')).toBe('');
  });

  it('builds token rules and chrome colours from the palette variables', () => {
    const vars: Record<string, string> = {
      '--text': '#e6e3f0',
      '--syn-keyword': '#b69cff',
      '--syn-comment': '#8a84a3',
      '--editor-bg': '#12111a',
      '--editor-selection': '#3a3160',
    };
    const theme = buildTheme((name) => vars[name] ?? '', 'vs-dark');
    expect(theme.inherit).toBe(false);
    expect(theme.rules).toContainEqual({ token: 'keyword', foreground: 'b69cff' });
    expect(theme.rules).toContainEqual({
      token: 'comment',
      foreground: '8a84a3',
      fontStyle: 'italic',
    });
    // Semantic modifiers: declarations in bold, read-only variables in their own colour.
    const withSemantic = buildTheme(
      (name) => ({ ...vars, '--syn-variable': '#eedcb8', '--syn-readonly': '#d8c9ff' })[name] ?? '',
      'vs-dark',
    );
    expect(withSemantic.rules).toContainEqual({
      token: 'variable.declaration',
      foreground: 'eedcb8',
      fontStyle: 'bold',
    });
    expect(withSemantic.rules).toContainEqual({
      token: 'variable.declaration.readonly',
      foreground: 'd8c9ff',
      fontStyle: 'bold',
    });
    expect(theme.colors['editor.background']).toBe('#12111a');
    expect(theme.colors['editor.inactiveSelectionBackground']).toBe('#3a316099');
    // Hidden symbols (issue #63): their own variables, bracket pair guides from the syntax.
    const symbols = buildTheme(
      (name) =>
        ({
          ...vars,
          '--editor-whitespace': '#3a3650',
          '--editor-indent-guide-active': '#5e5878',
          '--editor-invisible': '#f0b450',
        })[name] ?? '',
      'vs-dark',
    );
    expect(symbols.colors['editorWhitespace.foreground']).toBe('#3a3650');
    expect(symbols.colors['editorRuler.foreground']).toBe('#3a3650');
    expect(symbols.colors['editorIndentGuide.activeBackground1']).toBe('#5e5878');
    expect(symbols.colors['editorUnicodeHighlight.border']).toBe('#f0b450');
    expect(symbols.colors['editorBracketPairGuide.activeBackground1']).toBe('#b69cff');
    expect(symbols.colors['editorBracketPairGuide.background1']).toBe('#b69cff73');
    // Missing variables are left to Monaco's defaults, never written as invalid colours.
    expect(Object.values(theme.colors).every((c) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(c))).toBe(
      true,
    );
  });
});

describe('TextMate grammars', () => {
  const meta = new Map([...grammars, ...injections].map((g) => [g.scopeName, g]));

  it('every language with a scope has its grammar', () => {
    for (const language of LANGUAGES)
      if (language.scope) expect(GRAMMARS[language.scope], language.id).toBeTypeOf('function');
    for (const scopes of Object.values(INJECTIONS))
      for (const scope of scopes) expect(GRAMMARS[scope], scope).toBeTypeOf('function');
  });

  it('ships only grammars under a licence recorded in docs/licenses.md', () => {
    // MIT, or the permissive notice of the TextMate bundles (YAML, TOML), which tm-grammars
    // leaves unspecified.
    const textMateBundles = new Set(['source.yaml', 'source.toml']);
    // MIT twice (TheRealSyler/vscode-sass-indented, from atom/language-sass): tm-grammars'
    // NOTICE holds both MIT texts, which its SPDX detection reports as NOASSERTION.
    const mitTwice = new Set(['source.sass']);
    // Baku's own grammars (src/editor/grammars/), under Baku's licence.
    const own = new Set(['source.t4']);
    for (const scope of Object.keys(GRAMMARS).filter((s) => !own.has(s))) {
      const grammar = meta.get(scope);
      expect(grammar, scope).toBeDefined();
      if (textMateBundles.has(scope)) expect(grammar?.source).toMatch(/github\.com\/textmate\//);
      else if (mitTwice.has(scope)) expect(grammar?.source).toMatch(/TheRealSyler\/vscode-sass/);
      else expect(grammar?.license, scope).toBe('MIT');
    }
  });

  it('loads a grammar of its own scope', async () => {
    const csharp = (await GRAMMARS['source.cs']()).default as { scopeName: string };
    expect(csharp.scopeName).toBe('source.cs');
  });
});

import { describe, expect, it } from 'vitest';
import type { FileEntry } from '../types';
import {
  BUILTIN_NESTING,
  folderNesting,
  mergeNesting,
  nestedUnder,
  nestFiles,
  nestingChain,
  parseNestingConfig,
  renamedChildren,
} from '.';

const builtin = mergeNesting([BUILTIN_NESTING]);
const nested = (files: string[], rules = builtin, dependentUpon?: Map<string, string>) =>
  Object.fromEntries(nestFiles(files, rules, dependentUpon));

// Shape of Visual Studio's "Web" preset, as `Add custom settings` writes it (comments and the
// `help` link included).
const VS_WEB = `{
  "help": "https://go.microsoft.com/fwlink/?linkid=866610",
  "root": true,
  // Rules applied in this order.
  "dependentFileProviders": {
    "add": {
      "addedExtension": {},
      "pathSegment": {
        "add": {
          ".*": [".js", ".css", ".html", ".htm", ".less", ".scss", ".coffee", ".iced", ".config", ".cs", ".vb", ".json"]
        }
      },
      "extensionToExtension": {
        "add": {
          ".js": [".coffee", ".iced", ".ts", ".tsx", ".jsx"],
          ".css": [".less", ".scss", ".sass", ".styl"],
          ".html": [".md", ".mdown", ".markdown", ".mdwn"],
          ".map": [".js", ".css"],
          ".svgz": [".svg"],
          ".designer.cs": [".resx"],
          ".cs.d.ts": [".cs"],
        }
      },
      "fileToFile": {
        "add": {
          ".bowerrc": ["bower.json"],
          ".npmrc": ["package.json"],
          "npm-shrinkwrap.json": ["package.json"],
          "yarn.lock": ["package.json"],
          "package-lock.json": ["package.json"]
        }
      },
      "fileSuffixToExtension": { "add": { "-vsdoc.js": [".js"] } },
      "allExtensions": { "add": { ".*": [".tt"] } }
    }
  }
}`;

describe('file nesting rules', () => {
  it('nests the .NET files of the built-in rules', () => {
    expect(
      nested([
        'Strings.resx',
        'Strings.Designer.cs',
        'Strings.fr.resx',
        'Strings.sr-Latn.resx',
        'Settings.settings',
        'Settings.Designer.cs',
        'appsettings.json',
        'AppSettings.Development.json',
        'appsettings.Production.json',
        'Web.config',
        'Web.Release.config',
        'App.config',
        'App.Debug.config',
        'MainWindow.xaml',
        'MainWindow.xaml.cs',
        'Index.cshtml',
        'Index.cshtml.cs',
        'Counter.razor',
        'Counter.razor.cs',
        'Counter.razor.css',
        'Counter.razor.js',
        'Default.aspx',
        'Default.aspx.cs',
        'Default.aspx.designer.cs',
        'Model.tt',
        'Model.cs',
        'Form1.cs',
        'Form1.Designer.cs',
      ]),
    ).toEqual({
      'Strings.Designer.cs': 'Strings.resx',
      'Strings.fr.resx': 'Strings.resx',
      'Strings.sr-Latn.resx': 'Strings.resx',
      'Settings.Designer.cs': 'Settings.settings',
      'AppSettings.Development.json': 'appsettings.json',
      'appsettings.Production.json': 'appsettings.json',
      'Web.Release.config': 'Web.config',
      'App.Debug.config': 'App.config',
      'MainWindow.xaml.cs': 'MainWindow.xaml',
      'Index.cshtml.cs': 'Index.cshtml',
      'Counter.razor.cs': 'Counter.razor',
      'Counter.razor.css': 'Counter.razor',
      'Counter.razor.js': 'Counter.razor',
      'Default.aspx.cs': 'Default.aspx',
      'Default.aspx.designer.cs': 'Default.aspx',
      'Model.cs': 'Model.tt',
      'Form1.Designer.cs': 'Form1.cs',
    });
  });

  it('nests the web files: TypeScript, styles, minified files, Angular, lock files', () => {
    expect(
      nested([
        'app.ts',
        'app.js',
        'app.js.map',
        'app.d.ts',
        'site.scss',
        'site.css',
        'site.css.map',
        'site.min.css',
        'jquery.js',
        'jquery.min.js',
        'cart.component.ts',
        'cart.component.html',
        'cart.component.scss',
        'cart.component.spec.ts',
        'cart.service.ts',
        'cart.service.spec.ts',
        'package.json',
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'tsconfig.json',
        'tsconfig.app.json',
        'tsconfig.spec.json',
      ]),
    ).toEqual({
      'app.js': 'app.ts',
      'app.js.map': 'app.ts',
      'app.d.ts': 'app.ts',
      'site.css': 'site.scss',
      'site.css.map': 'site.scss',
      'site.min.css': 'site.css',
      'jquery.min.js': 'jquery.js',
      'cart.component.html': 'cart.component.ts',
      'cart.component.scss': 'cart.component.ts',
      'cart.component.spec.ts': 'cart.component.ts',
      'cart.service.spec.ts': 'cart.service.ts',
      'package-lock.json': 'package.json',
      'pnpm-lock.yaml': 'package.json',
      'yarn.lock': 'package.json',
      'tsconfig.app.json': 'tsconfig.json',
      'tsconfig.spec.json': 'tsconfig.json',
    });
  });

  it('leaves files without an existing parent alone', () => {
    expect(nested(['Order.cs', 'appsettings.Development.json', 'Strings.fr.resx'])).toEqual({});
  });

  it('lets DependentUpon win over the rules, and cuts cycles', () => {
    const declared = new Map([
      ['form1.designer.cs', 'Form1.resx'],
      ['a.cs', 'B.cs'],
      ['b.cs', 'A.cs'],
    ]);
    expect(
      nested(['Form1.cs', 'Form1.resx', 'Form1.Designer.cs', 'A.cs', 'B.cs'], builtin, declared),
    ).toEqual({ 'Form1.Designer.cs': 'Form1.resx', 'B.cs': 'A.cs' });
  });

  it('reads the shape of Visual Studio’s rules file and applies it in its order', () => {
    const config = parseNestingConfig(VS_WEB);
    expect(config?.root).toBe(true);
    const rules = mergeNesting([BUILTIN_NESTING, config]);
    expect(rules.providers.map((p) => p.kind)).toEqual([
      'addedExtension',
      'pathSegment',
      'extensionToExtension',
      'fileToFile',
      'fileSuffixToExtension',
      'allExtensions',
    ]);
    expect(
      nested(
        [
          'file.ts',
          'file.tsx',
          'file.js',
          'light.sass',
          'light.css',
          'home.md',
          'home.html',
          'file.html',
          'file.html.css',
          'portal.js',
          'portal-vsdoc.js',
          'Template.tt',
          'Template.cs',
          'Template.doc',
          'package.json',
          '.npmrc',
          'Strings.resx',
          'Strings.Designer.cs',
          // The Web preset has no `.settings` rule: root replaces Baku's.
          'Settings.settings',
          'Settings.Designer.cs',
        ],
        rules,
      ),
    ).toEqual({
      // `.ts` comes before `.tsx` in the rule: one parent only.
      'file.js': 'file.ts',
      'light.css': 'light.sass',
      'home.html': 'home.md',
      'file.html.css': 'file.html',
      'portal-vsdoc.js': 'portal.js',
      'Template.cs': 'Template.tt',
      'Template.doc': 'Template.tt',
      '.npmrc': 'package.json',
      'Strings.Designer.cs': 'Strings.resx',
    });
  });

  it('merges a project level over the solution, with remove', () => {
    const solution = parseNestingConfig(`{
      "dependentFileProviders": {
        "add": { "fileToFile": { "add": { "notes.txt": ["readme.md"] } } }
      }
    }`);
    const project = parseNestingConfig(`{
      "dependentFileProviders": {
        "remove": { "pathSegment": {} },
        "add": {
          "extensionToExtension": { "remove": { ".js": [".ts"] }, "add": { ".txt": [".md"] } }
        }
      }
    }`);
    const rules = mergeNesting([BUILTIN_NESTING, solution, project]);
    expect(
      nested(
        [
          'readme.md',
          'notes.txt',
          'a.ts',
          'a.js',
          'b.md',
          'b.txt',
          'appsettings.json',
          'appsettings.Development.json',
        ],
        rules,
      ),
    ).toEqual({ 'notes.txt': 'readme.md', 'b.txt': 'b.md' });
    // `remove: "*"` drops every inherited provider.
    const none = mergeNesting([BUILTIN_NESTING, { dependentFileProviders: { remove: '*' } }]);
    expect(none.providers).toEqual([]);
  });

  it('refuses what is not a rules file', () => {
    expect(parseNestingConfig('not json')).toBeNull();
    expect(parseNestingConfig('[1]')).toBeNull();
    expect(
      parseNestingConfig('{ "dependentFileProviders": { "add": { "unknown": {} } } }'),
    ).toEqual({ dependentFileProviders: { add: {} } });
  });

  it('renames the children that share the parent’s stem', () => {
    expect(
      renamedChildren('Strings.resx', 'Texts.resx', [
        'Strings.Designer.cs',
        'Strings.fr.resx',
        'StringsExtra.cs',
      ]),
    ).toEqual([
      ['Strings.Designer.cs', 'Texts.Designer.cs'],
      ['Strings.fr.resx', 'Texts.fr.resx'],
    ]);
    expect(renamedChildren('package.json', 'package.json', ['package-lock.json'])).toEqual([]);
  });
});

describe('folder nesting', () => {
  const entry = (path: string, isDir = false): FileEntry => ({
    name: path.split('/').pop()!,
    path,
    isDir,
    ignored: false,
  });

  it('caches per listing, uses DependentUpon and the project’s rules', () => {
    const nest = folderNesting({
      projects: {
        'src/App': parseNestingConfig('{"dependentFileProviders":{"remove":"*"}}'),
        src: null,
      },
      dependentUpon: [{ file: 'src/App/Form1.Designer.cs', parent: 'src/App/Form1.resx' }],
    });
    const app = [
      entry('src/App/Properties', true),
      entry('src/App/Form1.cs'),
      entry('src/App/Form1.Designer.cs'),
      entry('src/App/Form1.resx'),
    ];
    const first = nest('src/App', app);
    expect(first && Object.fromEntries(first.parents)).toEqual({
      'src/App/Form1.Designer.cs': 'src/App/Form1.resx',
    });
    expect(nest('src/App', app)).toBe(first);
    // The other folder has the built-in rules.
    const lib = [entry('src/Lib/Strings.resx'), entry('src/Lib/Strings.fr.resx')];
    const other = nest('src/Lib', lib);
    expect(nestingChain(other, 'src/Lib/Strings.fr.resx')).toEqual(['src/Lib/Strings.resx']);
    expect(nestedUnder(other, 'src/Lib/Strings.resx')).toEqual(['src/Lib/Strings.fr.resx']);
    expect(nest('src/Empty', [entry('src/Empty/a.cs')])).toBeNull();
  });
});

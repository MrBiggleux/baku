import { describe, expect, it } from 'vitest';
import { demoDotnetFormat, demoPrettier } from './demoLanguages';
import { demoWebForTests } from './demoWeb';

const { cssDiagnostics, cssCompletion, jsonDiagnostics, jsonCompletion, htmlCompletion } =
  demoWebForTests;

const labels = (answer: { items: { label: string }[] }) => answer.items.map((i) => i.label);

describe('demo HTML, CSS and JSON servers', () => {
  it('completes and checks style sheets', () => {
    const css = '.card {\n  colr: red;\n  \n}\na:hover { color: red; }\n.empty { }\n';
    expect(cssDiagnostics(css).map((d) => d.message)).toEqual([
      "Unknown property: 'colr'",
      'Do not use empty rulesets',
    ]);
    expect(labels(cssCompletion(css, css.indexOf('  \n') + 2))).toContain('color');
    const scss = '$brand: red;\n.a { color: ';
    expect(labels(cssCompletion(scss, scss.length))).toContain('$brand');
  });

  it('completes HTML elements and attributes', () => {
    expect(labels(htmlCompletion('<body><di', 9))).toContain('div');
    expect(labels(htmlCompletion('<div cl', 7))).toContain('class');
  });

  it('checks JSON syntax and the schemas of well-known files', () => {
    expect(jsonDiagnostics('data.json', '{ "a": 1, }').map((d) => d)).toMatchObject([
      { message: 'Trailing comma', severity: 1 },
    ]);
    // Comments and trailing commas are allowed (a warning) in JSON with comments.
    expect(jsonDiagnostics('tsconfig.json', '{ // c\n "a": 1, }')).toMatchObject([
      { message: 'Trailing comma', severity: 2 },
    ]);
    const pkg = '{\n  "name": "Shop",\n  "version": 1,\n  "type": "esm"\n}';
    expect(
      jsonDiagnostics('web/package.json', pkg).map((d) => (d as { message: string }).message),
    ).toEqual([
      expect.stringContaining('does not match the pattern'),
      'Incorrect type. Expected "string".',
      'Value is not accepted. Valid values: "commonjs", "module".',
    ]);
    const settings = '{ "Logging": { "LogLevel": { "Default": "Verbose" } } }';
    expect(jsonDiagnostics('appsettings.Development.json', settings)).toHaveLength(1);
    const partial = '{\n  "name": "shop",\n  \n}';
    const keys = labels(jsonCompletion('package.json', partial, partial.indexOf('  \n') + 2));
    expect(keys).toContain('scripts');
    expect(keys).not.toContain('name');
    const value = '{ "profiles": { "Api": { "commandName": "" } } }';
    expect(
      labels(jsonCompletion('Properties/launchSettings.json', value, value.indexOf('""') + 1)),
    ).toContain('"Project"');
  });

  it('formats like Prettier and dotnet format', () => {
    expect(demoPrettier('a.json', '{"a":1}')).toBe('{\n  "a": 1\n}\n');
    expect(demoPrettier('a.ts', 'const a = "x"  \n\n\n\nfoo()')).toBe("const a = 'x';\n\nfoo();\n");
    expect(demoDotnetFormat('class A\n{\nvoid B() {\nif(x) { }\n}\n}')).toBe(
      'class A\n{\n    void B() {\n        if (x) { }\n    }\n}\n',
    );
  });
});

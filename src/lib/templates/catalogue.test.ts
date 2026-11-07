// The built-in pattern templates (issue #55): every manifest is valid and translated, every
// variant generates in every context, and the TypeScript output type-checks with `tsc` (the
// compiler API, Angular and RxJS declared by small stubs). The C# output is compiled by
// compile.test.ts (ignored by default: it needs the .NET SDK and NuGet).
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { generate } from './generate';
import { builtinTemplates } from './registry';
import { CATEGORIES } from './manifest';
import { LF_STYLE, csharpContexts, typescriptContexts, variants } from './testing';
import { ANGULAR_STUBS } from './fixtures/angularStubs';

const two = { ...LF_STYLE, size: 2 };

describe('built-in pattern templates', async () => {
  const { templates, problems } = await builtinTemplates();

  it('are all valid', () => {
    expect(problems).toEqual([]);
    const ids = templates.map((t) => t.manifest.id);
    expect(ids.filter((id) => id.startsWith('csharp.'))).toHaveLength(22);
    expect(ids.filter((id) => id.startsWith('typescript.'))).toHaveLength(9);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('are described in the three languages, in a known category', () => {
    for (const { manifest } of templates) {
      expect(CATEGORIES).toContain(manifest.category);
      const texts = [
        manifest.title,
        manifest.description,
        ...manifest.parameters.flatMap((p) => [
          p.title,
          ...(p.description ? [p.description] : []),
          ...(p.options ?? []).map((o) => o.title),
        ]),
      ];
      for (const text of texts) {
        expect(typeof text, manifest.id).toBe('object');
        expect(Object.keys(text as object).sort(), manifest.id).toEqual(['en', 'fr', 'sr']);
      }
      expect(manifest.diagram, manifest.id).toBeTruthy();
    }
  });

  it('have a guide in the three languages, related to templates of their language', () => {
    const ids = new Set(templates.map((t) => t.manifest.id));
    for (const { manifest } of templates) {
      const guide = manifest.guide;
      expect(guide, manifest.id).toBeTruthy();
      if (!guide) continue;
      expect(guide.useWhen.length, manifest.id).toBeGreaterThanOrEqual(2);
      expect(guide.useWhen.length, manifest.id).toBeLessThanOrEqual(4);
      expect(guide.avoidWhen.length, manifest.id).toBeLessThanOrEqual(3);
      expect(guide.pitfalls?.length ?? 0, manifest.id).toBeLessThanOrEqual(3);
      const texts = [
        guide.intent,
        guide.example,
        ...guide.useWhen,
        ...guide.avoidWhen,
        ...(guide.pitfalls ?? []),
      ];
      for (const text of texts) {
        expect(typeof text, manifest.id).toBe('object');
        expect(Object.keys(text as object).sort(), manifest.id).toEqual(['en', 'fr', 'sr']);
        for (const value of Object.values(text as object))
          expect((value as string).length, `${manifest.id}: ${value}`).toBeLessThanOrEqual(300);
      }
      for (const id of guide.related ?? []) {
        expect(ids.has(id), `${manifest.id} → ${id}`).toBe(true);
        expect(id.split('.')[0], `${manifest.id} → ${id}`).toBe(manifest.language);
        expect(id, manifest.id).not.toBe(manifest.id);
      }
    }
  });

  it('generate C# in every context and variant', () => {
    for (const template of templates.filter((t) => t.manifest.language === 'csharp'))
      for (const context of csharpContexts('Contoso.Shop.Patterns'))
        for (const inputs of variants(template.manifest)) {
          const out = generate(template, inputs, context.values, () => LF_STYLE);
          expect(out.files.length, template.manifest.id).toBeGreaterThan(0);
          for (const file of out.files) {
            expect(file.path).toMatch(/^[\w./-]+\.cs$/);
            expect(file.text).not.toMatch(/\{\{|\}\}|\n\n\n|[ \t]+\n/);
            if (context.name === 'modern')
              expect(file.text, file.path).toContain('namespace Contoso.Shop.Patterns;');
            else expect(file.text, file.path).toMatch(/namespace Contoso\.Shop\.Patterns\n\{/);
            if (context.name === 'legacy')
              expect(file.text, file.path).not.toMatch(/\brecord\b|\w\?[ ;>,)\]]/);
          }
          for (const line of out.registration?.lines ?? [])
            expect(line).toMatch(/^services\.|^\/\//);
        }
  });

  it('write the indentation and line ends of the project', () => {
    const singleton = templates.find((t) => t.manifest.id === 'csharp.singleton')!;
    const [modern] = csharpContexts('App');
    const tabs = generate(singleton, { name: 'Clock' }, modern.values, () => ({
      indent: 'tab',
      size: 4,
      eol: '\r\n',
      finalNewline: true,
    }));
    expect(tabs.files[0].text).toContain('\r\n{\r\n\tprivate static readonly Lazy<Clock>');
    const [, legacy] = csharpContexts('App');
    const block = generate(singleton, { name: 'Clock' }, legacy.values, () => two);
    expect(block.files[0].text).toContain(
      'namespace App\n{\n  public sealed class Clock\n  {\n    private',
    );
  });

  // Type-checks every template with the TypeScript compiler API: slow on a loaded machine.
  it('generate TypeScript that type-checks, in plain and Angular workspaces', () => {
    const sources: Record<string, string> = { 'stubs.d.ts': ANGULAR_STUBS };
    for (const template of templates.filter((t) => t.manifest.language === 'typescript'))
      for (const context of typescriptContexts()) {
        if (template.manifest.framework === 'angular' && !context.angular) continue;
        const all = variants(template.manifest);
        // A variant that does not create a class uses the user's: the default variant's here.
        const defaults = generate(template, all[0], context.values, () => two).files;
        for (const [index, inputs] of all.entries()) {
          const out = generate(template, inputs, context.values, () => two);
          const dir = `${template.manifest.id}/${context.name}/${index}`;
          for (const file of [...defaults, ...out.files]) {
            expect(file.text).not.toMatch(/\n\n\n|[ \t]+\n/);
            sources[`${dir}/${file.path}`] = file.text;
          }
        }
      }
    const options: ts.CompilerOptions = {
      strict: true,
      noImplicitOverride: true,
      noImplicitReturns: true,
      noPropertyAccessFromIndexSignature: true,
      noUnusedLocals: true,
      experimentalDecorators: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      noEmit: true,
      types: [],
    };
    const host = ts.createCompilerHost(options);
    const read = host.readFile.bind(host);
    const exists = host.fileExists.bind(host);
    const key = (name: string) => name.replace(/^\/virtual\//, '');
    host.fileExists = (name) => key(name) in sources || exists(name);
    host.readFile = (name) => sources[key(name)] ?? read(name);
    const dirExists = host.directoryExists?.bind(host);
    host.directoryExists = (dir) =>
      (dir.startsWith('/virtual') &&
        Object.keys(sources).some((f) => `/virtual/${f}`.startsWith(`${dir}/`))) ||
      (dirExists?.(dir) ?? false);
    host.realpath = (path) => path;
    const getSource = host.getSourceFile.bind(host);
    host.getSourceFile = (name, version) =>
      key(name) in sources
        ? ts.createSourceFile(name, sources[key(name)], version)
        : getSource(name, version);
    host.getCurrentDirectory = () => '/virtual';
    const program = ts.createProgram(
      Object.keys(sources)
        .filter((f) => f.endsWith('.ts'))
        .map((f) => `/virtual/${f}`),
      options,
      host,
    );
    const diagnostics = ts.getPreEmitDiagnostics(program).map((d) => {
      const where = d.file
        ? `${key(d.file.fileName)}:${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}`
        : '';
      return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
    });
    expect(diagnostics).toEqual([]);
    // Every template was checked in several contexts.
    expect(Object.keys(sources).length).toBeGreaterThan(100);
  }, 60_000);
});

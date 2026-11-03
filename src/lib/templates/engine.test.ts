import { describe, expect, it } from 'vitest';
import { applyEdits } from '../rename';
import { angularFacts, csharpFacts, csharpVersion, typescriptValues } from './context';
import { configDirs, styleFor } from './editorconfig';
import { renderTemplate, testCondition, TemplateError } from './engine';
import { applyStyle, checkParameters, generate, wrapNamespace } from './generate';
import { ManifestError, validateManifest } from './manifest';
import { camel, identifierProblem, kebab, listItems, pascal, plural, snake } from './names';
import { registrationEdit, registrationSites, sitesIn } from './registration';
import { loadTemplates, memoryReader, mergeTemplates } from './registry';
import { LF_STYLE } from './testing';

describe('template engine', () => {
  it('fills placeholders with filters', () => {
    expect(renderTemplate('{{name}} {{name | camel}} {{name|kebab}}', { name: 'OrderLine' })).toBe(
      'OrderLine orderLine order-line',
    );
    expect(renderTemplate('{{list|first|arg}} {{list|last}}', { list: ['Event', 'Order'] })).toBe(
      '@event Order',
    );
    expect(renderTemplate('{{list}}', { list: ['A', 'B'] })).toBe('A, B');
  });

  it('evaluates conditions and lists, dropping lines of block tags', () => {
    const source = [
      'start',
      '{{#if records}}',
      'record',
      '{{#elif kind == "class"}}',
      'class',
      '{{else}}',
      'struct',
      '{{/if}}',
      '{{#each items}}',
      '- {{this}}{{#if @next}} then {{@next}}{{/if}}{{#if @last}}.{{/if}}',
      '{{/each}}',
      'end',
    ].join('\n');
    expect(renderTemplate(source, { records: false, kind: 'class', items: ['a', 'b'] })).toBe(
      'start\nclass\n- a then b\n- b.\nend',
    );
    expect(renderTemplate(source, { records: true, kind: '', items: [] })).toBe(
      'start\nrecord\nend',
    );
    expect(testCondition('a >= 17 && (b || !c)', { a: 18, b: false, c: false })).toBe(true);
    expect(testCondition('a != "x"', { a: 'x' })).toBe(false);
  });

  it('writes nullable marks, comments and escaped braces', () => {
    expect(renderTemplate('string{{?}} x = default{{!}};{{-- note --}}', { nullable: true })).toBe(
      'string? x = default!;',
    );
    expect(renderTemplate('string{{?}}', { nullable: false })).toBe('string');
    expect(renderTemplate('<li>\\{{ item.label }}</li>', {})).toBe('<li>{{ item.label }}</li>');
  });

  it('reports mistakes with their line', () => {
    expect(() => renderTemplate('a\n{{missing}}', {})).toThrow(/unknown name "missing" \(line 2\)/);
    expect(() => renderTemplate('{{#if a}}\nx', { a: true })).toThrow(TemplateError);
    expect(() => renderTemplate('{{a|nope}}', { a: '' })).toThrow(/unknown filter/);
    expect(() => renderTemplate('{{/each}}', {})).toThrow(/unexpected/);
    expect(() => renderTemplate('{{#if a}}{{else}}{{else}}{{/if}}', { a: 1 })).toThrow(/outside/);
    expect(() => renderTemplate('{{this}}', {})).toThrow(/outside of an "#each"/);
  });
});

describe('names', () => {
  it('converts between forms', () => {
    expect(pascal('order-line item')).toBe('OrderLineItem');
    expect(camel('HTTPClient')).toBe('httpClient');
    expect(kebab('OrderLine')).toBe('order-line');
    expect(snake('IOStream')).toBe('io_stream');
    expect(plural('Category')).toBe('Categories');
    expect(plural('Box')).toBe('Boxes');
    expect(plural('Order')).toBe('Orders');
    expect(listItems('Card, PayPal;\nInvoice,')).toEqual(['Card', 'PayPal', 'Invoice']);
    expect(identifierProblem('Order')).toBeNull();
    expect(identifierProblem('2Order')).toBe('invalid');
    expect(identifierProblem('class')).toBe('reserved');
    expect(identifierProblem(' ')).toBe('empty');
  });
});

describe('.editorconfig', () => {
  const files = [
    {
      dir: '',
      text: 'root = true\n[*]\nindent_style = space\nindent_size = 4\n[*.{ts,json}]\nindent_size = 2\n',
    },
    { dir: 'src/Api', text: '[*.cs]\nindent_style = tab\nend_of_line = crlf\n' },
    { dir: 'src', text: 'root = true\n[*.cs]\nindent_size = 3\n' },
  ];
  it('applies the nearest files, up to a root', () => {
    expect(styleFor(files, 'src/Api/Orders/Order.cs', LF_STYLE)).toEqual({
      indent: 'tab',
      size: 3,
      eol: '\r\n',
      finalNewline: true,
    });
    expect(styleFor(files, 'web/app.ts', LF_STYLE).size).toBe(2);
    expect(styleFor(files, 'src/app.ts', LF_STYLE).size).toBe(4);
    expect(configDirs('src/Api/Orders')).toEqual(['src/Api/Orders', 'src/Api', 'src', '']);
  });
});

describe('project facts', () => {
  it('reads the C# version, nullable and namespace of a project', () => {
    expect(csharpVersion(undefined, ['net8.0'])).toBe(12);
    expect(csharpVersion('10', ['net48'])).toBe(10);
    expect(csharpVersion(undefined, ['net48'])).toBe(7.3);
    expect(csharpVersion('latest', [])).toBe(14);
    expect(csharpVersion('latest', ['net9.0'])).toBe(13);
    const facts = csharpFacts(
      { path: 'src/Shop/Shop.csproj', folders: 'Orders/V2' },
      {
        path: 'src/Shop/Shop.csproj',
        targetFrameworks: ['net6.0'],
        rootNamespace: 'Contoso.Shop',
        nullable: 'enable',
        packageReferences: [],
        projectReferences: [],
        imports: [],
        durationMs: 0,
        cached: false,
      },
      'src/Shop/Orders/V2',
    );
    expect(facts).toMatchObject({
      namespace: 'Contoso.Shop.Orders.V2',
      fileScoped: true,
      nullable: true,
      langVersion: 10,
      recordsAllowed: true,
    });
    expect(csharpFacts(undefined, undefined, '@ui/Lib/Core').namespace).toBe('Lib.Core');
  });

  it('reads the Angular conventions of a workspace', () => {
    const angularJson = JSON.stringify({
      projects: {
        shop: {
          root: '',
          prefix: 'shop',
          architect: { build: { options: { styles: ['src/styles.scss'] } } },
        },
      },
    });
    const pkg = (v: string) => JSON.stringify({ dependencies: { '@angular/core': v } });
    const v20 = angularFacts({ angularJson, packageJson: pkg('^20.3.0'), dir: 'src/app' });
    expect(v20).toEqual({
      version: 20,
      standalone: true,
      suffixes: false,
      prefix: 'shop',
      style: 'scss',
    });
    // An existing `.component.ts` keeps the suffixes of the workspace.
    expect(
      angularFacts({ angularJson, packageJson: pkg('^20.0.0'), existing: ['orders.component.ts'] })
        .suffixes,
    ).toBe(true);
    const v16 = angularFacts({ packageJson: pkg('~16.2.0') });
    expect(v16).toMatchObject({ version: 16, standalone: false, suffixes: true, prefix: 'app' });
    const values = typescriptValues(angularFacts({ packageJson: pkg('^18.0.0') }));
    expect(values).toMatchObject({
      standaloneProperty: 'standalone: true,',
      signals: true,
      componentSuffix: '.component',
      serviceType: 'Service',
    });
    expect(typescriptValues(v20).standaloneProperty).toBe('');
  });
});

describe('generation', () => {
  it('wraps C# in its namespace and writes the style', () => {
    const text = 'using System;\n\npublic class A\n{\n    int x;\n}\n';
    expect(wrapNamespace(text, 'App.Orders', true, 4)).toBe(
      'using System;\n\nnamespace App.Orders;\n\npublic class A\n{\n    int x;\n}\n',
    );
    expect(wrapNamespace(text, 'App', false, 4)).toBe(
      'using System;\n\nnamespace App\n{\n    public class A\n    {\n        int x;\n    }\n}\n',
    );
    expect(applyStyle('a {\n\n    b;  \n\n\n    c;\n\n}', 4, { ...LF_STYLE, indent: 'tab' })).toBe(
      'a {\n\tb;\n\n\tc;\n}\n',
    );
  });

  it('checks the parameters', () => {
    const manifest = validateManifest(
      {
        format: 1,
        id: 't.x',
        language: 'csharp',
        category: 'creational',
        title: 'X',
        description: 'X',
        parameters: [
          { id: 'name', type: 'identifier', title: 'Name' },
          { id: 'items', type: 'list', title: 'Items', min: 2 },
          { id: 'extra', type: 'text', title: 'Extra', when: 'name == "Show"' },
        ],
        files: [{ path: '{{name}}.cs', template: 'a.tpl' }],
      },
      ['a.tpl'],
    );
    expect(checkParameters(manifest, { name: 'class', items: 'A' }, {})).toEqual([
      { id: 'name', problem: 'reserved' },
      { id: 'items', problem: 'tooFew' },
    ]);
    expect(checkParameters(manifest, { name: 'Show', items: 'A, A', extra: '' }, {})).toEqual([
      { id: 'items', problem: 'duplicate' },
      { id: 'extra', problem: 'empty' },
    ]);
    const out = generate(
      { manifest, files: { 'a.tpl': 'public class {{name}} { }' } },
      { name: 'Order', items: 'A, B' },
      { namespace: 'App', fileScoped: true, nullable: true },
      () => LF_STYLE,
    );
    expect(out.files).toEqual([
      { path: 'Order.cs', text: 'namespace App;\n\npublic class Order { }\n' },
    ]);
  });

  it('refuses invalid manifests with the field', () => {
    const base = {
      format: 1,
      id: 't.x',
      language: 'csharp',
      category: 'creational',
      title: 'X',
      description: 'X',
      parameters: [],
      files: [{ path: 'a.cs', template: 'a.tpl' }],
    };
    const error = (json: object, files = ['a.tpl']) => {
      try {
        validateManifest(json, files);
        return null;
      } catch (e) {
        return e instanceof ManifestError ? e.field : String(e);
      }
    };
    expect(error(base)).toBeNull();
    expect(error({ ...base, extra: 1 })).toBe('extra');
    expect(error(base, [])).toBe('files.0.template');
    expect(error({ ...base, files: [{ path: '../a.cs', template: 'a.tpl' }] })).toBe(
      'files.0.path',
    );
    expect(error({ ...base, parameters: [{ id: 'namespace', type: 'text', title: 'N' }] })).toBe(
      'parameters.namespace.id',
    );
    expect(error({ ...base, files: [{ path: 'a.cs', template: 'a.tpl', when: 'nope' }] })).toBe(
      'files.0.when',
    );
    expect(error({ ...base, category: 'other' })).toBe('category');
  });
});

describe('registration', () => {
  const extension = `using Microsoft.Extensions.DependencyInjection;

namespace Contoso.Shop.Domain;

public static class DomainServices
{
    public static IServiceCollection AddDomain(this IServiceCollection services)
    {
        services.AddScoped<IClock, Clock>(); // "}" in a comment
        return services;
    }
}
`;
  const program = `using Contoso.Shop.Domain;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.AllowAnyOrigin()));

var app = builder.Build();
`;

  it('finds extension methods first, then Program.cs, in the project first', () => {
    const sites = registrationSites(
      [
        { path: 'src/Api/Program.cs', text: program },
        { path: 'src/Domain/DomainServices.cs', text: extension },
      ],
      'src/Domain',
    );
    expect(sites.map((s) => [s.path, s.kind, s.name, s.receiver, s.line])).toEqual([
      ['src/Domain/DomainServices.cs', 'extension', 'AddDomain', 'services', 9],
      ['src/Api/Program.cs', 'program', 'Program', 'builder.Services', 7],
    ]);
    expect(sitesIn('a.cs', 'class A { }')).toEqual([]);
  });

  it('adds the lines and the missing usings', () => {
    const [site] = sitesIn('Program.cs', program);
    const edit = registrationEdit(
      program,
      site,
      ['builder.Services.AddScoped<IPaymentStrategy, CardPaymentStrategy>();'],
      ['Contoso.Shop.Domain.Payments', 'Contoso.Shop.Domain'],
    );
    expect(applyEdits(program, edit.edits)).toBe(`using Contoso.Shop.Domain;
using Contoso.Shop.Domain.Payments;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.AllowAnyOrigin()));
builder.Services.AddScoped<IPaymentStrategy, CardPaymentStrategy>();

var app = builder.Build();
`);
    expect(edit.preview.filter((l) => l.added).map((l) => l.line)).toEqual([2, 9]);
    // Its own namespace and its parents need no `using`.
    const [method] = sitesIn('D.cs', extension);
    const inside = registrationEdit(extension, method, ['services.AddX();'], ['Contoso.Shop']);
    expect(applyEdits(extension, inside.edits)).toContain(
      '(); // "}" in a comment\n        services.AddX();\n        return services;',
    );
    expect(inside.edits).toHaveLength(1);
  });
});

describe('registry', () => {
  const manifest = (id: string) =>
    JSON.stringify({
      format: 1,
      id,
      language: 'typescript',
      category: 'structural',
      title: '%title%',
      description: 'D',
      parameters: [],
      files: [{ path: 'a.ts', template: 'a.ts.tpl' }],
    });

  it('loads folders, reports broken ones and lets later sources override', async () => {
    const reader = memoryReader({
      'tpl/one/template.json': manifest('ts.one'),
      'tpl/one/a.ts.tpl': 'export const a = 1;\n',
      'tpl/broken/template.json': '{ nope',
      'tpl/empty/readme.md': '',
    });
    const { templates, problems } = await loadTemplates(reader, 'tpl', 'workspace');
    expect(templates.map((t) => [t.manifest.id, t.origin, t.files['a.ts.tpl']])).toEqual([
      ['ts.one', 'tpl/one', 'export const a = 1;\n'],
    ]);
    expect(problems.map((p) => p.origin)).toEqual(['tpl/broken', 'tpl/empty']);
    const merged = mergeTemplates(
      [{ ...templates[0], source: 'builtin' }],
      [{ ...templates[0], source: 'workspace' }],
    );
    expect(merged.map((t) => t.source)).toEqual(['workspace']);
  });
});

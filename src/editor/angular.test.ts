import { describe, expect, it } from 'vitest';
import { demoAngularForTests } from '../lib/backend/demoAngular';
import { UI_CONTENTS } from '../lib/backend/demoUiFiles';
import {
  angularRole,
  COMPANION_ITEM,
  foldersOf,
  inDecorator,
  isAngularFolder,
  markCompanion,
  mergeAnswers,
  routeFor,
  unmarked,
  withoutDuplicates,
} from './angular';

const range = (sl: number, sc: number, el = sl, ec = sc) => ({
  start: { line: sl, character: sc },
  end: { line: el, character: ec },
});

const COMPONENT = `import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  template: \`<h1 (click)="go()">{{ title() }}</h1>\`, // a ) in a comment
  styles: [':host { color: red; }'],
})
export class App {
  title() { return 'x'; }
}
`;

describe('Angular activation', () => {
  it('knows the roles of the languages', () => {
    expect(angularRole('angular-html')).toBe('template');
    expect(angularRole('html')).toBe('template');
    expect(angularRole('angular-ts')).toBe('component');
    expect(angularRole('typescript')).toBe('component');
    expect(angularRole('typescriptreact')).toBeNull();
    expect(angularRole('css')).toBeNull();
  });

  it('recognises the root of an Angular project', async () => {
    const never = () => Promise.reject(new Error('not read'));
    expect(await isAngularFolder(['angular.json', 'package.json'], never)).toBe(true);
    expect(await isAngularFolder(['package.json'], never)).toBe(false);
    const nx = (executor: string) => async () =>
      JSON.stringify({ targets: { build: { executor } } });
    expect(await isAngularFolder(['project.json'], nx('@nx/angular:application'))).toBe(true);
    expect(await isAngularFolder(['project.json'], nx('@angular/build:application'))).toBe(true);
    expect(await isAngularFolder(['project.json'], nx('@nx/node:build'))).toBe(false);
    expect(await isAngularFolder(['project.json'], never)).toBe(false);
  });

  it('walks up the folders of a document to its root', () => {
    expect(foldersOf('src/app/app.html')).toEqual(['src/app', 'src', '']);
    expect(foldersOf('angular.json')).toEqual(['']);
  });
});

describe('Angular routing on a component', () => {
  const offsetOf = (text: string) => (p: { line: number; character: number }) =>
    text.split('\n').slice(0, p.line).join('\n').length + (p.line ? 1 : 0) + p.character;
  const at = (needle: string, delta = 0) => {
    const offset = COMPONENT.indexOf(needle) + delta;
    const before = COMPONENT.slice(0, offset);
    return {
      line: before.split('\n').length - 1,
      character: offset - before.lastIndexOf('\n') - 1,
    };
  };
  const route = (method: string, params: Record<string, unknown>) =>
    routeFor(method, params, () => COMPONENT, offsetOf(COMPONENT), ['.', '"', "'", '/', '@', '<']);

  it('finds the decorators', () => {
    expect(inDecorator(COMPONENT, COMPONENT.indexOf('title()'))).toBe(true);
    // Past the `)` of the comment and the strings: still inside.
    expect(inDecorator(COMPONENT, COMPONENT.indexOf("':host"))).toBe(true);
    expect(inDecorator(COMPONENT, COMPONENT.indexOf('export class'))).toBe(false);
    expect(inDecorator(COMPONENT, 3)).toBe(false);
    // Being typed: unclosed, inside to the end.
    expect(inDecorator('@Component({ template: `{{ a', 26)).toBe(true);
  });

  it('asks both servers in the decorator, TypeScript alone elsewhere', () => {
    const inTemplate = { position: at('title()', 2), context: { triggerKind: 1 } };
    expect(route('textDocument/completion', inTemplate)).toBe('both');
    expect(route('textDocument/hover', { position: at('title()') })).toBe('both');
    expect(route('textDocument/completion', { position: at("return 'x'") })).toBe('primary');
    expect(route('textDocument/documentSymbol', {})).toBe('primary');
    expect(route('textDocument/semanticTokens/full', {})).toBe('primary');
    // Template usages of a property, wherever the cursor is.
    expect(route('textDocument/references', { position: at('title() {') })).toBe('both');
    expect(route('textDocument/rename', { position: at('title() {') })).toBe('both');
    // A character only Angular knows.
    const paren = { position: at('go()', 3), context: { triggerKind: 2, triggerCharacter: '(' } };
    expect(route('textDocument/completion', paren)).toBe('companion');
    // Resolution goes back to the server of the item.
    expect(route('completionItem/resolve', { label: 'x', [COMPANION_ITEM]: true })).toBe(
      'companion',
    );
    expect(route('completionItem/resolve', { label: 'x' })).toBe('primary');
    expect(unmarked({ label: 'x', [COMPANION_ITEM]: true })).toEqual({ label: 'x' });
  });
});

describe('Angular merging', () => {
  it('joins completion lists, each item once, the companion items marked', () => {
    const angular = markCompanion('textDocument/completion', {
      isIncomplete: false,
      itemDefaults: { editRange: range(0, 4, 0, 6) },
      items: [
        { label: 'title', kind: 2 },
        { label: 'toString', kind: 2 },
      ],
    });
    const merged = mergeAnswers(
      'textDocument/completion',
      [{ label: 'toString', kind: 2 }],
      angular,
    ) as { items: Record<string, unknown>[] };
    expect(merged.items.map((i) => i.label)).toEqual(['toString', 'title']);
    // The list's default range became the item's own (the lists are joined).
    expect(merged.items[1]).toMatchObject({
      [COMPANION_ITEM]: true,
      textEdit: { range: range(0, 4, 0, 6), newText: 'title' },
    });
    expect(mergeAnswers('textDocument/completion', null, angular)).toBe(angular);
    expect(mergeAnswers('textDocument/completion', { items: [] }, null)).toEqual({ items: [] });
  });

  it('joins places and rename edits without duplicates', () => {
    const ts = [{ uri: 'file:///w/app.ts', range: range(8, 2, 8, 7) }];
    const ng = [
      { uri: 'file:///w/app.ts', range: range(8, 2, 8, 7) },
      { uri: 'file:///w/app.html', range: range(0, 13, 0, 18) },
    ];
    expect(mergeAnswers('textDocument/references', ts, ng)).toEqual(ng);
    const edit = (uri: string, ...edits: ReturnType<typeof range>[]) => ({
      documentChanges: [
        {
          textDocument: { uri, version: null },
          edits: edits.map((r) => ({ range: r, newText: 'person' })),
        },
      ],
    });
    const merged = mergeAnswers(
      'textDocument/rename',
      edit('file:///w/app.ts', range(8, 2, 8, 6)),
      {
        documentChanges: [
          ...edit('file:///w/app.ts', range(8, 2, 8, 6)).documentChanges,
          ...edit('file:///w/app.html', range(0, 13, 0, 17)).documentChanges,
        ],
      },
    ) as { documentChanges: { edits: unknown[] }[] };
    expect(merged.documentChanges).toHaveLength(2);
    expect(merged.documentChanges[0].edits).toHaveLength(1);
    // A first answer wins where nothing can be joined.
    expect(
      mergeAnswers('textDocument/signatureHelp', { signatures: [1] }, { signatures: [2] }),
    ).toEqual({
      signatures: [1],
    });
  });

  it('joins hovers and keeps a diagnostic once', () => {
    const hover = mergeAnswers(
      'textDocument/hover',
      { contents: { kind: 'markdown', value: 'a' } },
      { contents: [{ language: 'typescript', value: 'b' }, ''] },
    );
    expect(hover).toEqual({
      contents: [
        { kind: 'markdown', value: 'a' },
        { language: 'typescript', value: 'b' },
      ],
    });
    const ts = [{ range: range(1, 2, 1, 5), message: 'Cannot find name.' }];
    const ng = [
      { range: range(1, 2, 1, 5), message: 'Cannot find name.' },
      { range: range(3, 0, 3, 4), message: "Property 'x' does not exist." },
    ];
    expect(withoutDuplicates(ng, ts)).toEqual([ng[1]]);
    expect(withoutDuplicates(ng, [])).toBe(ng);
  });
});

describe('Simulated Angular server (demo)', () => {
  const { componentOf, diagnostics, completion } = demoAngularForTests;
  const component = componentOf(UI_CONTENTS['src/app/products/product-list.component.ts']);
  const template = UI_CONTENTS['src/app/products/product-list.component.html'];

  it('reads the members of a component', () => {
    expect(component.name).toBe('ProductListComponent');
    expect(component.members.map((m) => [m.name, m.private])).toEqual([
      ['products', true],
      ['items', false],
      ['lowStock', false],
      ['isLow', false],
      ['restock', false],
    ]);
  });

  it('reports nothing on the demo templates, and unknown names and pipes', () => {
    expect(diagnostics(template, component)).toEqual([]);
    const app = componentOf(UI_CONTENTS['src/app/app.component.ts']);
    expect(diagnostics(UI_CONTENTS['src/app/app.component.html'], app)).toEqual([]);
    const wrong = diagnostics('<p>{{ total | euro }} {{ products }}</p>', component) as {
      message: string;
    }[];
    expect(wrong.map((d) => d.message)).toEqual([
      "No pipe found with name 'euro'.",
      "Property 'total' does not exist on type 'ProductListComponent'.",
      "Property 'products' is private and only accessible within class 'ProductListComponent'.",
    ]);
  });

  it('completes members, variables, fields and pipes', () => {
    const labels = (text: string) =>
      (completion(text, text.length, component)?.items ?? []).map((i) => i.label);
    expect(labels('<p>{{ ')).toEqual(['items', 'lowStock', 'isLow', 'restock']);
    expect(labels('@for (p of items(); track p.id) { {{ p.')).toEqual([
      'id',
      'name',
      'price',
      'stock',
    ]);
    expect(labels('{{ 3 | cu')).toContain('currency');
    expect(labels('<p>Text ')).toEqual([]);
  });
});

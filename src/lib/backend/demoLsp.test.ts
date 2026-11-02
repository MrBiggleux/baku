import { describe, expect, it } from 'vitest';
import type { LspEvent } from '../types';
import {
  applyChanges,
  demoDiagnostics,
  demoLsp,
  demoSemanticTokens,
  demoSymbols,
  offsetAt,
  positionAt,
} from './demoLsp';
import { DEMO_CONTENTS } from './demoFiles';
import { TS_LEGEND, tsCompletion, tsSemanticTokens, tsSymbols } from './demoTypescript';

const ROOT = '/demo/contoso-shop';
const CONTROLLER = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';

describe('demo language server', () => {
  it('maps positions and applies incremental changes', () => {
    const text = 'ab\ncd\n';
    expect(offsetAt(text, { line: 1, character: 1 })).toBe(4);
    expect(positionAt(text, 4)).toEqual({ line: 1, character: 1 });
    expect(
      applyChanges(text, [
        { startLine: 1, startCharacter: 0, endLine: 1, endCharacter: 2, text: 'xy' },
        { startLine: 0, startCharacter: 1, endLine: 0, endCharacter: 1, text: '-' },
      ]),
    ).toBe('a-b\nxy\n');
  });

  it('finds the simulated diagnostics, symbols and tokens of the demo controller', () => {
    const text = DEMO_CONTENTS[ROOT][CONTROLLER];
    expect(demoDiagnostics(text)).toEqual([
      expect.objectContaining({ code: 'CA1848', severity: 2 }),
    ]);
    expect(demoDiagnostics('int x = "oops";')).toEqual([
      expect.objectContaining({ code: 'CS0029', severity: 1 }),
    ]);
    const symbols = demoSymbols(text);
    expect(symbols[0]).toMatchObject({ name: 'OrdersController', kind: 5 });
    expect(symbols[0].children.map((c) => (c as { name: string }).name)).toEqual([
      'List',
      'Get',
      'Create',
      'Cancel',
    ]);
    const tokens = demoSemanticTokens(text);
    expect(tokens.length % 5).toBe(0);
    expect(tokens.length).toBeGreaterThan(50);
  });

  it('starts, answers and reports diagnostics', async () => {
    const events: LspEvent[] = [];
    const stop = demoLsp.listen((e) => events.push(e));
    const text = DEMO_CONTENTS[ROOT][CONTROLLER];
    await demoLsp.open('t1', 'csharp', ROOT, CONTROLLER, text);
    expect(events.some((e) => e.kind === 'state' && e.state === 'ready')).toBe(true);
    expect(demoLsp.capabilities('t1', 'csharp')).not.toBeNull();

    // Completion of `orders.` members.
    const line = text.split('\n').findIndex((l) => l.includes('await orders.ListAsync'));
    const character = text.split('\n')[line].indexOf('orders.') + 'orders.'.length;
    const completion = (await demoLsp.request(
      't1',
      'csharp',
      CONTROLLER,
      'textDocument/completion',
      {
        position: { line, character },
      },
    )) as { items: { label: string }[] };
    expect(completion.items.map((i) => i.label)).toContain('FindAsync');
    const resolved = (await demoLsp.request('t1', 'csharp', CONTROLLER, 'completionItem/resolve', {
      ...completion.items.find((i) => i.label === 'FindAsync'),
    })) as { detail: string; documentation: { value: string } };
    expect(resolved.detail).toContain('IOrderRepository.FindAsync');
    expect(resolved.documentation.value).toContain('lines');

    // Definition of IOrderRepository in another demo file, with its relative path.
    const declaration = text.split('\n').findIndex((l) => l.includes('IOrderRepository orders'));
    const definition = (await demoLsp.request(
      't1',
      'csharp',
      CONTROLLER,
      'textDocument/definition',
      {
        position: {
          line: declaration,
          character: text.split('\n')[declaration].indexOf('IOrderRepository') + 2,
        },
      },
    )) as { path: string }[];
    expect(definition[0].path).toBe('src/Contoso.Shop.Domain/Orders/IOrderRepository.cs');

    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(events.some((e) => e.kind === 'diagnostics' && e.path === CONTROLLER)).toBe(true);
    stop();
    await demoLsp.stop('t1');
  });

  it('simulates the TypeScript server of an attached folder', async () => {
    const root = '/demo/contoso-ui';
    const path = 'src/app/products/product-list.component.ts';
    const text = DEMO_CONTENTS[root][path];
    const events: LspEvent[] = [];
    const stop = demoLsp.listen((e) => events.push(e));
    await demoLsp.open('t2', 'typescript@ui', root, path, text);
    expect(
      events.some(
        (e) => e.kind === 'state' && e.language === 'typescript@ui' && e.state === 'ready',
      ),
    ).toBe(true);
    const caps = demoLsp.capabilities('t2', 'typescript@ui') as {
      semanticTokensProvider: { legend: unknown };
    };
    expect(caps.semanticTokensProvider.legend).toBe(TS_LEGEND);

    // `this.items().`: the members of an array of products.
    const lines = text.split('\n');
    const line = lines.findIndex((l) => l.includes('this.products.updateStock'));
    const character = lines[line].indexOf('this.products.') + 'this.products.'.length;
    const completion = (await demoLsp.request(
      't2',
      'typescript@ui',
      path,
      'textDocument/completion',
      {
        position: { line, character },
      },
    )) as { items: { label: string }[] };
    expect(completion.items.map((i) => i.label)).toEqual(['list', 'updateStock']);
    expect(tsCompletion('this.items().', 13).items.map((i) => i.label)).toContain('filter');
    expect(tsCompletion(text, text.indexOf('this.products') + 5).items.map((i) => i.label)).toEqual(
      ['isLow', 'items', 'lowStock', 'products', 'restock'],
    );

    // Definition of `Product` in its own file, relative to the folder.
    const use = lines.findIndex((l) => l.includes('isLow(product: Product)'));
    const definition = (await demoLsp.request(
      't2',
      'typescript@ui',
      path,
      'textDocument/definition',
      {
        position: { line: use, character: lines[use].lastIndexOf('Product') + 1 },
      },
    )) as { path: string }[];
    expect(definition[0].path).toBe('src/app/products/product.ts');
    stop();
    await demoLsp.stop('t2');
  });

  it('colours TypeScript like typescript-language-server', () => {
    const text = DEMO_CONTENTS['/demo/contoso-ui']['src/app/products/product-list.component.ts'];
    const tokens = tsSemanticTokens(text);
    expect(tokens.length % 5).toBe(0);
    // Decode: word → [type, modifiers].
    const lines = text.split('\n');
    const found = new Map<string, [string, number]>();
    let line = 0;
    let start = 0;
    for (let i = 0; i < tokens.length; i += 5) {
      line += tokens[i];
      start = tokens[i] ? tokens[i + 1] : start + tokens[i + 1];
      const word = lines[line].slice(start, start + tokens[i + 2]);
      if (!found.has(word)) found.set(word, [TS_LEGEND.tokenTypes[tokens[i + 3]], tokens[i + 4]]);
    }
    const DECLARATION = 1;
    const READONLY = 8;
    expect(found.get('ProductListComponent')).toEqual(['class', DECLARATION]);
    expect(found.get('Product')).toEqual(['interface', 0]);
    expect(found.get('inject')).toEqual(['function', 0]);
    expect(found.get('Component')).toEqual(['function', 0]);
    expect(found.get('products')).toEqual(['property', DECLARATION | READONLY]);
    expect(found.get('lowStock')).toEqual(['property', DECLARATION | READONLY]);
    expect(found.get('isLow')).toEqual(['member', DECLARATION]);
    expect(found.get('product')).toEqual(['parameter', DECLARATION]);
    expect(found.get('stock')).toEqual(['property', 0]);
    // Classes and their members in the outline.
    const symbols = tsSymbols(text);
    expect(symbols[0]).toMatchObject({ name: 'ProductListComponent', kind: 5 });
    expect(symbols[0].children.map((c) => (c as { name: string }).name)).toEqual([
      'products',
      'items',
      'lowStock',
      'isLow',
      'restock',
    ]);
  });
});

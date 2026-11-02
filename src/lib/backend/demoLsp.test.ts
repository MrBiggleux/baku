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
    const completion = (await demoLsp.request('t1', CONTROLLER, 'textDocument/completion', {
      position: { line, character },
    })) as { items: { label: string }[] };
    expect(completion.items.map((i) => i.label)).toContain('FindAsync');
    const resolved = (await demoLsp.request('t1', CONTROLLER, 'completionItem/resolve', {
      ...completion.items.find((i) => i.label === 'FindAsync'),
    })) as { detail: string; documentation: { value: string } };
    expect(resolved.detail).toContain('IOrderRepository.FindAsync');
    expect(resolved.documentation.value).toContain('lines');

    // Definition of IOrderRepository in another demo file, with its relative path.
    const declaration = text.split('\n').findIndex((l) => l.includes('IOrderRepository orders'));
    const definition = (await demoLsp.request('t1', CONTROLLER, 'textDocument/definition', {
      position: {
        line: declaration,
        character: text.split('\n')[declaration].indexOf('IOrderRepository') + 2,
      },
    })) as { path: string }[];
    expect(definition[0].path).toBe('src/Contoso.Shop.Domain/Orders/IOrderRepository.cs');

    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(events.some((e) => e.kind === 'diagnostics' && e.path === CONTROLLER)).toBe(true);
    stop();
    await demoLsp.stop('t1');
  });
});

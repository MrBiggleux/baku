import { describe, expect, it } from 'vitest';
import { demoInlayHints } from '../lib/backend/demoInlayHints';
import { toInlayHints } from './lspConvert';

describe('toInlayHints', () => {
  it('converts the hints of Roslyn and TypeScript', () => {
    expect(
      toInlayHints([
        { position: { line: 3, character: 12 }, label: 'quantity:', kind: 2, paddingRight: true },
        {
          position: { line: 5, character: 9 },
          label: [
            { value: ': ' },
            { value: 'Order', tooltip: { kind: 'markdown', value: 'class Order' } },
          ],
          kind: 1,
          tooltip: 'Inferred type',
        },
        { position: { line: 1, character: 0 }, label: [] },
        { label: 'no position' },
      ]),
    ).toEqual([
      {
        label: 'quantity:',
        position: { lineNumber: 4, column: 13 },
        kind: 2,
        paddingRight: true,
      },
      {
        label: [{ label: ': ' }, { label: 'Order', tooltip: 'class Order' }],
        position: { lineNumber: 6, column: 10 },
        kind: 1,
        tooltip: 'Inferred type',
      },
    ]);
    expect(toInlayHints(null)).toEqual([]);
  });
});

describe('demoInlayHints', () => {
  const text = [
    'public class Cart',
    '{',
    '    public decimal Total(decimal rate, bool rounded) => 0m;',
    '    public void Fill()',
    '    {',
    '        var count = 3;',
    '        var label = "cart";',
    '        var cart = new Cart();',
    '        var total = Total(0.2m, true);',
    '        Total(rate, false);',
    '    }',
    '}',
  ].join('\n');

  it('gives the types of literal vars and the names of literal arguments', () => {
    expect(
      demoInlayHints(text).map((h) => `${h.position.line}:${h.position.character} ${h.label}`),
    ).toEqual(['5:17 : int', '6:17 : string', '8:26 rate:', '8:32 rounded:', '9:20 rounded:']);
  });

  it('keeps the hints of the range asked', () => {
    const from = text.indexOf('var total');
    expect(demoInlayHints(text, from, from + 40).map((h) => h.label)).toEqual([
      'rate:',
      'rounded:',
    ]);
  });
});

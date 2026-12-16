import { describe, expect, it } from 'vitest';
import {
  completionItems,
  nest,
  outlineOf,
  toCompletionItem,
  toMarkdown,
  toMarker,
  toPlaces,
  toSignatureHelp,
  toSymbols,
  symbolLinesAt,
  toTextChanges,
} from './lspConvert';
import { TOKEN_STYLES } from './scopes';
import { applyTokenEdits, BAKU_LEGEND, legendMap, mapTokens } from './semantic';

const range = (sl: number, sc: number, el: number, ec: number) => ({
  start: { line: sl, character: sc },
  end: { line: el, character: ec },
});

describe('LSP → Monaco conversions', () => {
  it('sends the changes of an edit from the end of the text', () => {
    const changes = toTextChanges([
      {
        range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
        rangeOffset: 0,
        text: 'a',
      },
      {
        range: { startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 7 },
        rangeOffset: 30,
        text: '',
      },
    ]);
    expect(changes).toEqual([
      { startLine: 2, startCharacter: 4, endLine: 2, endCharacter: 6, text: '' },
      { startLine: 0, startCharacter: 0, endLine: 0, endCharacter: 0, text: 'a' },
    ]);
  });

  it('converts completion items', () => {
    const word = { startLineNumber: 1, startColumn: 5, endLineNumber: 1, endColumn: 5 };
    const item = toCompletionItem(
      {
        label: 'WriteLine',
        kind: 2,
        textEdit: { range: range(0, 8, 0, 10), newText: 'WriteLine($0)' },
        insertTextFormat: 2,
        documentation: { kind: 'markdown', value: 'Writes a line.' },
        tags: [1],
      },
      word,
    );
    expect(item).toMatchObject({
      label: 'WriteLine',
      kind: 0, // Monaco Method
      insertText: 'WriteLine($0)',
      insertTextRules: 4,
      range: { startLineNumber: 1, startColumn: 9, endLineNumber: 1, endColumn: 11 },
      documentation: { value: 'Writes a line.' },
      tags: [1],
    });
    expect(toCompletionItem({ label: 'var', kind: 14 }, word)).toMatchObject({
      kind: 17,
      insertText: 'var',
      range: word,
    });
    expect(completionItems(null)).toEqual({ items: [], incomplete: false });
    expect(completionItems({ isIncomplete: true, items: [{ label: 'x' }] }).incomplete).toBe(true);
    expect(completionItems([{ label: 'x' }]).items).toHaveLength(1);
  });

  it('converts hovers, escaping plain text', () => {
    expect(toMarkdown({ kind: 'markdown', value: '**x**' })).toEqual([{ value: '**x**' }]);
    expect(toMarkdown({ kind: 'plaintext', value: 'a*b' })).toEqual([{ value: 'a\\*b' }]);
    expect(toMarkdown(['x', { language: 'csharp', value: 'int x' }])).toEqual([
      { value: 'x' },
      { value: '```csharp\nint x\n```' },
    ]);
    expect(toMarkdown(null)).toEqual([]);
  });

  it('converts locations and links, with their relative paths', () => {
    expect(
      toPlaces([
        { uri: 'file:///w/a.cs', path: 'a.cs', range: range(1, 2, 1, 5) },
        {
          targetUri: 'file:///w/b.cs',
          targetPath: 'b.cs',
          targetRange: range(0, 0, 9, 0),
          targetSelectionRange: range(3, 4, 3, 9),
        },
        { uri: 'csharp:/metadata/x.cs', range: range(0, 0, 0, 0) },
      ]),
    ).toEqual([
      {
        path: 'a.cs',
        range: { startLineNumber: 2, startColumn: 3, endLineNumber: 2, endColumn: 6 },
      },
      {
        path: 'b.cs',
        range: { startLineNumber: 4, startColumn: 5, endLineNumber: 4, endColumn: 10 },
        origin: undefined,
      },
    ]);
  });

  it('converts signatures, symbols and diagnostics', () => {
    expect(
      toSignatureHelp({
        signatures: [
          { label: 'f(int a, int b)', parameters: [{ label: [2, 7] }, { label: 'int b' }] },
        ],
        activeParameter: 1,
      }),
    ).toMatchObject({
      activeSignature: 0,
      activeParameter: 1,
      signatures: [{ label: 'f(int a, int b)' }],
    });
    expect(toSignatureHelp({ signatures: [] })).toBeNull();

    const symbols = toSymbols([
      {
        name: 'Program',
        kind: 5,
        range: range(2, 0, 10, 1),
        selectionRange: range(2, 13, 2, 20),
        children: [
          { name: 'Main', kind: 6, range: range(4, 4, 7, 5), selectionRange: range(4, 23, 4, 27) },
        ],
      },
    ]);
    expect(symbols[0]).toMatchObject({
      name: 'Program',
      kind: 4,
      children: [{ name: 'Main', kind: 5 }],
    });
    // The outline keeps the tree, LSP kinds (1-based), whole ranges and the name to select.
    expect(outlineOf(symbols)).toEqual([
      {
        name: 'Program',
        detail: '',
        kind: 5,
        deprecated: undefined,
        start: { line: 3, column: 1 },
        end: { line: 11, column: 2 },
        at: { line: 3, column: 14 },
        length: 7,
        children: [
          {
            name: 'Main',
            detail: '',
            kind: 6,
            deprecated: undefined,
            start: { line: 5, column: 5 },
            end: { line: 8, column: 6 },
            at: { line: 5, column: 24 },
            length: 4,
            children: [],
          },
        ],
      },
    ]);

    expect(
      toMarker({
        range: range(8, 16, 8, 22),
        severity: 1,
        code: 'CS0029',
        message: 'Cannot convert',
        tags: [2147483642, 1],
      }),
    ).toEqual({
      startLineNumber: 9,
      startColumn: 17,
      endLineNumber: 9,
      endColumn: 23,
      severity: 8,
      message: 'Cannot convert',
      source: undefined,
      code: 'CS0029',
      tags: [1],
    });
  });
});

describe('document symbols (Outline panel, issue #70)', () => {
  const info = (
    name: string,
    kind: number,
    r: ReturnType<typeof range>,
    containerName?: string,
  ) => ({ name, kind, containerName, location: { uri: 'file:///a.ts', range: r } });

  it('nests flat SymbolInformation by range, whatever their order', () => {
    const symbols = toSymbols([
      info('Save', 6, range(5, 2, 8, 3), 'Order'),
      info('Order', 5, range(1, 0, 20, 1)),
      info('Lines', 7, range(2, 2, 2, 30), 'Order'),
      info('helper', 12, range(22, 0, 24, 1)),
      info('Total', 7, range(10, 2, 12, 3), 'Order'),
      info('value', 13, range(11, 4, 11, 20), 'Total'),
    ]);
    const shape = (list: typeof symbols): unknown =>
      list.map((s) => (s.children.length ? { [s.name]: shape(s.children) } : s.name));
    expect(shape(symbols)).toEqual([{ Order: ['Lines', 'Save', { Total: ['value'] }] }, 'helper']);
    // Monaco kinds (0-based); `containerName` is not a detail.
    expect(symbols[0]).toMatchObject({ kind: 4, detail: '' });
  });

  it('falls back on containerName when the ranges are only the names', () => {
    const symbols = toSymbols([
      info('Order', 5, range(1, 13, 1, 18)),
      info('Save', 6, range(5, 14, 5, 18), 'Order'),
      info('Id', 7, range(3, 14, 3, 16), 'Order'),
      info('Main', 12, range(30, 9, 30, 13)),
    ]);
    expect(symbols.map((s) => s.name)).toEqual(['Order', 'Main']);
    expect(symbols[0].children.map((s) => s.name)).toEqual(['Id', 'Save']);
  });

  it('keeps hierarchical DocumentSymbol as they are, deprecated ones marked', () => {
    const symbols = toSymbols([
      {
        name: 'Old',
        kind: 12,
        tags: [1],
        range: range(0, 0, 3, 1),
        selectionRange: range(0, 9, 0, 12),
        children: [],
      },
      { name: 'B', kind: 5, deprecated: true, range: range(4, 0, 5, 1), children: [] },
    ]);
    const outline = outlineOf(symbols);
    expect(outline.map((s) => [s.name, s.kind, s.deprecated])).toEqual([
      ['Old', 12, true],
      ['B', 5, true],
    ]);
    // Without a selection range, the whole range: the name to select spans lines, length 0.
    expect(outline[1]).toMatchObject({ at: { line: 5, column: 1 }, length: 0 });
    expect(nest([], [])).toEqual([]);
  });
});

describe('semantic tokens', () => {
  const legend = {
    tokenTypes: ['class', 'punctuation', 'method', 'parameter', 'regexGrouping'],
    tokenModifiers: ['static', 'deprecated'],
  };

  it('maps every Baku type onto a colour of the palette', () => {
    for (const type of BAKU_LEGEND.tokenTypes) expect(TOKEN_STYLES[type]).toBeDefined();
    expect([...legendMap(legend)]).toEqual([
      BAKU_LEGEND.tokenTypes.indexOf('type'),
      -1,
      BAKU_LEGEND.tokenTypes.indexOf('method'),
      BAKU_LEGEND.tokenTypes.indexOf('parameter'),
      BAKU_LEGEND.tokenTypes.indexOf('regexp'),
    ]);
  });

  it('drops unknown tokens and re-encodes the positions', () => {
    // class at (0,0); punctuation at (0,6); method at (0,8), deprecated; parameter at (2,4).
    const data = [0, 0, 5, 0, 0, 0, 6, 1, 1, 0, 0, 2, 3, 2, 2, 2, 4, 1, 3, 0];
    expect([...mapTokens(data, legend)]).toEqual([
      0,
      0,
      5,
      BAKU_LEGEND.tokenTypes.indexOf('type'),
      0,
      0,
      8,
      3,
      BAKU_LEGEND.tokenTypes.indexOf('deprecated'),
      0,
      2,
      4,
      1,
      BAKU_LEGEND.tokenTypes.indexOf('parameter'),
      0,
    ]);
  });

  it('keeps the declaration and readonly modifiers of typescript-language-server', () => {
    const ts = {
      tokenTypes: [
        'class',
        'enum',
        'interface',
        'namespace',
        'typeParameter',
        'type',
        'parameter',
        'variable',
        'enumMember',
        'property',
        'function',
        'member',
      ],
      tokenModifiers: ['declaration', 'static', 'async', 'readonly', 'defaultLibrary', 'local'],
    };
    const t = (name: string) => BAKU_LEGEND.tokenTypes.indexOf(name);
    // `const names` (variable, declaration + readonly + local), `greet` (function call),
    // `name` (parameter, declaration), `run` (member, declaration + async), `Shop` (class,
    // readonly ignored).
    const data = [
      0, 6, 5, 7, 0b101001, 0, 10, 5, 10, 0, 1, 2, 4, 6, 1, 0, 6, 3, 11, 0b101, 1, 0, 4, 0, 0b1000,
    ];
    expect([...mapTokens(data, ts)]).toEqual([
      0,
      6,
      5,
      t('variable'),
      0b11,
      0,
      10,
      5,
      t('function'),
      0,
      1,
      2,
      4,
      t('parameter'),
      0b01,
      0,
      6,
      3,
      t('method'),
      0b01,
      1,
      0,
      4,
      t('type'),
      0,
    ]);
  });

  it('applies delta edits', () => {
    expect(
      applyTokenEdits(
        [1, 2, 3, 4, 5, 6],
        [
          { start: 0, deleteCount: 1, data: [9, 9] },
          { start: 4, deleteCount: 2 },
        ],
      ),
    ).toEqual([9, 9, 2, 3, 4]);
  });
});

describe('symbolLinesAt', () => {
  it('gives the whole body of the symbol named on a lens line', () => {
    const range = (l1: number, c1: number, l2: number, c2: number) => ({
      start: { line: l1, character: c1 },
      end: { line: l2, character: c2 },
    });
    const symbols = toSymbols([
      {
        name: 'Program',
        kind: 5,
        range: range(1, 0, 10, 1),
        selectionRange: range(2, 13, 2, 20),
        children: [
          { name: 'Main', kind: 6, range: range(3, 4, 7, 5), selectionRange: range(4, 23, 4, 27) },
        ],
      },
    ]);
    // Lines are 1-based in Monaco: Program spans 2–11, named on line 3; Main 4–8, named on 5.
    expect(symbolLinesAt(symbols, 3)).toEqual({ start: 2, end: 11 });
    expect(symbolLinesAt(symbols, 5)).toEqual({ start: 4, end: 8 });
    expect(symbolLinesAt(symbols, 6)).toEqual({ start: 4, end: 8 });
    expect(symbolLinesAt(symbols, 20)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import {
  countSymbols,
  expandableKeys,
  keyed,
  markdownOutline,
  MAX_NODES,
  OUTLINE_KINDS,
  outlineRows,
  sameSymbols,
  symbolAt,
  type OutlineSymbol,
} from './outline';
import { jsonOutline, textOutline, xmlOutline } from './outlineStructure';

/** A symbol from line `from` to line `to` (whole lines), named at its first line. */
const sym = (
  name: string,
  kind: number,
  from: number,
  to: number,
  children: OutlineSymbol[] = [],
): OutlineSymbol => ({
  name,
  detail: '',
  kind,
  start: { line: from, column: 1 },
  end: { line: to, column: 2 },
  at: { line: from, column: 14 },
  length: name.length,
  children,
});

// class Order (1–30) { Lines (3), Add (5–10), Add (12–15) overload, Total (17–25) { get (18–20) } }
// class Helper (32–40)
const SYMBOLS = [
  sym('Order', 5, 1, 30, [
    sym('Lines', 7, 3, 3),
    sym('Add', 6, 5, 10),
    sym('Add', 6, 12, 15),
    sym('Total', 7, 17, 25, [sym('get', 6, 18, 20)]),
  ]),
  sym('Helper', 5, 32, 40),
];

/** Name and depth of each row, as `  name` (two spaces per level). */
const shape = (rows: ReturnType<typeof outlineRows>) =>
  rows.map((r) => `${'  '.repeat(r.depth)}${r.symbol.name}`);

describe('outline keys and rows', () => {
  const nodes = keyed(SYMBOLS);

  it('keys the symbols by path, overloads numbered', () => {
    expect(nodes[0].children.map((n) => n.key)).toEqual([
      '/Order/Lines',
      '/Order/Add',
      '/Order/Add#2',
      '/Order/Total',
    ]);
    expect(expandableKeys(nodes)).toEqual(['/Order', '/Order/Total']);
    expect(countSymbols(SYMBOLS)).toBe(7);
  });

  it('lists the visible rows, collapsed nodes without their children', () => {
    const all = outlineRows(nodes, { collapsed: new Set(), filter: '', sort: 'position' });
    expect(shape(all)).toEqual([
      'Order',
      '  Lines',
      '  Add',
      '  Add',
      '  Total',
      '    get',
      'Helper',
    ]);
    expect(all[0]).toMatchObject({ expandable: true, expanded: true, match: true });
    const folded = outlineRows(nodes, {
      collapsed: new Set(['/Order/Total']),
      filter: '',
      sort: 'position',
    });
    expect(shape(folded)).toEqual(['Order', '  Lines', '  Add', '  Add', '  Total', 'Helper']);
    expect(folded[4]).toMatchObject({ expandable: true, expanded: false });
  });

  it('sorts the siblings by name or kind, the tree kept', () => {
    const byName = outlineRows(nodes, { collapsed: new Set(), filter: '', sort: 'name' });
    expect(shape(byName)).toEqual([
      'Helper',
      'Order',
      '  Add',
      '  Add',
      '  Lines',
      '  Total',
      '    get',
    ]);
    // Kinds: method (6) before property (7); the same kind keeps the order of the document.
    const byKind = outlineRows(nodes, { collapsed: new Set(), filter: '', sort: 'kind' });
    expect(shape(byKind)).toEqual([
      'Order',
      '  Add',
      '  Add',
      '  Lines',
      '  Total',
      '    get',
      'Helper',
    ]);
  });

  it('filters by name, accents and case ignored, with the ancestors of the matches', () => {
    const rows = outlineRows(nodes, {
      collapsed: new Set(['/Order', '/Order/Total']),
      filter: 'GÉT',
      sort: 'position',
    });
    expect(shape(rows)).toEqual(['Order', '  Total', '    get']);
    expect(rows.map((r) => r.match)).toEqual([false, false, true]);
    expect(outlineRows(nodes, { collapsed: new Set(), filter: 'zzz', sort: 'position' })).toEqual(
      [],
    );
  });

  it('finds the innermost symbol under the cursor, with its ancestors', () => {
    expect(symbolAt(nodes, { line: 19, column: 5 })).toEqual({
      key: '/Order/Total/get',
      ancestors: ['/Order', '/Order/Total'],
    });
    expect(symbolAt(nodes, { line: 12, column: 1 })).toEqual({
      key: '/Order/Add#2',
      ancestors: ['/Order'],
    });
    // Inside the class, between members.
    expect(symbolAt(nodes, { line: 11, column: 1 })).toEqual({ key: '/Order', ancestors: [] });
    // End column included; past it, outside.
    expect(symbolAt(nodes, { line: 40, column: 2 })?.key).toBe('/Helper');
    expect(symbolAt(nodes, { line: 40, column: 3 })).toBeNull();
    expect(symbolAt(nodes, { line: 31, column: 1 })).toBeNull();
  });

  it('compares outlines deeply', () => {
    expect(sameSymbols(SYMBOLS, structuredClone(SYMBOLS))).toBe(true);
    const moved = structuredClone(SYMBOLS);
    moved[0].children[3].children[0].end.line = 21;
    expect(sameSymbols(SYMBOLS, moved)).toBe(false);
  });
});

describe('Markdown outline', () => {
  it('nests the headings and gives each its section', () => {
    const headings = [
      { level: 1, text: 'Shop', line: 0, anchor: 'shop' },
      { level: 2, text: 'Build', line: 4, anchor: 'build' },
      { level: 3, text: 'Windows', line: 8, anchor: 'windows' },
      { level: 2, text: 'Run', line: 12, anchor: 'run' },
      // A level skipped: still under the last shallower heading.
      { level: 4, text: 'Docker', line: 15, anchor: 'docker' },
      { level: 1, text: 'Licence', line: 20, anchor: 'licence' },
    ];
    const tree = markdownOutline(headings, 24);
    const nodes = keyed(tree);
    expect(
      shape(outlineRows(nodes, { collapsed: new Set(), filter: '', sort: 'position' })),
    ).toEqual(['Shop', '  Build', '    Windows', '  Run', '    Docker', 'Licence']);
    expect(tree[0]).toMatchObject({
      kind: OUTLINE_KINDS.heading,
      anchor: 'shop',
      start: { line: 1, column: 1 },
      end: { line: 20 },
      at: { line: 1, column: 1 },
    });
    // Build ends on the line before Run (line 13, 1-based), Windows too.
    expect(tree[0].children[0].end.line).toBe(12);
    expect(tree[0].children[0].children[0].end.line).toBe(12);
    expect(tree[1].end.line).toBe(24);
    expect(symbolAt(nodes, { line: 10, column: 40 })?.key).toBe('/Shop/Build/Windows');
    expect(symbolAt(nodes, { line: 14, column: 1 })?.key).toBe('/Shop/Run');
    expect(markdownOutline([], 10)).toEqual([]);
  });
});

describe('JSON outline', () => {
  it('lists the keys and the items of the arrays, with their values', () => {
    const text = `{
  // Comments and trailing commas are accepted (JSON with comments).
  "version": 1,
  "configurations": [
    { "name": "API", "type": "dotnet", "port": 5000 },
    { "type": "node" },
    "plain",
  ],
  "debug": true,
  "nothing": null,
}`;
    const { symbols, truncated } = jsonOutline(text);
    expect(truncated).toBe(false);
    expect(symbols.map((s) => [s.name, s.kind, s.detail])).toEqual([
      ['version', OUTLINE_KINDS.number, '1'],
      ['configurations', OUTLINE_KINDS.array, ''],
      ['debug', OUTLINE_KINDS.boolean, 'true'],
      ['nothing', OUTLINE_KINDS.null, 'null'],
    ]);
    const items = symbols[1].children;
    // An object item named after its `name` (or `type`…), the others by their index.
    expect(items.map((s) => [s.name, s.detail])).toEqual([
      ['API', '[0]'],
      ['node', '[1]'],
      ['2', '"plain"'],
    ]);
    expect(items[0].children.map((s) => s.name)).toEqual(['name', 'type', 'port']);
    // The key selected when going there; the whole property as its range.
    expect(symbols[0]).toMatchObject({
      at: { line: 3, column: 4 },
      length: 7,
      start: { line: 3, column: 3 },
      end: { line: 3, column: 15 },
    });
    expect(symbols[1].start).toEqual({ line: 4, column: 3 });
    expect(symbols[1].end).toEqual({ line: 8, column: 4 });
    const nodes = keyed(symbols);
    expect(symbolAt(nodes, { line: 5, column: 25 })?.key).toBe('/configurations/API/type');
  });

  it('survives a document being typed', () => {
    const { symbols } = jsonOutline('{ "a": { "b": [1, 2');
    expect(symbols[0].name).toBe('a');
    expect(symbols[0].children[0].children.map((s) => s.name)).toEqual(['0', '1']);
    expect(jsonOutline('{ "key"').symbols.map((s) => s.name)).toEqual(['key']);
    expect(jsonOutline('').symbols).toEqual([]);
    expect(jsonOutline('42').symbols).toEqual([]);
    expect(jsonOutline('{ "a": 1 ] , "b": 2 }').symbols.map((s) => s.name)).toEqual(['a']);
    expect(jsonOutline('[{"id": "x"}, [3]]').symbols.map((s) => s.name)).toEqual(['x', '1']);
  });

  it('stops after MAX_NODES nodes and skips what is too deep', () => {
    const big = `[${Array.from({ length: MAX_NODES + 50 }, (_, i) => i).join(',')}]`;
    const { symbols, truncated } = jsonOutline(big);
    expect(truncated).toBe(true);
    expect(symbols).toHaveLength(MAX_NODES);
    const deep = `{"a": ${'['.repeat(200)}${']'.repeat(200)}, "b": 1}`;
    expect(jsonOutline(deep).symbols.map((s) => s.name)).toEqual(['a', 'b']);
  });
});

describe('XML outline', () => {
  it('lists the elements of a project file, named by their identifying attribute', () => {
    const text = `<?xml version="1.0" encoding="utf-8"?>
<Project Sdk="Microsoft.NET.Sdk.Web">
  <!-- <Ignored /> -->
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup Condition="'$(Configuration)' == 'Debug'">
    <PackageReference Include="Serilog" Version="3.1.1" />
    <None Update="appsettings.json" CopyToOutputDirectory="&gt; newer" />
  </ItemGroup>
  <Target Name="Stamp" AfterTargets="Build"><![CDATA[ <not-an-element/> ]]></Target>
</Project>`;
    const { symbols, truncated } = xmlOutline(text);
    expect(truncated).toBe(false);
    expect(symbols).toHaveLength(1);
    const project = symbols[0];
    expect(project).toMatchObject({
      name: 'Project',
      detail: 'Microsoft.NET.Sdk.Web',
      kind: OUTLINE_KINDS.element,
      start: { line: 2, column: 1 },
      end: { line: 13, column: 11 },
      at: { line: 2, column: 2 },
      length: 7,
    });
    const shapeOf = (list: OutlineSymbol[]): unknown =>
      list.map((s) => (s.children.length ? { [s.name]: shapeOf(s.children) } : s.name));
    expect(shapeOf(project.children)).toEqual([
      { PropertyGroup: ['TargetFramework', 'Nullable'] },
      { ItemGroup: ['PackageReference', 'None'] },
      'Target',
    ]);
    const [properties, items, target] = project.children;
    // Text-only elements show their value; elements with a name show it.
    expect(properties.children.map((s) => s.detail)).toEqual(['net8.0', 'enable']);
    expect(items.detail).toBe("'$(Configuration)' == 'Debug'");
    expect(items.children.map((s) => s.detail)).toEqual(['Serilog', 'appsettings.json']);
    expect(target.detail).toBe('Stamp');
    expect(symbolAt(keyed(symbols), { line: 9, column: 10 })?.key).toBe(
      '/Project/ItemGroup/PackageReference',
    );
  });

  it('names resources and XAML elements, decodes entities in values', () => {
    const resx = `<root><data name="Title" xml:space="preserve"><value>Orders &amp; more</value></data></root>`;
    const data = xmlOutline(resx).symbols[0].children[0];
    expect(data).toMatchObject({ name: 'data', detail: 'Title' });
    expect(data.children[0]).toMatchObject({ name: 'value', detail: 'Orders & more' });
    const xaml =
      '<Window x:Name="Main"><Grid><Button x:Name="Ok" Content="a > b"/></Grid></Window>';
    const button = xmlOutline(xaml).symbols[0].children[0].children[0];
    expect(button).toMatchObject({ name: 'Button', detail: 'Ok' });
  });

  it('survives a document being typed', () => {
    // Unclosed elements end with the document; a stray end tag is ignored; an end tag closes
    // what was left open inside it.
    const { symbols } = xmlOutline('<a>\n  <b>\n    <c x="1"\n  </d>\n  <e></e>\n</a>\n<f>');
    const shapeOf = (list: OutlineSymbol[]): unknown =>
      list.map((s) => (s.children.length ? { [s.name]: shapeOf(s.children) } : s.name));
    expect(shapeOf(symbols)).toEqual([{ a: [{ b: ['c', 'e'] }] }, 'f']);
    expect(xmlOutline('').symbols).toEqual([]);
    expect(xmlOutline('just text < not a tag').symbols).toEqual([]);
  });
});

describe('plain text outline', () => {
  /** Titles as `name@line`, children in brackets. */
  const tree = (text: string) => {
    const show = (symbols: ReturnType<typeof textOutline>['symbols']): string =>
      symbols
        .map(
          (s) => `${s.name}@${s.start.line}` + (s.children.length ? `[${show(s.children)}]` : ''),
        )
        .join(' ');
    return show(textOutline(text).symbols);
  };

  it('finds Markdown, underlined, numbered, capital and section titles', () => {
    const text = [
      'Meeting notes', // 1
      '=============',
      'Some text.',
      '',
      '1. Agenda', // 5
      'What we said.',
      '',
      '1.1 Budget', // 8
      'Numbers.',
      '',
      '## Decisions', // 11
      '',
      'TODO', // 13
      '- call Dana',
      '',
      '[settings]', // 16
      'key=value',
    ].join('\n');
    // One level per number: `1.` is a first-level title like the underlined one.
    expect(tree(text)).toBe(
      'Meeting notes@1 1. Agenda@5[1.1 Budget@8 Decisions@11] TODO@13 [settings]@16',
    );
    // A section runs to the line before the next title of its level or higher.
    const [notes, agenda] = textOutline(text).symbols;
    expect(notes.end.line).toBe(4);
    expect(agenda.end.line).toBe(12);
  });

  it('nests labels under the last title and leaves lists and sentences out', () => {
    const text = [
      '# Shopping', // 1
      '',
      'Fruit:', // 3
      '- apples',
      '',
      '1. milk', // a list: followed by another numbered line
      '2. bread',
      '',
      'THIS IS A SENTENCE.',
      '',
      '  Indented:',
      'Not after a blank line:',
      '',
      'Vegetables :', // 14
    ].join('\n');
    expect(tree(text)).toBe('Shopping@1[Fruit@3 Vegetables@14]');
  });

  it('has nothing for a text without titles', () => {
    expect(textOutline('just one line\nand another one').symbols).toEqual([]);
    expect(textOutline('').symbols).toEqual([]);
  });
});

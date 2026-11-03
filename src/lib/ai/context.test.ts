import { describe, expect, it } from 'vitest';
import { createRedactor, MASK } from '@bestiaire/ai';
import {
  autoChips,
  buildContext,
  chipId,
  composeChips,
  linesOf,
  symbolLines,
  withContext,
  type ContextChip,
} from './context';

const redact = createRedactor([]);

describe('AI context', () => {
  it('offers the active file, its selection and its diagnostics', () => {
    expect(autoChips(null)).toEqual([]);
    expect(
      autoChips({ path: 'src/A.cs', selection: [3, 9], diagnostics: 2 }).map((c) => c.id),
    ).toEqual(['file:src/A.cs', 'selection:src/A.cs', 'diagnostics:src/A.cs']);
    expect(autoChips({ path: 'src/A.cs', diagnostics: 0 })).toHaveLength(1);
  });

  it('keeps the chips the user did not remove, then those they added', () => {
    const auto = autoChips({ path: 'a.cs', selection: [1, 2], diagnostics: 1 });
    const manual: ContextChip[] = [
      { id: chipId('file', 'b.cs'), kind: 'file', path: 'b.cs', manual: true },
      { id: chipId('file', 'a.cs'), kind: 'file', path: 'a.cs', manual: true },
    ];
    expect(composeChips(auto, manual, ['selection:a.cs']).map((c) => [c.id, !!c.manual])).toEqual([
      ['diagnostics:a.cs', false],
      ['file:b.cs', true],
      ['file:a.cs', true],
    ]);
    // Excluded from AI (issue #72): neither offered nor added.
    const excluded = (path: string) => path === 'a.cs';
    expect(composeChips(auto, manual, [], excluded).map((c) => c.id)).toEqual(['file:b.cs']);
  });

  it('redacts each piece and says it is data', () => {
    const built = buildContext(
      [
        {
          chip: { id: 'file:appsettings.json', kind: 'file', path: 'appsettings.json' },
          text: '{ "ConnectionStrings": { "Shop": "Server=db;Password=hunter2;" }, "ApiKey": "sk-ant-api03-abcdefghijklmnopqrstuvwx" }',
        },
      ],
      10_000,
      redact,
    );
    expect(built.text).toContain('<file path="appsettings.json">');
    expect(built.text).not.toContain('hunter2');
    expect(built.text).not.toContain('sk-ant-api03');
    expect(built.text).toContain(MASK);
    expect(built.text.startsWith('<context>\n')).toBe(true);
    expect(withContext(built.text, 'Why?')).toBe(`${built.text}\n\nWhy?`);
    expect(withContext('', 'Why?')).toBe('Why?');
  });

  it('keeps the most precise pieces within the budget, in the order of the chips', () => {
    const file: ContextChip = { id: 'file:a.cs', kind: 'file', path: 'a.cs' };
    const selection: ContextChip = {
      id: 'selection:a.cs',
      kind: 'selection',
      path: 'a.cs',
      lines: [2, 3],
    };
    const built = buildContext(
      [
        { chip: file, text: 'x'.repeat(500) },
        { chip: selection, text: 'int y;' },
        { chip: { id: 'symbols:a.cs', kind: 'symbols', path: 'a.cs' }, text: '   ' },
      ],
      100,
      (t) => t,
    );
    expect(built.truncated).toEqual(['file:a.cs']);
    expect(built.text.indexOf('<file')).toBeLessThan(built.text.indexOf('<selection'));
    expect(built.text).toContain('<selection path="a.cs" lines="2-3">\nint y;\n</selection>');
    expect(built.text).toContain('[… 406 characters not sent]');
    expect(built.text).not.toContain('<symbols');
    expect(buildContext([], 100, (t) => t)).toEqual({ text: '', truncated: [] });
  });

  it('lists the symbols of a file, and the lines of a selection', () => {
    expect(
      symbolLines([
        {
          name: 'Order',
          kind: 5,
          range: { start: { line: 10 } },
          children: [
            { name: 'Cancel', kind: 6, detail: '(string)', range: { start: { line: 40 } } },
          ],
        },
      ]),
    ).toEqual(['class Order (line 11)', '  method Cancel (string) (line 41)']);
    expect(linesOf('a\nb\nc\nd', [2, 3])).toBe('b\nc');
  });
});

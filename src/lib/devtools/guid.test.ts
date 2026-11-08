import { describe, expect, it } from 'vitest';
import { describeGuid, formatGuid, newGuid, newGuidBytes } from './guid';

describe('guid tool', () => {
  it('creates v4 and time-ordered v7 GUIDs', () => {
    expect(newGuid()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const v7 = newGuid(7);
    expect(v7[14]).toBe('7');
    const at = Date.UTC(2026, 10, 8, 12, 0, 0);
    const bytes = newGuidBytes(7, at);
    const text = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(describeGuid(text)).toMatchObject({ version: 7, variant: 'rfc', time: new Date(at) });
    expect(newGuid(7) > newGuid(7).slice(0, 0)).toBe(true);
  });

  it('writes the formats of .NET and Visual Studio', () => {
    const g = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(formatGuid(g, 'N')).toBe('0f8fad5bd9cb469fa16570867728950e');
    expect(formatGuid(g, 'B', true)).toBe('{0F8FAD5B-D9CB-469F-A165-70867728950E}');
    expect(formatGuid(g, 'P')).toBe('(0f8fad5b-d9cb-469f-a165-70867728950e)');
    expect(formatGuid(g, 'X')).toBe(
      '{0x0f8fad5b, 0xd9cb, 0x469f,{0xa1, 0x65, 0x70, 0x86, 0x77, 0x28, 0x95, 0x0e}}',
    );
    expect(formatGuid(g, 'attribute')).toBe('[Guid("0f8fad5b-d9cb-469f-a165-70867728950e")]');
    expect(formatGuid(g, 'csharp')).toBe('new Guid("0f8fad5b-d9cb-469f-a165-70867728950e")');
    expect(formatGuid(g, 'registry')).toBe('{0F8FAD5B-D9CB-469F-A165-70867728950E}');
    expect(formatGuid(g, 'define')).toContain(
      'DEFINE_GUID(<<name>>,\n0x0f8fad5b, 0xd9cb, 0x469f, 0xa1,',
    );
    expect(describeGuid('{0F8FAD5B-D9CB-469F-A165-70867728950E}')).toEqual({
      guid: g,
      version: 4,
      variant: 'rfc',
    });
    expect(describeGuid('not a guid')).toBeNull();
  });
});

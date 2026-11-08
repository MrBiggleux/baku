import { describe, expect, it } from 'vitest';
import {
  jsonStats,
  jsonToCSharp,
  parseJson,
  pascalCase,
  printJson,
  singular,
  sortKeys,
} from './json';

const parse = (text: string, jsonc = false) => {
  const result = parseJson(text, { jsonc });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.node;
};

describe('json tool', () => {
  it('formats and minifies, keeping numbers as written', () => {
    const node = parse(
      '{"id":12345678901234567890,"tags":[],"a":{"b":[1,2.50,1e-7]},"s":"é\\n\\u0041"}',
    );
    expect(printJson(node, 2)).toBe(
      '{\n  "id": 12345678901234567890,\n  "tags": [],\n  "a": {\n    "b": [\n      1,\n      2.50,\n      1e-7\n    ]\n  },\n  "s": "é\\nA"\n}',
    );
    expect(printJson(node, 0)).toBe(
      '{"id":12345678901234567890,"tags":[],"a":{"b":[1,2.50,1e-7]},"s":"é\\nA"}',
    );
    expect(printJson(node, '\t')).toContain('\n\t"id"');
    expect(jsonStats(node)).toEqual({ objects: 2, arrays: 2, values: 5, depth: 3 });
  });

  it('reports errors with their line and column', () => {
    const at = (text: string, jsonc = false) => {
      const r = parseJson(text, { jsonc });
      return r.ok ? null : [r.error.code, r.error.line, r.error.column];
    };
    expect(at('{\n  "a": 1,\n  "b": 2,\n}')).toEqual(['trailing-comma', 4, 1]);
    expect(at('{\n  "a": 1,\n  "b": 2,\n}', true)).toBeNull();
    expect(at('{"a" 1}')).toEqual(['expected-colon', 1, 6]);
    expect(at('{"a": 1 "b": 2}')).toEqual(['expected-comma', 1, 9]);
    expect(at('[1, 2')).toEqual(['unexpected-end', 1, 6]);
    expect(at('{"a": "x\n"}')).toEqual(['unterminated-string', 1, 7]);
    expect(at('{"a": 01}')).toEqual(['invalid-number', 1, 7]);
    expect(at('// c\n{}')).toEqual(['comment', 1, 1]);
    expect(at('// c\n{} /* d */', true)).toBeNull();
    expect(at('{} x')).toEqual(['trailing-content', 1, 4]);
    expect(at("{'a': 1}")).toEqual(['expected-key', 1, 2]);
    expect(at('{"a": tru}')).toEqual(['unexpected-character', 1, 7]);
    const dup = parseJson('{"a": 1, "a": 2}');
    expect(dup.ok && dup.warnings.map((w) => [w.code, w.key, w.column])).toEqual([
      ['duplicate-key', 'a', 10],
    ]);
  });

  it('sorts keys, deep', () => {
    expect(printJson(sortKeys(parse('{"b":{"z":1,"a":2},"a":[{"d":1,"c":2}]}')), 0)).toBe(
      '{"a":[{"c":2,"d":1}],"b":{"a":2,"z":1}}',
    );
  });

  it('writes C# classes from a sample', () => {
    expect(pascalCase('order_lines')).toBe('OrderLines');
    expect(pascalCase('class')).toBe('Class');
    expect(pascalCase('2fa')).toBe('_2fa');
    expect(singular('Categories')).toBe('Category');
    expect(singular('Addresses')).toBe('Address');
    const code = jsonToCSharp(
      parse(
        '{"id":"0f8fad5b-d9cb-469f-a165-70867728950e","createdAt":"2024-05-01T10:00:00Z","total":12.5,"count":3,"big":5000000000,"customer":{"name":"Ada"},"lines":[{"sku":"A","qty":1},{"sku":"B","qty":2,"note":null}],"tags":["x"]}',
      ),
      { rootName: 'order', records: false, attributes: true },
    );
    expect(code).toContain('using System.Text.Json.Serialization;');
    expect(code).toContain('public class Order\n{');
    expect(code).toContain('    [JsonPropertyName("id")]\n    public Guid Id { get; set; }');
    expect(code).toContain('public DateTimeOffset CreatedAt { get; set; }');
    expect(code).toContain('public double Total { get; set; }');
    expect(code).toContain('public int Count { get; set; }');
    expect(code).toContain('public long Big { get; set; }');
    expect(code).toContain('public Customer Customer { get; set; } = new();');
    expect(code).toContain('public List<Line> Lines { get; set; } = new();');
    expect(code).toContain('public List<string> Tags { get; set; } = new();');
    expect(code).toContain('public class Line\n{');
    // Absent from the first line, null in the second: nullable.
    expect(code).toContain('public object? Note { get; set; }');
    expect(code).toContain('public string Sku { get; set; } = "";');
    const records = jsonToCSharp(parse('[{"a":1}]'), {
      rootName: 'items',
      records: true,
      attributes: false,
    });
    expect(records).toContain('// The root is List<Item>.');
    expect(records).toContain('public record Item\n{\n    public int A { get; init; }\n}');
  });
});

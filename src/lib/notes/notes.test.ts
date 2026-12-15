import { describe, expect, it } from 'vitest';
import { detectNoteLanguage, noteFormatOf } from './detect';
import { isNote, newNoteId, nextNoteNumber, noteExtension, noteId, notePath } from './documents';
import { formatNote, placeOf } from './format';

describe('note documents', () => {
  it('round-trips ids and paths', () => {
    const id = newNoteId(1_700_000_000_000);
    expect(id).toMatch(/^n-[a-z0-9]+-[a-z0-9]{2}$/);
    expect(newNoteId(1_700_000_000_000)).not.toBe(id);
    expect(isNote(notePath(id))).toBe(true);
    expect(noteId(notePath(id))).toBe(id);
    expect(noteId('src/a.cs')).toBeNull();
    expect(noteId('note:')).toBeNull();
  });

  it('numbers notes as Notepad++ does', () => {
    expect(nextNoteNumber([])).toBe(1);
    expect(nextNoteNumber([1, 2, 4])).toBe(3);
  });

  it('proposes an extension for Save as', () => {
    expect(noteExtension('json')).toBe('json');
    expect(noteExtension('markdown')).toBe('md');
    expect(noteExtension('plaintext')).toBe('txt');
  });
});

describe('detectNoteLanguage', () => {
  it.each([
    ['', 'plaintext'],
    ['just some words\nand more', 'plaintext'],
    ['{"a": 1, "b": [true, null]}', 'json'],
    ['  [1, 2, 3]', 'json'],
    ['{ "being": "typed", ', 'json'],
    ['{\n  // comment\n  "a": 1,\n}', 'jsonc'],
    ['<?xml version="1.0"?><a/>', 'xml'],
    ['<Project Sdk="Microsoft.NET.Sdk">\n</Project>', 'xml'],
    ['<!-- c --><root/>', 'xml'],
    ['<!DOCTYPE html><html></html>', 'html'],
    ['<div class="x">hi</div>', 'html'],
    ['name: shop\nservices:\n  - api\n  - web', 'yaml'],
    ['---\nfoo', 'yaml'],
    ['SELECT * FROM Orders WHERE Id = 1', 'sql'],
    ['with x as (select 1) select * from x', 'sql'],
    ['# Title\n\nSome text', 'markdown'],
    ['Look:\n```js\nx\n```', 'markdown'],
    ['using System;\n\nConsole.WriteLine(1);', 'csharp'],
    ['public sealed class Order { }', 'csharp'],
  ])('%j → %s', (text, language) => {
    expect(detectNoteLanguage(text)).toBe(language);
  });

  it('formats JSON and XML only', () => {
    expect(noteFormatOf('json')).toBe('json');
    expect(noteFormatOf('xml')).toBe('xml');
    expect(noteFormatOf('jsonc')).toBeNull();
    expect(noteFormatOf('html')).toBeNull();
  });
});

describe('formatNote', () => {
  it('indents and minifies JSON', () => {
    const pretty = formatNote('{"a":1,"b":[1,2]}', 'json', false);
    expect(pretty).toEqual({ ok: true, text: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}' });
    expect(formatNote('{"a":1}', 'json', false, { indent: '\t', eol: '\r\n' })).toEqual({
      ok: true,
      text: '{\r\n\t"a": 1\r\n}',
    });
    expect(formatNote('{\n  "a" : 1 }', 'json', true)).toEqual({ ok: true, text: '{"a":1}' });
  });

  it('places a JSON error', () => {
    const result = formatNote('{\n  "a": 1,\n  oops\n}', 'json', false);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.line).toBe(3);
  });

  it('indents XML, keeping short elements on one line', () => {
    const xml =
      '<?xml version="1.0"?><Project   Sdk="Microsoft.NET.Sdk"><!-- c --><PropertyGroup><TargetFramework>net8.0</TargetFramework><Empty></Empty><Self  a = "1"  /></PropertyGroup><![CDATA[ <x> ]]></Project>';
    expect(formatNote(xml, 'xml', false)).toEqual({
      ok: true,
      text: [
        '<?xml version="1.0"?>',
        '<Project Sdk="Microsoft.NET.Sdk">',
        '  <!-- c -->',
        '  <PropertyGroup>',
        '    <TargetFramework>net8.0</TargetFramework>',
        '    <Empty></Empty>',
        '    <Self a = "1" />',
        '  </PropertyGroup>',
        '  <![CDATA[ <x> ]]>',
        '</Project>',
      ].join('\n'),
    });
  });

  it('keeps attribute values and minifies XML', () => {
    const xml = '<a title="x  >  y">\n  <b>1</b>\n  <c/>\n</a>';
    expect(formatNote(xml, 'xml', true)).toEqual({
      ok: true,
      text: '<a title="x  >  y"><b>1</b><c/></a>',
    });
  });

  it('refuses XML that is not well-formed, with its place', () => {
    expect(formatNote('<a>\n  <b></a>', 'xml', false)).toMatchObject({
      ok: false,
      line: 2,
      column: 6,
    });
    expect(formatNote('<a><b/>', 'xml', false)).toMatchObject({ ok: false, line: 1, column: 1 });
    expect(formatNote('<a', 'xml', false)).toMatchObject({ ok: false });
  });

  it('places offsets', () => {
    expect(placeOf('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
  });
});

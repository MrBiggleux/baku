import { describe, expect, it } from 'vitest';
import {
  configDirs,
  configLocations,
  propertiesFor,
  rawPropertiesFor,
  styleFor,
  withinRoot,
} from './editorconfig';
import { LF_STYLE } from './templates/testing';

describe('.editorconfig', () => {
  const files = [
    {
      dir: '',
      text: 'root = true\n[*]\nindent_style = space\nindent_size = 4\n[*.{ts,json}]\nindent_size = 2\n',
    },
    { dir: 'src/Api', text: '[*.cs]\nindent_style = tab\nend_of_line = crlf\n' },
    { dir: 'src', text: 'root = true\n[*.cs]\nindent_size = 3\n' },
  ];

  it('applies the nearest files, up to a root', () => {
    expect(styleFor(files, 'src/Api/Orders/Order.cs', LF_STYLE)).toEqual({
      indent: 'tab',
      size: 3,
      eol: '\r\n',
      finalNewline: true,
    });
    expect(styleFor(files, 'web/app.ts', LF_STYLE).size).toBe(2);
    expect(styleFor(files, 'src/app.ts', LF_STYLE).size).toBe(4);
    expect(configDirs('src/Api/Orders')).toEqual(['src/Api/Orders', 'src/Api', 'src', '']);
  });

  it('reads the properties the editor honours', () => {
    const config = [
      {
        dir: '',
        text: [
          'root = true',
          '[*]',
          'indent_style = space',
          'indent_size = 4',
          'trim_trailing_whitespace = true',
          'insert_final_newline = true',
          'charset = utf-8',
          '[*.{cs,vb}]',
          'indent_style = tab',
          'indent_size = tab',
          'tab_width = 8',
          'end_of_line = crlf',
          'charset = utf-8-bom',
          '[legacy/**]',
          'trim_trailing_whitespace = unset',
          'charset = latin1',
          '[*.md]',
          'trim_trailing_whitespace = false',
          'indent_size = nope',
        ].join('\n'),
      },
    ];
    expect(propertiesFor(config, 'src/Order.cs')).toEqual({
      indentStyle: 'tab',
      indentSize: 8,
      tabWidth: 8,
      endOfLine: 'crlf',
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
      charset: 'utf8-bom',
    });
    // `unset` removes; latin1 cannot be written by Baku.
    const legacy = propertiesFor(config, 'legacy/old/Thing.vb');
    expect(legacy.trimTrailingWhitespace).toBeUndefined();
    expect(legacy.charset).toBeUndefined();
    expect(rawPropertiesFor(config, 'legacy/old/Thing.vb').charset).toBe('latin1');
    // `tab_width` follows `indent_size`; a value that is not a size replaces it, unread.
    expect(propertiesFor(config, 'web/app.ts')).toMatchObject({ indentSize: 4, tabWidth: 4 });
    expect(propertiesFor(config, 'README.md')).toEqual({
      indentStyle: 'space',
      trimTrailingWhitespace: false,
      insertFinalNewline: true,
      charset: 'utf8',
    });
    expect(propertiesFor([], 'a.cs')).toEqual({});
  });

  it('stops at the root of an attached folder', () => {
    expect(configLocations('@ui/src/app')).toEqual(['@ui/src/app', '@ui/src', '@ui']);
    expect(configLocations('src')).toEqual(['src', '']);
    expect(withinRoot('@ui/src/app')).toBe('src/app');
    expect(withinRoot('@ui')).toBe('');
    expect(withinRoot('src/app')).toBe('src/app');
  });
});

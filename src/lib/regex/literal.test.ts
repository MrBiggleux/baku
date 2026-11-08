import { describe, expect, it } from 'vitest';
import { decodeLiteral, encodeLiteral, literalOf } from './literal';

describe('regex literals', () => {
  it('decodes each encoding, keeping where each character is', () => {
    const cs = decodeLiteral('^\\\\d+\\"x\\"$', 'cs-regular');
    expect(cs.text).toBe('^\\d+"x"$');
    expect(cs.map).toEqual([0, 1, 3, 4, 5, 7, 8, 10, 11]);
    expect(decodeLiteral('a""b\\d', 'cs-verbatim').text).toBe('a"b\\d');
    expect(decodeLiteral('\\d+\\/x', 'js-regex').text).toBe('\\d+\\/x');
    const js = decodeLiteral('\\\\d+ and \\d', 'js-single');
    expect(js.text).toBe('\\d+ and d');
    expect(js.lost).toEqual([{ offset: 9, char: 'd' }]);
    expect(decodeLiteral('a&amp;b&quot;', 'html-attr')).toMatchObject({
      text: 'a&b"',
      map: [0, 1, 6, 7, 13],
    });
  });

  it('writes a pattern back in each encoding', () => {
    const pattern = '^"\\d+"/x$';
    expect(encodeLiteral(pattern, 'cs-regular')).toBe('^\\"\\\\d+\\"/x$');
    expect(encodeLiteral(pattern, 'cs-verbatim')).toBe('^""\\d+""/x$');
    expect(encodeLiteral(pattern, 'js-regex')).toBe('^"\\d+"\\/x$');
    expect(encodeLiteral('[/]/', 'js-regex')).toBe('[/]\\/');
    expect(encodeLiteral(pattern, 'js-single')).toBe('^"\\\\d+"/x$');
    expect(encodeLiteral(pattern, 'html-attr')).toBe('^&quot;\\d+&quot;/x$');
    for (const encoding of [
      'cs-regular',
      'cs-verbatim',
      'js-double',
      'js-single',
      'html-attr',
    ] as const)
      expect(decodeLiteral(encodeLiteral(pattern, encoding), encoding).text).toBe(pattern);
    expect(literalOf('\\d"', 'cs-verbatim')).toBe('@"\\d"""');
    expect(literalOf('a""b', 'cs-raw')).toBe('"""a""b"""');
  });
});

import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  base64Encode,
  convertCase,
  csharpEscape,
  decodeJwt,
  htmlDecode,
  htmlEncode,
  integerForms,
  jsonUnescape,
  parseInteger,
  parseTimestamp,
  timestampForms,
  urlDecode,
  urlEncode,
  urlParts,
  words,
} from './encode';

describe('encoders and converters', () => {
  it('encodes Base64, URLs and HTML', () => {
    expect(base64Encode('Baku — été')).toBe('QmFrdSDigJQgw6l0w6k=');
    expect(base64Encode('??>', true)).toBe('Pz8-');
    expect(base64Decode('QmFrdSDigJQgw6l0w6k')).toBe('Baku — été');
    expect(base64Decode('Pz8-')).toBe('??>');
    expect(base64Decode('/w==')).toBeNull();
    expect(() => base64Decode('a$b')).toThrow();
    expect(urlEncode('a b&c=é')).toBe('a%20b%26c%3D%C3%A9');
    expect(urlDecode('a+b%26c')).toBe('a b&c');
    expect(() => urlDecode('%E0%A4%A')).toThrow();
    expect(urlParts('https://x.dev:8080/a%20b?q=1&r=%C3%A9#top')).toEqual({
      protocol: 'https',
      host: 'x.dev',
      port: '8080',
      path: '/a b',
      query: [
        ['q', '1'],
        ['r', 'é'],
      ],
      fragment: 'top',
    });
    expect(htmlEncode('<a href="x">é</a>', true)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#233;&lt;/a&gt;',
    );
    expect(htmlDecode('&lt;b&gt; &amp; &#233; &#xE9; &eacute; &unknown;')).toBe(
      '<b> & é é é &unknown;',
    );
  });

  it('escapes string literals', () => {
    expect(jsonUnescape('"a\\"b\\u00e9"')).toBe('a"bé');
    expect(jsonUnescape('a\\nb')).toBe('a\nb');
    expect(csharpEscape('C:\\x "y"\n')).toBe('"C:\\\\x \\"y\\"\\n"');
    expect(csharpEscape('C:\\x "y"', true)).toBe('@"C:\\x ""y"""');
  });

  it('reads JWTs without verifying them', () => {
    const part = (o: object) => base64Encode(JSON.stringify(o), true);
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: '42', iat: 1700000000, exp: 1700003600 })}.sig`;
    const jwt = decodeJwt(`Bearer ${token}`, 1700001000 * 1000);
    expect(jwt.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(jwt.payload).toMatchObject({ sub: '42' });
    expect(jwt.times.map((t) => t.claim)).toEqual(['iat', 'exp']);
    expect(jwt.expired).toBe(false);
    expect(decodeJwt(token, 1800000000 * 1000).expired).toBe(true);
    expect(() => decodeJwt('a.b')).toThrow();
  });

  it('converts timestamps, .NET ticks included', () => {
    const at = new Date(Date.UTC(2024, 0, 2, 3, 4, 5));
    expect(parseTimestamp('1704164645')).toEqual({ date: at, kind: 'unix-seconds' });
    expect(parseTimestamp('1704164645000')).toEqual({ date: at, kind: 'unix-ms' });
    expect(parseTimestamp('638397614450000000')).toEqual({ date: at, kind: 'ticks' });
    expect(parseTimestamp('/Date(1704164645000)/')).toEqual({ date: at, kind: 'aspnet-json' });
    expect(parseTimestamp('2024-01-02T03:04:05Z')).toEqual({ date: at, kind: 'iso' });
    expect(parseTimestamp('soon')).toBeNull();
    expect(timestampForms(at)).toMatchObject({
      ticks: '638397614450000000',
      filetime: '133486382450000000',
      iso: '2024-01-02T03:04:05.000Z',
      'aspnet-json': '/Date(1704164645000)/',
    });
  });

  it('changes word case', () => {
    expect(words('parseHTTPResponse2 now')).toEqual(['parse', 'HTTP', 'Response2', 'now']);
    expect(convertCase('order_line id\nUserName', 'pascal')).toBe('OrderLineId\nUserName');
    expect(convertCase('OrderLineId', 'snake')).toBe('order_line_id');
    expect(convertCase('order line', 'constant')).toBe('ORDER_LINE');
    expect(convertCase('OrderLine', 'kebab')).toBe('order-line');
    expect(convertCase('order-line', 'camel')).toBe('orderLine');
    expect(convertCase('ORDER_LINE', 'sentence')).toBe('Order line');
  });

  it('converts number bases with fixed widths', () => {
    expect(parseInteger('0xFF', 10)).toBe(255n);
    expect(parseInteger('1111_0000', 2)).toBe(240n);
    expect(parseInteger('-12', 10)).toBe(-12n);
    expect(() => parseInteger('12', 2)).toThrow();
    const forms = integerForms(-1n);
    expect(forms[16]).toBe('-1');
    expect(forms.widths[32]).toEqual({ fits: true, unsigned: 4294967295n, signed: -1n });
    expect(integerForms(65535n)[2]).toBe('1111 1111 1111 1111');
    expect(integerForms(65535n).widths[16]).toMatchObject({ fits: true, signed: -1n });
    expect(integerForms(1234567n)[10]).toBe('1 234 567');
  });
});

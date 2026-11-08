// Encoders and converters of the developer toolbox: Base64 (UTF-8, URL-safe), URL, HTML
// entities, string literals (JSON, C#), JWT reading, timestamps (Unix, .NET ticks, the
// `/Date(…)/` of old ASP.NET JSON), word case and number bases. Pure, tested.
import { toBase64 } from './hash';

/* Base64. */

export function base64Encode(text: string, urlSafe = false): string {
  const encoded = toBase64(new TextEncoder().encode(text));
  return urlSafe ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : encoded;
}

/** The bytes of Base64 (standard or URL-safe, padding optional, spaces ignored); throws. */
export function base64Bytes(text: string): Uint8Array {
  let s = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.replace(/=+$/, '').length % 4 === 1)
    throw { code: 'invalid-base64' };
  s = s.padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Text of Base64: UTF-8, else `null` (binary content). */
export function base64Decode(text: string): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(base64Bytes(text));
  } catch (error) {
    // Not UTF-8 (TextDecoder's TypeError): binary content.
    if (error instanceof TypeError) return null;
    throw error;
  }
}

/* URL. */

/** `component`: every reserved character (a query value); else a whole URL kept readable. */
export const urlEncode = (text: string, component = true) =>
  component ? encodeURIComponent(text) : encodeURI(text);

/** Decodes `%xx` (and `+` as a space in a query); throws on a broken sequence. */
export function urlDecode(text: string, plusAsSpace = true): string {
  try {
    return decodeURIComponent(plusAsSpace ? text.replace(/\+/g, ' ') : text);
  } catch {
    throw { code: 'invalid-url-encoding' };
  }
}

/** The parts of a URL and its query parameters (decoded), `null` when it is not one. */
export function urlParts(text: string) {
  try {
    const url = new URL(text.trim());
    return {
      protocol: url.protocol.replace(/:$/, ''),
      host: url.hostname,
      port: url.port,
      path: decodeURIComponent(url.pathname),
      query: [...url.searchParams.entries()],
      fragment: decodeURIComponent(url.hash.replace(/^#/, '')),
    };
  } catch {
    return null;
  }
}

/* HTML. */

const HTML_NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  euro: '€',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedil: 'ç',
};

/** `<`, `>`, `&`, quotes; `all`: every non-ASCII character as `&#…;` too. */
export function htmlEncode(text: string, all = false): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  return all ? escaped.replace(/[^\x20-\x7e\n\r\t]/gu, (c) => `&#${c.codePointAt(0)};`) : escaped;
}

export const htmlDecode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    return HTML_NAMED[body.toLowerCase()] ?? all;
  });

/* String literals. */

/** Text as a JSON string (with quotes); `unescape` reads one back (quotes optional). */
export const jsonEscape = (text: string) => JSON.stringify(text);

export function jsonUnescape(text: string): string {
  const s = text.trim();
  try {
    return JSON.parse(s.startsWith('"') ? s : `"${s}"`) as string;
  } catch {
    throw { code: 'invalid-string' };
  }
}

/** Text as a C# literal: a regular string (`"a\"b\n"`), or verbatim (`@"a""b"`). */
export function csharpEscape(text: string, verbatim = false): string {
  if (verbatim) return `@"${text.replace(/"/g, '""')}"`;
  const map: Record<string, string> = {
    '\\': '\\\\',
    '"': '\\"',
    '\n': '\\n',
    '\r': '\\r',
    '\t': '\\t',
    '\0': '\\0',
  };
  // Other control characters as `\uXXXX` (a character loop: ESLint refuses them in a regex).
  const body = [...text.replace(/[\\"\n\r\t\0]/g, (c) => map[c])]
    .map((c) => {
      const code = c.charCodeAt(0);
      return code < 0x20 || code === 0x7f ? `\\u${code.toString(16).padStart(4, '0')}` : c;
    })
    .join('');
  return `"${body}"`;
}

/* JWT. */

export interface JwtClaimTime {
  claim: 'exp' | 'iat' | 'nbf' | 'auth_time';
  date: Date;
}

export interface DecodedJwt {
  header: unknown;
  payload: unknown;
  /** The signature as written (Base64 URL): not verified, Baku has no key. */
  signature: string;
  times: JwtClaimTime[];
  /** `exp` in the past (against `now`). */
  expired: boolean;
  /** `nbf` in the future. */
  notYetValid: boolean;
}

/** Reads a JWT (`Bearer ` prefix accepted); throws `invalid-jwt`. Nothing leaves the machine. */
export function decodeJwt(token: string, now = Date.now()): DecodedJwt {
  const parts = token
    .trim()
    .replace(/^bearer\s+/i, '')
    .split('.');
  if (parts.length !== 3 && parts.length !== 5) throw { code: 'invalid-jwt' };
  const part = (s: string) => {
    const text = base64Decode(s);
    if (text === null) throw { code: 'invalid-jwt' };
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw { code: 'invalid-jwt' };
    }
  };
  let header: unknown;
  let payload: unknown;
  try {
    header = part(parts[0]);
    // A JWE (5 parts) keeps its payload encrypted.
    payload = parts.length === 3 ? part(parts[1]) : null;
  } catch {
    throw { code: 'invalid-jwt' };
  }
  const times: JwtClaimTime[] = [];
  if (payload && typeof payload === 'object')
    for (const claim of ['iat', 'nbf', 'exp', 'auth_time'] as const) {
      const value = (payload as Record<string, unknown>)[claim];
      if (typeof value === 'number') times.push({ claim, date: new Date(value * 1000) });
    }
  const at = (claim: string) => times.find((t) => t.claim === claim)?.date.getTime();
  return {
    header,
    payload,
    signature: parts[2],
    times,
    expired: (at('exp') ?? Infinity) <= now,
    notYetValid: (at('nbf') ?? -Infinity) > now,
  };
}

/* Timestamps. */

/** .NET ticks (100 ns since 0001-01-01) at the Unix epoch. */
const EPOCH_TICKS = 621355968000000000n;

export type TimestampKind =
  'unix-seconds' | 'unix-ms' | 'ticks' | 'aspnet-json' | 'iso' | 'filetime';

/** A moment typed in any of its forms: Unix seconds or milliseconds, ticks, ISO, `/Date(…)/`. */
export function parseTimestamp(text: string): { date: Date; kind: TimestampKind } | null {
  const s = text.trim();
  const aspnet = /^\\?\/Date\((-?\d+)([+-]\d{4})?\)\\?\/$/.exec(s);
  if (aspnet) return { date: new Date(Number(aspnet[1])), kind: 'aspnet-json' };
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const digits = s.replace(/^-|\..*$/g, '').length;
    if (digits >= 17) {
      // 18 digits today: ticks (from 0001); FILETIME (from 1601) are told by the user's choice.
      const ticks = BigInt(s.split('.')[0]);
      return { date: new Date(Number((ticks - EPOCH_TICKS) / 10000n)), kind: 'ticks' };
    }
    const n = Number(s);
    return digits >= 12
      ? { date: new Date(n), kind: 'unix-ms' }
      : { date: new Date(n * 1000), kind: 'unix-seconds' };
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s) || /\d{1,2}:\d{2}/.test(s)) {
    const date = new Date(s);
    if (!Number.isNaN(date.getTime())) return { date, kind: 'iso' };
  }
  return null;
}

/** A moment in every form a developer meets. */
export function timestampForms(date: Date) {
  const ms = date.getTime();
  return {
    'unix-seconds': String(Math.floor(ms / 1000)),
    'unix-ms': String(ms),
    ticks: String(BigInt(ms) * 10000n + EPOCH_TICKS),
    filetime: String(BigInt(ms) * 10000n + 116444736000000000n),
    iso: date.toISOString(),
    rfc1123: date.toUTCString(),
    'aspnet-json': `/Date(${ms})/`,
  };
}

/* Word case. */

export const CASES = [
  'camel',
  'pascal',
  'snake',
  'constant',
  'kebab',
  'title',
  'sentence',
  'dot',
  'lower',
  'upper',
] as const;
export type TextCase = (typeof CASES)[number];

/** Words of an identifier or a phrase: `parseHTTPResponse2` → parse, HTTP, Response2. */
export function words(text: string): string[] {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** Each line of a text in a case (lines kept apart: a list of names converts at once). */
export function convertCase(text: string, to: TextCase): string {
  return text
    .split('\n')
    .map((line) => {
      if (to === 'lower') return line.toLowerCase();
      if (to === 'upper') return line.toUpperCase();
      const w = words(line);
      if (!w.length) return line;
      switch (to) {
        case 'camel':
          return w[0].toLowerCase() + w.slice(1).map(cap).join('');
        case 'pascal':
          return w.map(cap).join('');
        case 'snake':
          return w.map((x) => x.toLowerCase()).join('_');
        case 'constant':
          return w.map((x) => x.toUpperCase()).join('_');
        case 'kebab':
          return w.map((x) => x.toLowerCase()).join('-');
        case 'dot':
          return w.map((x) => x.toLowerCase()).join('.');
        case 'title':
          return w.map(cap).join(' ');
        case 'sentence':
          return [cap(w[0]), ...w.slice(1).map((x) => x.toLowerCase())].join(' ');
      }
    })
    .join('\n');
}

/* Number bases. */

export const BASES = [2, 8, 10, 16] as const;
export type Base = (typeof BASES)[number];

/** An integer typed in a base (`0x`, `0b`, `0o` prefixes, `_` and spaces ignored); throws. */
export function parseInteger(text: string, base: Base): bigint {
  let s = text
    .trim()
    .replace(/[_\s']/g, '')
    .toLowerCase();
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  const prefixes: Record<string, Base> = { '0x': 16, '0b': 2, '0o': 8 };
  let b: Base = base;
  if (prefixes[s.slice(0, 2)] && (base !== 16 || s.startsWith('0x'))) {
    b = prefixes[s.slice(0, 2)];
    s = s.slice(2);
  }
  const digits = '0123456789abcdef'.slice(0, b);
  if (!s || [...s].some((c) => !digits.includes(c))) throw { code: 'invalid-number' };
  const prefix = { 2: '0b', 8: '0o', 10: '', 16: '0x' }[b];
  const value = BigInt(prefix + s);
  return negative ? -value : value;
}

/** A value in every base, and as the signed / unsigned integers of the usual widths. */
export function integerForms(value: bigint) {
  const width = (bits: number) => {
    const mod = 1n << BigInt(bits);
    const unsigned = ((value % mod) + mod) % mod;
    const signed = unsigned >= mod / 2n ? unsigned - mod : unsigned;
    return { fits: value >= -(mod / 2n) && value < mod, unsigned, signed };
  };
  const group = (s: string, size: number) =>
    s.replace(new RegExp(`\\B(?=(.{${size}})+$)`, 'g'), ' ');
  const abs = value < 0n ? -value : value;
  const sign = value < 0n ? '-' : '';
  return {
    2: sign + group(abs.toString(2), 4),
    8: sign + abs.toString(8),
    10: sign + group(abs.toString(10), 3),
    16: sign + group(abs.toString(16).toUpperCase(), 4),
    widths: { 8: width(8), 16: width(16), 32: width(32), 64: width(64) },
  };
}

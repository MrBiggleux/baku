// Values met in code and configuration that say more than they show: a Unix timestamp or .NET
// ticks (a date), a JWT (its claims and expiry), a GUID (its version, the date of a v7), a
// Base64 string (its text), a `0x…` / `0b…` literal (its other bases). Found in a line at a
// column, for the editor's hover; decoding reuses the developer toolbox. Pure, tested.
import { base64Decode, decodeJwt, parseTimestamp } from '../devtools/encode';
import { describeGuid } from '../devtools/guid';

export type ValueKind = 'jwt' | 'guid' | 'integer' | 'timestamp' | 'base64';

export interface FoundValue {
  kind: ValueKind;
  text: string;
  start: number;
  end: number;
}

const YEAR_2000 = 946684800;
const YEAR_2100 = 4102444800;
/** Ticks of 1990-01-01 and 2100-01-01. */
const TICKS_MIN = 627667488000000000n;
const TICKS_MAX = 662380416000000000n;

/** A plausible moment: seconds or milliseconds between 2000 and 2100, or ticks of 1990-2100. */
export function plausibleTimestamp(digits: string): boolean {
  if (digits.length === 10) return Number(digits) >= YEAR_2000 && Number(digits) <= YEAR_2100;
  if (digits.length === 13)
    return Number(digits) >= YEAR_2000 * 1000 && Number(digits) <= YEAR_2100 * 1000;
  if (digits.length === 18) {
    const t = BigInt(digits);
    return t >= TICKS_MIN && t <= TICKS_MAX;
  }
  return false;
}

/** Printable text, mostly letters: what a Base64 string decodes to when it is text. */
function readable(text: string): boolean {
  if (!text) return false;
  for (const ch of text) {
    const n = ch.codePointAt(0)!;
    // Control characters (tab and line breaks aside) or the replacement character: binary.
    if ((n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 0xfffd) return false;
  }
  const letters = (text.match(/[\p{L}\p{N}\s.,:;!?'"(){}[\]/@_-]/gu) ?? []).length;
  return letters / text.length > 0.85;
}

/** The value under a column of a line (0-based), or `null`. */
export function valueAt(line: string, column: number): FoundValue | null {
  const around = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = 0;
    for (let m = re.exec(line); m; m = re.exec(line))
      if (column >= m.index && column <= m.index + m[0].length) return m;
    return null;
  };
  const jwt = around(/eyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/g);
  if (jwt) {
    try {
      decodeJwt(jwt[0]);
      return { kind: 'jwt', text: jwt[0], start: jwt.index, end: jwt.index + jwt[0].length };
    } catch {
      // Not one after all.
    }
  }
  const guid = around(
    /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
  );
  if (guid)
    return { kind: 'guid', text: guid[0], start: guid.index, end: guid.index + guid[0].length };
  const integer = around(/\b0[xX][0-9a-fA-F_]+[uUlL]*\b|\b0[bB][01_]+[uUlL]*\b/g);
  if (integer)
    return {
      kind: 'integer',
      text: integer[0],
      start: integer.index,
      end: integer.index + integer[0].length,
    };
  const stamp = around(/(?<![\w.])\d{10}(?:\d{3}|\d{8})?(?:[lL]|UL)?(?![\w.])/g);
  if (stamp && plausibleTimestamp(stamp[0].replace(/[lLuU]+$/, '')))
    return {
      kind: 'timestamp',
      text: stamp[0],
      start: stamp.index,
      end: stamp.index + stamp[0].length,
    };
  const b64 = around(/(?<=["'`>:= ]|^)[A-Za-z0-9+/]{16,}={0,2}(?=["'`<,; ]|$)/g);
  if (b64 && b64[0].length % 4 === 0 && /[a-z]/.test(b64[0]) && /[A-Z0-9+/=]/.test(b64[0])) {
    const decoded = base64Decode(b64[0]);
    if (decoded !== null && readable(decoded) && decoded !== b64[0])
      return { kind: 'base64', text: b64[0], start: b64.index, end: b64.index + b64[0].length };
  }
  return null;
}

/** What the hover says about a value. */
export type ValueInfo =
  | {
      kind: 'jwt';
      header: unknown;
      payload: unknown;
      times: { claim: string; date: Date }[];
      expired: boolean;
      notYetValid: boolean;
    }
  | { kind: 'guid'; version: number; variant: string; time?: Date }
  | { kind: 'integer'; value: bigint; decimal: string; hex: string; binary: string }
  | { kind: 'timestamp'; date: Date; unit: 'unix-seconds' | 'unix-ms' | 'ticks' }
  | { kind: 'base64'; text: string };

export function describeValue(found: FoundValue): ValueInfo | null {
  switch (found.kind) {
    case 'jwt': {
      const jwt = decodeJwt(found.text);
      return { kind: 'jwt', ...jwt };
    }
    case 'guid': {
      const g = describeGuid(found.text);
      return g
        ? {
            kind: 'guid',
            version: g.version,
            variant: g.variant,
            ...(g.time ? { time: g.time } : {}),
          }
        : null;
    }
    case 'integer': {
      const clean = found.text
        .replace(/[_uUlL]/g, '')
        .replace(/^0[xX]/, '0x')
        .replace(/^0[bB]/, '0b');
      const value = BigInt(clean);
      const binary = value.toString(2).replace(/\B(?=(\d{4})+(?!\d))/g, ' ');
      return {
        kind: 'integer',
        value,
        decimal: value.toString(10).replace(/\B(?=(\d{3})+(?!\d))/g, ' '),
        hex: `0x${value.toString(16).toUpperCase()}`,
        binary,
      };
    }
    case 'timestamp': {
      const parsed = parseTimestamp(found.text.replace(/[lLuU]+$/, ''));
      if (
        !parsed ||
        (parsed.kind !== 'unix-seconds' && parsed.kind !== 'unix-ms' && parsed.kind !== 'ticks')
      )
        return null;
      return { kind: 'timestamp', date: parsed.date, unit: parsed.kind };
    }
    case 'base64': {
      const text = base64Decode(found.text);
      return text === null ? null : { kind: 'base64', text };
    }
  }
}

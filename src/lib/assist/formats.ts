// Date and number formats: .NET's (`ToString("dd/MM/yyyy")`, `{price:C2}`, `"{0:N2}"`) and
// Angular's / AngularJS's pipes (`| date:'short'`, `| number:'1.2-2'`). Each format is cut
// into its specifiers (for the hover's explanation), previewed in a culture as .NET or Angular
// would write it (culture data from Intl; .NET's own patterns for the cultures of the UI), and
// checked for the classic slips: `mm` (minutes) for the month, `YYYY` (copied as is by .NET, a
// week-based year for Angular), `hh` without AM/PM. Pure, tested.

export type FormatKind = 'date' | 'number';

/* Cultures. */

export interface Culture {
  name: string;
  months: string[];
  monthsShort: string[];
  days: string[];
  daysShort: string[];
  am: string;
  pm: string;
  decimal: string;
  group: string;
  currency: string;
  dateSeparator: string;
  /** .NET's standard patterns of the culture. */
  patterns: { d: string; D: string; t: string; T: string; M: string; Y: string };
}

const PATTERNS: Record<string, Culture['patterns'] & { dateSeparator: string; currency: string }> =
  {
    'fr-FR': {
      d: 'dd/MM/yyyy',
      D: 'dddd d MMMM yyyy',
      t: 'HH:mm',
      T: 'HH:mm:ss',
      M: 'd MMMM',
      Y: 'MMMM yyyy',
      dateSeparator: '/',
      currency: 'EUR',
    },
    'en-US': {
      d: 'M/d/yyyy',
      D: 'dddd, MMMM d, yyyy',
      t: 'h:mm tt',
      T: 'h:mm:ss tt',
      M: 'MMMM d',
      Y: 'MMMM yyyy',
      dateSeparator: '/',
      currency: 'USD',
    },
    'en-GB': {
      d: 'dd/MM/yyyy',
      D: 'dddd d MMMM yyyy',
      t: 'HH:mm',
      T: 'HH:mm:ss',
      M: 'd MMMM',
      Y: 'MMMM yyyy',
      dateSeparator: '/',
      currency: 'GBP',
    },
    'sr-Latn-RS': {
      d: 'd.M.yyyy.',
      D: 'dddd, d. MMMM yyyy.',
      t: 'HH:mm',
      T: 'HH:mm:ss',
      M: 'd. MMMM',
      Y: 'MMMM yyyy.',
      dateSeparator: '.',
      currency: 'RSD',
    },
  };

const cultures = new Map<string, Culture>();

/** A culture's names and separators (Intl), with .NET's patterns for the UI's cultures. */
export function culture(name: string): Culture {
  const known = cultures.get(name);
  if (known) return known;
  const p = PATTERNS[name] ?? PATTERNS['en-US'];
  const names = (options: Intl.DateTimeFormatOptions, count: number, at: (i: number) => Date) =>
    Array.from({ length: count }, (_, i) =>
      new Intl.DateTimeFormat(name, { ...options, timeZone: 'UTC' }).format(at(i)),
    );
  const month = (i: number) => new Date(Date.UTC(2021, i, 15));
  // 3 January 2021 was a Sunday.
  const day = (i: number) => new Date(Date.UTC(2021, 0, 3 + i));
  const parts = new Intl.NumberFormat(name).formatToParts(1234567.5);
  const hour = (h: number) =>
    new Intl.DateTimeFormat(name, { hour: 'numeric', hour12: true, timeZone: 'UTC' })
      .formatToParts(new Date(Date.UTC(2021, 0, 1, h)))
      .find((x) => x.type === 'dayPeriod')?.value ?? (h < 12 ? 'AM' : 'PM');
  const c: Culture = {
    name,
    months: names({ month: 'long' }, 12, month),
    monthsShort: names({ month: 'short' }, 12, month),
    days: names({ weekday: 'long' }, 7, day),
    daysShort: names({ weekday: 'short' }, 7, day),
    am: hour(9),
    pm: hour(21),
    decimal: parts.find((x) => x.type === 'decimal')?.value ?? '.',
    group: parts.find((x) => x.type === 'group')?.value ?? ',',
    currency: p.currency,
    dateSeparator: p.dateSeparator,
    patterns: { d: p.d, D: p.D, t: p.t, T: p.T, M: p.M, Y: p.Y },
  };
  cultures.set(name, c);
  return c;
}

/* .NET dates. */

export interface FormatToken {
  /** The specifier (`dd`, `MMMM`, `N`, `0`) or `literal`. */
  key: string;
  text: string;
  start: number;
  end: number;
  /** A count (`fff`: 3), a precision (`N2`: 2). */
  n?: number;
}

const DATE_LETTERS = 'dfFghHKmMstyz';
const STANDARD_DATE = 'dDfFgGmMoOrRsStTuUyY';
const STANDARD_NUMBER = 'cCdDeEfFgGnNpPrRxXbB';

/** The tokens of a .NET custom date format (a one-letter format is a standard one). */
export function dotnetDateTokens(format: string): FormatToken[] {
  if (/^[a-zA-Z]$/.test(format)) return [{ key: `std:${format}`, text: format, start: 0, end: 1 }];
  const out: FormatToken[] = [];
  let i = 0;
  while (i < format.length) {
    const c = format[i];
    if (c === '"' || c === "'") {
      const close = format.indexOf(c, i + 1);
      const end = close < 0 ? format.length : close + 1;
      out.push({
        key: 'literal',
        text: format.slice(i + 1, close < 0 ? end : close),
        start: i,
        end,
      });
      i = end;
      continue;
    }
    if (c === '\\') {
      out.push({ key: 'literal', text: format[i + 1] ?? '', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (c === '%' && i + 1 < format.length) {
      i++;
      continue;
    }
    if (DATE_LETTERS.includes(c)) {
      let j = i;
      while (format[j] === c) j++;
      const n = j - i;
      const key =
        c === 'f' || c === 'F'
          ? c
          : c === 'd' || c === 'M'
            ? c.repeat(Math.min(n, 4))
            : c === 'y'
              ? n >= 5
                ? 'yyyyy'
                : c.repeat(n)
              : c === 'z' || c === 'g'
                ? c.repeat(Math.min(n, c === 'z' ? 3 : 2))
                : c === 'K'
                  ? 'K'
                  : c.repeat(Math.min(n, 2));
      out.push({ key, text: format.slice(i, j), start: i, end: j, n });
      i = j;
      continue;
    }
    if (c === ':' || c === '/') {
      out.push({
        key: c === ':' ? 'timeSeparator' : 'dateSeparator',
        text: c,
        start: i,
        end: i + 1,
      });
      i++;
      continue;
    }
    // Text copied as is, merged.
    const last = out[out.length - 1];
    if (last?.key === 'literal' && last.end === i && !/["'\\]/.test(format[last.start]))
      Object.assign(last, { text: last.text + c, end: i + 1 });
    else out.push({ key: 'literal', text: c, start: i, end: i + 1 });
    i++;
  }
  return out;
}

const pad = (n: number, width: number) => String(Math.abs(n)).padStart(width, '0');

function offsetOf(date: Date) {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes < 0 ? '-' : '+';
  return { sign, h: Math.floor(Math.abs(minutes) / 60), m: Math.abs(minutes) % 60 };
}

/** A date as .NET writes it with a format (local time; `u`, `R`, `U` in UTC). */
export function formatDotnetDate(date: Date, format: string, c: Culture): string {
  if (/^[a-zA-Z]$/.test(format)) {
    const p = c.patterns;
    const iso = `yyyy'-'MM'-'dd'T'HH':'mm':'ss`;
    const utc = new Date(date.getTime() + date.getTimezoneOffset() * 60000);
    switch (format) {
      case 'd':
      case 'D':
      case 't':
      case 'T':
        return formatDotnetDate(date, p[format], c);
      case 'f':
        return formatDotnetDate(date, `${p.D} ${p.t}`, c);
      case 'F':
        return formatDotnetDate(date, `${p.D} ${p.T}`, c);
      case 'g':
        return formatDotnetDate(date, `${p.d} ${p.t}`, c);
      case 'G':
        return formatDotnetDate(date, `${p.d} ${p.T}`, c);
      case 'm':
      case 'M':
        return formatDotnetDate(date, p.M, c);
      case 'y':
      case 'Y':
        return formatDotnetDate(date, p.Y, c);
      case 'o':
      case 'O':
        return formatDotnetDate(date, `${iso}'.'fffffffK`, c);
      case 's':
        return formatDotnetDate(date, iso, c);
      case 'u':
        return formatDotnetDate(utc, `yyyy'-'MM'-'dd HH':'mm':'ss'Z'`, c);
      case 'r':
      case 'R':
        return formatDotnetDate(utc, `ddd, dd MMM yyyy HH':'mm':'ss 'GMT'`, culture('en-US'));
      case 'U':
        return formatDotnetDate(utc, `${p.D} ${p.T}`, c);
      default:
        throw { code: 'format' };
    }
  }
  const o = offsetOf(date);
  const ms = date.getMilliseconds();
  const ticks = ms * 10000;
  return dotnetDateTokens(format)
    .map((tok) => {
      const n = tok.n ?? 1;
      switch (tok.key) {
        case 'd':
          return String(date.getDate());
        case 'dd':
          return pad(date.getDate(), 2);
        case 'ddd':
          return c.daysShort[date.getDay()];
        case 'dddd':
          return c.days[date.getDay()];
        case 'f':
          return String(ticks).padStart(7, '0').slice(0, n);
        case 'F':
          return String(ticks).padStart(7, '0').slice(0, n).replace(/0+$/, '');
        case 'g':
        case 'gg':
          return c.name.startsWith('fr') ? 'ap. J.-C.' : 'A.D.';
        case 'h':
          return String(date.getHours() % 12 || 12);
        case 'hh':
          return pad(date.getHours() % 12 || 12, 2);
        case 'H':
          return String(date.getHours());
        case 'HH':
          return pad(date.getHours(), 2);
        case 'K':
        case 'zzz':
          return `${o.sign}${pad(o.h, 2)}:${pad(o.m, 2)}`;
        case 'm':
          return String(date.getMinutes());
        case 'mm':
          return pad(date.getMinutes(), 2);
        case 'M':
          return String(date.getMonth() + 1);
        case 'MM':
          return pad(date.getMonth() + 1, 2);
        case 'MMM':
          return c.monthsShort[date.getMonth()];
        case 'MMMM':
          return c.months[date.getMonth()];
        case 's':
          return String(date.getSeconds());
        case 'ss':
          return pad(date.getSeconds(), 2);
        case 't':
          return (date.getHours() < 12 ? c.am : c.pm).slice(0, 1);
        case 'tt':
          return date.getHours() < 12 ? c.am : c.pm;
        case 'y':
          return String(date.getFullYear() % 100);
        case 'yy':
          return pad(date.getFullYear() % 100, 2);
        case 'yyy':
          return pad(date.getFullYear(), 3);
        case 'yyyy':
          return pad(date.getFullYear(), 4);
        case 'yyyyy':
          return pad(date.getFullYear(), n);
        case 'z':
          return `${o.sign}${o.h}`;
        case 'zz':
          return `${o.sign}${pad(o.h, 2)}`;
        case 'timeSeparator':
          return ':';
        case 'dateSeparator':
          return c.dateSeparator;
        default:
          return tok.text;
      }
    })
    .join('');
}

/* .NET numbers. */

/** The tokens of a .NET numeric format: a standard one (`N2`) or a custom one (`#,##0.00`). */
export function dotnetNumberTokens(format: string): FormatToken[] {
  const standard = /^([a-zA-Z])(\d{0,9})$/.exec(format);
  if (standard)
    return [
      {
        key: `std:${standard[1]}`,
        text: format,
        start: 0,
        end: format.length,
        ...(standard[2] ? { n: Number(standard[2]) } : {}),
      },
    ];
  const out: FormatToken[] = [];
  let i = 0;
  let seenDecimal = false;
  while (i < format.length) {
    const c = format[i];
    if (c === '"' || c === "'") {
      const close = format.indexOf(c, i + 1);
      const end = close < 0 ? format.length : close + 1;
      out.push({
        key: 'literal',
        text: format.slice(i + 1, close < 0 ? end : close),
        start: i,
        end,
      });
      i = end;
      continue;
    }
    if (c === '\\') {
      out.push({ key: 'literal', text: format[i + 1] ?? '', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (c === '0' || c === '#') {
      let j = i;
      while (format[j] === c) j++;
      out.push({
        key: c === '0' ? 'zero' : 'digit',
        text: format.slice(i, j),
        start: i,
        end: j,
        n: j - i,
      });
      i = j;
      continue;
    }
    const exponent = /^[eE][+-]?0+/.exec(format.slice(i));
    if (exponent) {
      out.push({ key: 'exponent', text: exponent[0], start: i, end: i + exponent[0].length });
      i += exponent[0].length;
      continue;
    }
    if (c === '.') {
      seenDecimal = true;
      out.push({ key: 'decimal', text: c, start: i, end: i + 1 });
    } else if (c === ',') {
      // Between digit placeholders: grouping; just before the point or the end: scaling.
      const rest = format.slice(i + 1);
      const scaling = !seenDecimal && !/^[#0,]*[#0]/.test(rest);
      out.push({ key: scaling ? 'scale' : 'group', text: c, start: i, end: i + 1 });
    } else if (c === '%') out.push({ key: 'percent', text: c, start: i, end: i + 1 });
    else if (c === '‰') out.push({ key: 'permille', text: c, start: i, end: i + 1 });
    else if (c === ';') {
      seenDecimal = false;
      out.push({ key: 'section', text: c, start: i, end: i + 1 });
    } else {
      const last = out[out.length - 1];
      if (last?.key === 'literal' && last.end === i && !/["'\\]/.test(format[last.start]))
        Object.assign(last, { text: last.text + c, end: i + 1 });
      else out.push({ key: 'literal', text: c, start: i, end: i + 1 });
    }
    i++;
  }
  return out;
}

function groupDigits(digits: string, sep: string) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** A number in fixed notation with `decimals` digits after the point, as digits (no sign). */
function fixed(value: number, decimals: number): { int: string; frac: string } {
  const [int, frac = ''] = Math.abs(value)
    .toFixed(Math.min(Math.max(decimals, 0), 100))
    .split('.');
  return { int, frac };
}

function standardNumber(value: number, letter: string, precision: number | undefined, c: Culture) {
  const upper = letter.toUpperCase();
  const sign = value < 0 ? '-' : '';
  switch (upper) {
    case 'C': {
      const digits = precision ?? 2;
      return new Intl.NumberFormat(c.name, {
        style: 'currency',
        currency: c.currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
    }
    case 'D': {
      if (!Number.isInteger(value)) throw { code: 'integer-only' };
      return sign + String(Math.abs(value)).padStart(precision ?? 0, '0');
    }
    case 'E': {
      const [mantissa, exponent] = Math.abs(value)
        .toExponential(precision ?? 6)
        .split('e');
      const e = Number(exponent);
      return `${sign}${mantissa.replace('.', c.decimal)}${letter === 'e' ? 'e' : 'E'}${e < 0 ? '-' : '+'}${pad(e, 3)}`;
    }
    case 'F': {
      const { int, frac } = fixed(value, precision ?? 2);
      return sign + int + (frac ? c.decimal + frac : '');
    }
    case 'N': {
      const { int, frac } = fixed(value, precision ?? 2);
      return sign + groupDigits(int, c.group) + (frac ? c.decimal + frac : '');
    }
    case 'P': {
      const digits = precision ?? 2;
      return new Intl.NumberFormat(c.name, {
        style: 'percent',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
    }
    case 'G':
    case 'R': {
      const text =
        precision && upper === 'G'
          ? Number(value.toPrecision(precision)).toString()
          : String(value);
      return text.replace('.', c.decimal).replace('e+', 'E+').replace('e-', 'E-');
    }
    case 'X': {
      if (!Number.isInteger(value)) throw { code: 'integer-only' };
      const hex = (value < 0 ? (value >>> 0).toString(16) : value.toString(16)).padStart(
        precision ?? 0,
        '0',
      );
      return letter === 'X' ? hex.toUpperCase() : hex;
    }
    case 'B': {
      if (!Number.isInteger(value)) throw { code: 'integer-only' };
      return (value < 0 ? value >>> 0 : value).toString(2).padStart(precision ?? 0, '0');
    }
    default:
      throw { code: 'format' };
  }
}

/** One section of a custom format applied to a value (sign handled by the caller). */
function customSection(value: number, tokens: FormatToken[], c: Culture): string {
  let v = Math.abs(value);
  const pointAt = tokens.findIndex((t) => t.key === 'decimal');
  const expAt = tokens.findIndex((t) => t.key === 'exponent');
  const intTokens = tokens.slice(0, pointAt < 0 ? (expAt < 0 ? tokens.length : expAt) : pointAt);
  const fracTokens =
    pointAt < 0 ? [] : tokens.slice(pointAt + 1, expAt < 0 ? tokens.length : expAt);
  const count = (list: FormatToken[], key: string) =>
    list.filter((t) => t.key === key).reduce((n, t) => n + (t.n ?? 1), 0);
  for (const t of tokens) {
    if (t.key === 'percent') v *= 100;
    if (t.key === 'permille') v *= 1000;
    if (t.key === 'scale') v /= 1000;
  }
  const minFrac = count(fracTokens, 'zero');
  const maxFrac = minFrac + count(fracTokens, 'digit');
  const minInt = count(intTokens, 'zero');
  const grouping = intTokens.some((t) => t.key === 'group');
  let exponentText = '';
  if (expAt >= 0) {
    const e =
      v === 0 ? 0 : Math.floor(Math.log10(v)) - Math.max(minInt + count(intTokens, 'digit') - 1, 0);
    v /= 10 ** e;
    const tok = tokens[expAt];
    const digits = (tok.text.match(/0/g) ?? []).length;
    const showPlus = tok.text.includes('+');
    exponentText = `${tok.text[0]}${e < 0 ? '-' : showPlus ? '+' : ''}${pad(e, digits)}`;
  }
  const { int, frac } = fixed(v, maxFrac);
  let fracDigits = frac;
  while (fracDigits.length > minFrac && fracDigits.endsWith('0'))
    fracDigits = fracDigits.slice(0, -1);
  let intDigits = int === '0' && minInt === 0 ? '' : int;
  intDigits = intDigits.padStart(minInt, '0');
  // The integer part: digits placed right to left in the placeholders, the extra ones in the
  // leftmost; grouping writes the number in one piece.
  let intText: string;
  const placeholders = intTokens.filter((t) => t.key === 'zero' || t.key === 'digit');
  if (grouping || !placeholders.length) {
    const before = intTokens
      .slice(
        0,
        intTokens.findIndex((t) => t.key === 'zero' || t.key === 'digit'),
      )
      .filter((t) => t.key === 'literal')
      .map((t) => t.text)
      .join('');
    const lastPlaceholder = intTokens.map((t) => t.key).lastIndexOf(placeholders.at(-1)?.key ?? '');
    const after = intTokens
      .slice(lastPlaceholder + 1)
      .filter((t) => t.key === 'literal' || t.key === 'percent' || t.key === 'permille')
      .map((t) => (t.key === 'percent' ? '%' : t.key === 'permille' ? '‰' : t.text))
      .join('');
    intText = before + (grouping ? groupDigits(intDigits, c.group) : intDigits) + after;
  } else {
    let rest = intDigits;
    const parts: string[] = [];
    const firstPlaceholder = intTokens.findIndex((t) => t.key === 'zero' || t.key === 'digit');
    for (let k = intTokens.length - 1; k >= 0; k--) {
      const t = intTokens[k];
      if (t.key === 'zero' || t.key === 'digit') {
        const width = t.n ?? 1;
        const take = k === firstPlaceholder ? rest : rest.slice(-width);
        rest = k === firstPlaceholder ? '' : rest.slice(0, Math.max(rest.length - width, 0));
        parts.unshift(t.key === 'zero' ? take.padStart(width, '0') : take);
      } else if (t.key === 'percent') parts.unshift('%');
      else if (t.key === 'permille') parts.unshift('‰');
      else if (t.key === 'literal') parts.unshift(t.text);
    }
    intText = parts.join('');
  }
  let fracText = '';
  let k = 0;
  for (const t of fracTokens) {
    if (t.key === 'zero' || t.key === 'digit')
      for (let n = 0; n < (t.n ?? 1); n++) {
        const d = fracDigits[k++];
        fracText += d ?? (t.key === 'zero' ? '0' : '');
      }
    else if (t.key === 'percent') fracText += '%';
    else if (t.key === 'permille') fracText += '‰';
    else if (t.key === 'literal') fracText += t.text;
  }
  const hasDigits = /\d/.test(fracText);
  const suffix = tokens
    .slice(expAt < 0 ? tokens.length : expAt + 1)
    .map((t) => (t.key === 'literal' ? t.text : t.key === 'percent' ? '%' : ''))
    .join('');
  return intText + (hasDigits ? c.decimal : '') + fracText + exponentText + suffix;
}

/** A number as .NET writes it with a format (`FormatException` codes thrown). */
export function formatDotnetNumber(value: number, format: string, c: Culture): string {
  const tokens = dotnetNumberTokens(format || 'G');
  if (tokens.length === 1 && tokens[0].key.startsWith('std:'))
    return standardNumber(value, tokens[0].key.slice(4), tokens[0].n, c);
  const sections: FormatToken[][] = [[]];
  for (const t of tokens) {
    if (t.key === 'section') sections.push([]);
    else sections[sections.length - 1].push(t);
  }
  if (value < 0 && sections.length > 1 && sections[1].length)
    return customSection(value, sections[1], c);
  if (value === 0 && sections.length > 2 && sections[2].length)
    return customSection(value, sections[2], c);
  const text = customSection(value, sections[0], c);
  return value < 0 && /[1-9]/.test(text) ? `-${text}` : text;
}

/* Which kind a .NET format is. */

const DATE_HINT =
  /(date|time|now|today|utc|birth|created|updated|modified|expires?|deadline|day|when|at|on|start|end)$/i;
const NUMBER_HINT =
  /(price|amount|total|count|qty|quantity|rate|ratio|percent|sum|cost|number|size|age|length|weight|score|balance|vat|tax|value|index)$/i;

/**
 * Whether a .NET format is for dates or numbers: from the format itself, else from the
 * receiver's name (`order.CreatedAt.ToString("d")`), else both.
 */
export function dotnetFormatKind(format: string, receiver = ''): FormatKind | 'both' {
  const name = /([A-Za-z_]\w*)\W*$/.exec(receiver)?.[1] ?? '';
  const standard = /^([a-zA-Z])(\d*)$/.exec(format);
  if (standard) {
    const [, letter, digits] = standard;
    const isDate = STANDARD_DATE.includes(letter) && !digits;
    const isNumber = STANDARD_NUMBER.includes(letter);
    if (isDate && !isNumber) return 'date';
    if (isNumber && !isDate) return 'number';
    if (DATE_HINT.test(name)) return 'date';
    if (NUMBER_HINT.test(name)) return 'number';
    return 'both';
  }
  const bare = format.replace(/"[^"]*"|'[^']*'|\\./g, '');
  if (/[0#]/.test(bare) && !/[yMdHhms]{2}/.test(bare)) return 'number';
  if (/[dfFghHKmMstyz]/.test(bare)) return 'date';
  return 'number';
}

/* Slips. */

export interface FormatWarning {
  code: 'minutes-for-month' | 'not-specifier' | 'twelve-hour' | 'week-year' | 'month-for-minutes';
  start: number;
  end: number;
  /** What was probably meant (`MM`, `yyyy`, `fff`). */
  suggestion?: string;
}

/** The slips of a .NET or Angular date format. */
export function dateFormatWarnings(format: string, flavour: 'dotnet' | 'angular'): FormatWarning[] {
  if (flavour === 'dotnet' && /^[a-zA-Z]$/.test(format)) return [];
  const out: FormatWarning[] = [];
  const bare = format.replace(/"[^"]*"|'[^']*'|\\./g, (m) => ' '.repeat(m.length));
  const hasTime = /[Hh]/.test(bare);
  const hasDate = /d|y/.test(bare);
  for (const m of bare.matchAll(/m+|M+|Y+|D+|S+|h+|H+/g)) {
    const text = m[0];
    const start = m.index!;
    const end = start + text.length;
    const letter = text[0];
    if (letter === 'm' && !hasTime && hasDate && text.length <= 2)
      out.push({ code: 'minutes-for-month', start, end, suggestion: 'M'.repeat(text.length) });
    else if (letter === 'M' && text.length <= 2 && hasTime) {
      // `HH:MM`: the month between hour and second.
      const before = bare.slice(Math.max(0, start - 2), start);
      if (/[Hh]\W?$/.test(before) || /^\W?s/.test(bare.slice(end, end + 2)))
        out.push({ code: 'month-for-minutes', start, end, suggestion: 'm'.repeat(text.length) });
    } else if (letter === 'Y')
      out.push(
        flavour === 'angular'
          ? { code: 'week-year', start, end, suggestion: 'y'.repeat(text.length) }
          : { code: 'not-specifier', start, end, suggestion: 'y'.repeat(text.length) },
      );
    else if (letter === 'D' && flavour === 'dotnet')
      out.push({ code: 'not-specifier', start, end, suggestion: 'd'.repeat(text.length) });
    else if (letter === 'D' && flavour === 'angular')
      out.push({ code: 'not-specifier', start, end, suggestion: 'd'.repeat(text.length) });
    else if (letter === 'S' && flavour === 'dotnet')
      out.push({ code: 'not-specifier', start, end, suggestion: 'f'.repeat(text.length) });
    else if (letter === 'h' && !(flavour === 'dotnet' ? /t/.test(bare) : /a/.test(bare)))
      out.push({ code: 'twelve-hour', start, end, suggestion: 'H'.repeat(text.length) });
  }
  return out;
}

/* Angular. */

export const ANGULAR_DATE_PRESETS = [
  'short',
  'medium',
  'long',
  'full',
  'shortDate',
  'mediumDate',
  'longDate',
  'fullDate',
  'shortTime',
  'mediumTime',
  'longTime',
  'fullTime',
] as const;

const PRESET_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  short: { dateStyle: 'short', timeStyle: 'short' },
  medium: { dateStyle: 'medium', timeStyle: 'medium' },
  long: { dateStyle: 'long', timeStyle: 'long' },
  full: { dateStyle: 'full', timeStyle: 'full' },
  shortDate: { dateStyle: 'short' },
  mediumDate: { dateStyle: 'medium' },
  longDate: { dateStyle: 'long' },
  fullDate: { dateStyle: 'full' },
  shortTime: { timeStyle: 'short' },
  mediumTime: { timeStyle: 'medium' },
  longTime: { timeStyle: 'long' },
  fullTime: { timeStyle: 'full' },
};

/** The tokens of an Angular date format (`dd/MM/y HH:mm`, `'le' d`). */
export function angularDateTokens(format: string): FormatToken[] {
  if (PRESET_STYLES[format])
    return [{ key: `preset:${format}`, text: format, start: 0, end: format.length }];
  const out: FormatToken[] = [];
  for (const m of format.matchAll(
    /'(?:[^']|'')*'?|([GyYMLwWdEaBbhHmsSZz])\1*|[^'GyYMLwWdEaBbhHmsSZz]+/g,
  )) {
    const text = m[0];
    const start = m.index!;
    if (text.startsWith("'")) {
      out.push({
        key: 'literal',
        text: text.slice(1, -1).replace(/''/g, "'"),
        start,
        end: start + text.length,
      });
      continue;
    }
    if (m[1]) {
      const letter = m[1];
      const n = text.length;
      out.push({ key: letter.repeat(Math.min(n, 5)), text, start, end: start + n, n });
      continue;
    }
    out.push({ key: 'literal', text, start, end: start + text.length });
  }
  return out;
}

/** A date as Angular's date pipe writes it (presets through Intl, close to Angular's CLDR). */
export function formatAngularDate(date: Date, format: string, locale: string): string {
  const preset = PRESET_STYLES[format || 'mediumDate'];
  if (preset) return new Intl.DateTimeFormat(locale, preset).format(date);
  const c = culture(locale);
  const o = offsetOf(date);
  return angularDateTokens(format)
    .map((tok) => {
      const n = tok.n ?? 1;
      const letter = tok.key[0];
      switch (letter) {
        case 'y':
        case 'Y':
          return n === 2 ? pad(date.getFullYear() % 100, 2) : pad(date.getFullYear(), n);
        case 'M':
        case 'L':
          return n === 1
            ? String(date.getMonth() + 1)
            : n === 2
              ? pad(date.getMonth() + 1, 2)
              : n === 3
                ? c.monthsShort[date.getMonth()]
                : n === 4
                  ? c.months[date.getMonth()]
                  : c.months[date.getMonth()].slice(0, 1).toUpperCase();
        case 'd':
          return n === 1 ? String(date.getDate()) : pad(date.getDate(), 2);
        case 'E':
          return n <= 3
            ? c.daysShort[date.getDay()]
            : n === 4
              ? c.days[date.getDay()]
              : c.days[date.getDay()].slice(0, n === 5 ? 1 : 2);
        case 'a':
          return date.getHours() < 12 ? c.am : c.pm;
        case 'h':
          return n === 1 ? String(date.getHours() % 12 || 12) : pad(date.getHours() % 12 || 12, 2);
        case 'H':
          return n === 1 ? String(date.getHours()) : pad(date.getHours(), 2);
        case 'm':
          return n === 1 ? String(date.getMinutes()) : pad(date.getMinutes(), 2);
        case 's':
          return n === 1 ? String(date.getSeconds()) : pad(date.getSeconds(), 2);
        case 'S':
          return pad(date.getMilliseconds(), 3).slice(0, n);
        case 'Z':
          return n <= 3
            ? `${o.sign}${pad(o.h, 2)}${pad(o.m, 2)}`
            : `GMT${o.sign}${pad(o.h, 2)}:${pad(o.m, 2)}`;
        case 'z':
          return `GMT${o.sign}${o.h}${o.m ? `:${pad(o.m, 2)}` : ''}`;
        case 'G':
          return n === 4
            ? c.name.startsWith('fr')
              ? 'après Jésus-Christ'
              : 'Anno Domini'
            : c.name.startsWith('fr')
              ? 'ap. J.-C.'
              : 'AD';
        case 'w': {
          const jan1 = new Date(date.getFullYear(), 0, 1);
          const week = Math.ceil(
            ((date.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7,
          );
          return n === 1 ? String(week) : pad(week, 2);
        }
        default:
          return tok.text;
      }
    })
    .join('');
}

/** Angular's `digitsInfo` (`{minInt}.{minFrac}-{maxFrac}`), or `null` when malformed. */
export function parseDigitsInfo(
  text: string,
): { minInt: number; minFrac: number; maxFrac: number } | null {
  const m = /^(\d+)?(?:\.(\d+)?(?:-(\d+))?)?$/.exec(text.trim());
  if (!m || !text.trim()) return null;
  const minInt = Number(m[1] ?? 1);
  const minFrac = Number(m[2] ?? 0);
  const maxFrac = Number(m[3] ?? Math.max(minFrac, 3));
  if (maxFrac < minFrac) return null;
  return { minInt, minFrac, maxFrac };
}

/** A value as Angular's number, currency or percent pipe writes it. */
export function formatAngularNumber(
  value: number,
  pipe: 'number' | 'currency' | 'percent',
  digitsInfo: string,
  locale: string,
  currency = 'USD',
): string {
  const d = digitsInfo
    ? parseDigitsInfo(digitsInfo)
    : pipe === 'currency'
      ? { minInt: 1, minFrac: 2, maxFrac: 2 }
      : pipe === 'percent'
        ? { minInt: 1, minFrac: 0, maxFrac: 0 }
        : { minInt: 1, minFrac: 0, maxFrac: 3 };
  if (!d) throw { code: 'digits-info' };
  return new Intl.NumberFormat(locale, {
    ...(pipe === 'currency'
      ? { style: 'currency', currency }
      : pipe === 'percent'
        ? { style: 'percent' }
        : {}),
    minimumIntegerDigits: Math.max(d.minInt, 1),
    minimumFractionDigits: d.minFrac,
    maximumFractionDigits: d.maxFrac,
  }).format(value);
}

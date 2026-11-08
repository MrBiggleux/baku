// Date and number formats in the code: .NET's `ToString("…")`, `ParseExact(s, "…")`, the
// holes of interpolated strings (`$"{order.Total:C2}"`) and of composite formats
// (`string.Format`, `Console.WriteLine`, `logger.LogInformation("{Day:dddd}")`,
// `DataFormatString`), and Angular's / AngularJS's `date`, `number`, `currency` and `percent`
// pipes (templates and inline templates). The hover previews the result in the UI's culture
// and explains each specifier; the classic slips are underlined (`mm` for the month, `YYYY`,
// `hh` without AM/PM); the completion proposes the usual formats with their preview.
import { currentLocale, t } from '../i18n';
import {
  angularDateTokens,
  ANGULAR_DATE_PRESETS,
  culture,
  dateFormatWarnings,
  dotnetDateTokens,
  dotnetFormatKind,
  dotnetNumberTokens,
  formatAngularDate,
  formatAngularNumber,
  formatDotnetDate,
  formatDotnetNumber,
  parseDigitsInfo,
  type FormatKind,
  type FormatToken,
} from '../lib/assist/formats';
import { argumentIndex, enclosingCall } from '../lib/regex/locate';
import {
  code,
  codeStrings,
  followMarkers,
  md,
  offsetIn,
  perVersion,
  plainString,
  rangeOf,
  type CodeString,
} from './assistShared';
import { monaco } from './monaco';

const OWNER = 'baku-formats';
const C_SHARP = ['csharp', 'csharp-scratch'];
const TEMPLATES = ['html', 'angular-html', 'typescript', 'angular-ts'];
const LANGUAGES = [...C_SHARP, ...TEMPLATES];

type Found =
  | {
      flavour: 'dotnet';
      kind: FormatKind | 'both';
      string: CodeString;
      /** Decoded indices of the format in the string. */
      from: number;
      to: number;
      format: string;
    }
  | {
      flavour: 'angular';
      pipe: 'date' | 'number' | 'percent' | 'currency' | 'currencyCode';
      string: CodeString;
      from: number;
      to: number;
      format: string;
      currency?: string;
    };

const COMPOSITE =
  /(?:^|\.)(Format|AppendFormat|Write|WriteLine|Log\w*|Information|Debug|Warning|Error|Fatal|Verbose|Critical|Trace)$/;

/** The format parts of the holes of a composite or interpolated string (`{x,10:N2}`). */
function holes(
  text: string,
  interpolated: boolean,
): { from: number; to: number; receiver: string }[] {
  const out: { from: number; to: number; receiver: string }[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    if (text[i + 1] === '{') {
      i++;
      continue;
    }
    let depth = 0;
    let colon = -1;
    let quote: string | null = null;
    let j = i + 1;
    for (; j < text.length; j++) {
      const c = text[j];
      if (quote) {
        if (c === '\\') j++;
        else if (c === quote) quote = null;
        continue;
      }
      if (interpolated && (c === '"' || c === "'")) quote = c;
      else if (c === '(' || c === '[' || (c === '{' && interpolated)) depth++;
      else if (c === ')' || c === ']') depth--;
      else if (c === '}') {
        if (depth === 0) break;
        depth--;
      } else if (
        c === ':' &&
        depth === 0 &&
        colon < 0 &&
        text[j + 1] !== ':' &&
        text[j - 1] !== ':'
      )
        colon = j;
    }
    if (j >= text.length) break;
    if (colon > 0)
      out.push({
        from: colon + 1,
        to: j,
        receiver: text.slice(i + 1, colon).replace(/,\s*-?\d+\s*$/, ''),
      });
    i = j;
  }
  return out;
}

const formatsOf = perVersion((model): Found[] => {
  const text = model.getValue();
  const language = model.getLanguageId();
  const out: Found[] = [];
  if (C_SHARP.includes(language)) {
    for (const s of codeStrings(text, language)) {
      const decoded = s.decoded.text;
      if (s.interpolated) {
        if (s.encoding === 'cs-raw') continue;
        for (const h of holes(decoded, true))
          out.push({
            flavour: 'dotnet',
            kind: dotnetFormatKind(decoded.slice(h.from, h.to), h.receiver),
            string: s,
            from: h.from,
            to: h.to,
            format: decoded.slice(h.from, h.to),
          });
        continue;
      }
      const before = text.slice(Math.max(0, s.start - 40), s.start);
      const call = enclosingCall(text, s.start);
      const index = call ? argumentIndex(text, call.open, s.start) : -1;
      const whole = (kind: FormatKind | 'both') =>
        out.push({
          flavour: 'dotnet',
          kind,
          string: s,
          from: 0,
          to: decoded.length,
          format: decoded,
        });
      if (call && /(?:^|\.)ToString$/.test(call.name) && index === 0) {
        const receiver = text
          .slice(Math.max(0, call.open - 80), call.open)
          .replace(/\.\s*ToString\s*$/, '');
        whole(dotnetFormatKind(decoded, receiver));
      } else if (call && /(?:^|\.)(Try)?ParseExact$/.test(call.name) && index === 1) whole('date');
      else if (/DataFormatString\s*=\s*$/.test(before) || (call && COMPOSITE.test(call.name)))
        for (const h of holes(decoded, false))
          out.push({
            flavour: 'dotnet',
            kind: dotnetFormatKind(decoded.slice(h.from, h.to), h.receiver),
            string: s,
            from: h.from,
            to: h.to,
            format: decoded.slice(h.from, h.to),
          });
    }
    return out;
  }
  const PIPE =
    /\|\s*(date|number|currency|percent)\s*:\s*(['"])([^'"\n]*)\2(?:\s*:\s*(['"])([^'"\n]*)\4)?(?:\s*:\s*(['"])([^'"\n]*)\6)?/g;
  for (const m of text.matchAll(PIPE)) {
    const pipe = m[1] as 'date' | 'number' | 'currency' | 'percent';
    const argAt = (k: number) => {
      // Offset of the k-th quoted argument's content.
      const at = m.index!;
      let seen = 0;
      for (let i = 0; i < m[0].length; i++) {
        const c = m[0][i];
        if (c === "'" || c === '"') {
          seen++;
          if (seen === 2 * k - 1) return at + i + 1;
        }
      }
      return at;
    };
    const arg = (
      k: number,
      content: string | undefined,
      kind: 'date' | 'number' | 'percent' | 'currency' | 'currencyCode',
    ) => {
      if (content === undefined) return;
      out.push({
        flavour: 'angular',
        pipe: kind,
        string: plainString(argAt(k), content),
        from: 0,
        to: content.length,
        format: content,
        ...(pipe === 'currency' ? { currency: m[3] } : {}),
      });
    };
    if (pipe === 'currency') {
      arg(1, m[3], 'currencyCode');
      arg(3, m[7], 'currency');
    } else arg(1, m[3], pipe);
  }
  return out;
});

const foundAt = (model: monaco.editor.ITextModel, offset: number) =>
  formatsOf(model).find(
    (f) => offset >= offsetIn(f.string, f.from) && offset <= offsetIn(f.string, f.to),
  );

/* Markers. */

followMarkers(OWNER, LANGUAGES, (model) => {
  const markers: monaco.editor.IMarkerData[] = [];
  const source = t('assist.formats.source');
  for (const f of formatsOf(model)) {
    const range = (start: number, end: number) =>
      rangeOf(model, offsetIn(f.string, f.from + start), offsetIn(f.string, f.from + end));
    const isDate =
      (f.flavour === 'dotnet' && f.kind === 'date') ||
      (f.flavour === 'angular' && f.pipe === 'date');
    if (isDate)
      for (const w of dateFormatWarnings(f.format, f.flavour))
        markers.push({
          severity:
            w.code === 'twelve-hour' ? monaco.MarkerSeverity.Info : monaco.MarkerSeverity.Warning,
          message: t(`assist.formats.warnings.${w.code}`, {
            text: f.format.slice(w.start, w.end),
            suggestion: w.suggestion ?? '',
          }),
          source,
          code: w.code,
          ...range(w.start, w.end),
        });
    if (
      f.flavour === 'angular' &&
      (f.pipe === 'number' || f.pipe === 'percent' || f.pipe === 'currency') &&
      f.format &&
      !parseDigitsInfo(f.format)
    )
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: t('assist.formats.badDigits', { text: f.format }),
        source,
        ...range(0, f.format.length),
      });
  }
  return markers;
});

/* Previews and explanations. */

/** The culture of the UI as .NET names it. */
const uiCulture = () => currentLocale();

/** A sample value suited to a numeric format (an integer for `D` / `X`, a ratio for `P`). */
function sampleNumber(format: string): number {
  if (/^[dDxXbB]\d*$/.test(format)) return format.toLowerCase().startsWith('x') ? 255 : 1234;
  if (/^[pP]\d*$/.test(format) || /%|‰/.test(format.replace(/'[^']*'|"[^"]*"/g, ''))) return 0.256;
  return 1234.5678;
}

function previewNumber(format: string): string[] {
  const c = culture(uiCulture());
  const value = sampleNumber(format);
  const values = format.includes(';') ? [value, -value, 0] : [value];
  return values.map((v) => {
    try {
      return `${code(String(v))} → ${code(formatDotnetNumber(v, format, c))}`;
    } catch {
      return `${code(String(v))} → ⚠ ${md(t('assist.formats.cannotFormat'))}`;
    }
  });
}

function previewDate(format: string): string {
  try {
    return code(formatDotnetDate(new Date(), format, culture(uiCulture())));
  } catch {
    return `⚠ ${md(t('assist.formats.cannotFormat'))}`;
  }
}

type Tr = (key: string, params?: Record<string, string | number>) => string;
const tr = t as unknown as Tr;

/** Explanation of a .NET date token; `std:d` with the culture's pattern. */
function dateTokenText(tok: FormatToken): string {
  if (tok.key.startsWith('std:')) {
    const letter = tok.key.slice(4);
    const k = /^[mory]$/.test(letter) ? letter.toUpperCase() : letter;
    const p = culture(uiCulture()).patterns as Record<string, string>;
    return tr(`assist.formats.dotnetDate.std.${k}`, { pattern: p[k] ?? '' });
  }
  if (tok.key === 'literal') return tr('assist.formats.literal', { text: tok.text });
  return tr(`assist.formats.dotnetDate.${tok.key}`, { n: tok.n ?? 1 });
}

function numberTokenText(tok: FormatToken): string {
  if (tok.key.startsWith('std:')) {
    const letter = tok.key.slice(4).toUpperCase();
    const text = tr(`assist.formats.dotnetNumber.std.${letter}`);
    return tok.n !== undefined ? `${text}, ${tr('assist.formats.precision', { n: tok.n })}` : text;
  }
  if (tok.key === 'literal') return tr('assist.formats.literal', { text: tok.text });
  return tr(`assist.formats.dotnetNumber.${tok.key}`, { n: tok.n ?? 1 });
}

/** Angular tokens explained with the .NET ones of the same meaning. */
const ANGULAR_AS_DOTNET: Record<string, string> = {
  y: 'yyyy',
  yy: 'yy',
  yyy: 'yyyy',
  yyyy: 'yyyy',
  yyyyy: 'yyyyy',
  M: 'M',
  MM: 'MM',
  MMM: 'MMM',
  MMMM: 'MMMM',
  MMMMM: 'MMMM',
  L: 'M',
  LL: 'MM',
  LLL: 'MMM',
  LLLL: 'MMMM',
  d: 'd',
  dd: 'dd',
  E: 'ddd',
  EE: 'ddd',
  EEE: 'ddd',
  EEEE: 'dddd',
  EEEEE: 'ddd',
  a: 'tt',
  h: 'h',
  hh: 'hh',
  H: 'H',
  HH: 'HH',
  m: 'm',
  mm: 'mm',
  s: 's',
  ss: 'ss',
  Z: 'zzz',
  ZZ: 'zzz',
  ZZZ: 'zzz',
  ZZZZ: 'zzz',
  ZZZZZ: 'zzz',
  z: 'zzz',
  G: 'g',
};

function angularTokenText(tok: FormatToken): string {
  if (tok.key.startsWith('preset:')) return tr('assist.formats.angularPreset', { name: tok.text });
  if (tok.key === 'literal') return tr('assist.formats.literal', { text: tok.text });
  const letter = tok.key[0];
  if (letter === 'S') return tr('assist.formats.dotnetDate.f', { n: tok.n ?? 1 });
  if (letter === 'w') return tr('assist.formats.week');
  if (letter === 'Y') return tr('assist.formats.weekYear');
  const same = ANGULAR_AS_DOTNET[tok.key];
  return same
    ? tr(`assist.formats.dotnetDate.${same}`, { n: tok.n ?? 1 })
    : tr('assist.formats.unknownToken');
}

const tokenLines = (tokens: FormatToken[], explain: (tok: FormatToken) => string) =>
  tokens
    .filter((tok) => tok.key !== 'literal' || tok.text.trim())
    .map((tok) => `- ${code(tok.key === 'literal' ? tok.text : tok.text)} ${md(explain(tok))}`)
    .join('\n');

/** The slips of a date format, for the hover. */
function warningLines(format: string, flavour: 'dotnet' | 'angular'): string[] {
  const lines = dateFormatWarnings(format, flavour).map(
    (w) =>
      `- ⚠ ${md(t(`assist.formats.warnings.${w.code}`, { text: format.slice(w.start, w.end), suggestion: w.suggestion ?? '' }))}`,
  );
  return lines.length ? [lines.join('\n')] : [];
}

function hoverFor(model: monaco.editor.ITextModel, offset: number): monaco.languages.Hover | null {
  const f = foundAt(model, offset);
  if (!f) return null;
  const range = rangeOf(model, offsetIn(f.string, f.from), offsetIn(f.string, f.to));
  const locale = uiCulture();
  const parts: string[] = [];
  const previewLabel = md(t('assist.formats.preview', { culture: locale }));
  if (f.flavour === 'dotnet') {
    if (f.kind === 'date' || f.kind === 'both') {
      parts.push(
        `**${md(t('assist.formats.dotnetDateTitle'))}** · ${previewLabel} ${previewDate(f.format)}`,
      );
      parts.push(tokenLines(dotnetDateTokens(f.format), dateTokenText));
      if (f.kind === 'date') parts.push(...warningLines(f.format, 'dotnet'));
    }
    if (f.kind === 'number' || f.kind === 'both') {
      parts.push(
        `**${md(t('assist.formats.dotnetNumberTitle'))}** · ${previewLabel}\n${previewNumber(
          f.format,
        )
          .map((l) => `- ${l}`)
          .join('\n')}`,
      );
      parts.push(tokenLines(dotnetNumberTokens(f.format), numberTokenText));
    }
    if (f.kind === 'both') parts.push(`*${md(t('assist.formats.both'))}*`);
  } else if (f.pipe === 'date') {
    let preview: string;
    try {
      preview = code(formatAngularDate(new Date(), f.format, locale));
    } catch {
      preview = `⚠ ${md(t('assist.formats.cannotFormat'))}`;
    }
    parts.push(`**${md(t('assist.formats.angularDateTitle'))}** · ${previewLabel} ${preview}`);
    parts.push(tokenLines(angularDateTokens(f.format), angularTokenText));
    parts.push(...warningLines(f.format, 'angular'));
  } else if (f.pipe === 'currencyCode') {
    let preview: string;
    try {
      preview = code(formatAngularNumber(1234.5678, 'currency', '', locale, f.format || 'USD'));
    } catch {
      preview = `⚠ ${md(t('assist.formats.cannotFormat'))}`;
    }
    parts.push(
      `**${md(t('assist.formats.currencyTitle', { code: f.format }))}** · ${previewLabel} ${preview}`,
    );
  } else {
    const d = parseDigitsInfo(f.format);
    const value = f.pipe === 'percent' ? 0.256 : 1234.5678;
    let preview: string;
    try {
      preview = code(formatAngularNumber(value, f.pipe, f.format, locale, f.currency || 'USD'));
    } catch {
      preview = `⚠ ${md(t('assist.formats.cannotFormat'))}`;
    }
    parts.push(
      `**${md(t('assist.formats.digitsTitle'))}** · ${previewLabel} ${code(String(value))} → ${preview}`,
    );
    parts.push(
      d
        ? md(t('assist.formats.digits', d))
        : `⚠ ${md(t('assist.formats.badDigits', { text: f.format }))}`,
    );
  }
  return { range, contents: [{ value: parts.join('\n\n') }] };
}

/* Completion. */

const DOTNET_DATES = [
  'd',
  'D',
  'f',
  'g',
  'G',
  'M',
  'O',
  's',
  't',
  'T',
  'u',
  'Y',
  'dd/MM/yyyy',
  'yyyy-MM-dd',
  'dd/MM/yyyy HH:mm',
  'HH:mm',
  'HH:mm:ss',
  'dddd d MMMM yyyy',
  'MMMM yyyy',
  "yyyy-MM-dd'T'HH:mm:ss",
];
const DOTNET_NUMBERS = [
  'C',
  'C0',
  'N0',
  'N2',
  'F2',
  'P0',
  'P1',
  'D4',
  'X',
  'E2',
  '0.00',
  '#,##0.00',
  '0.##',
  '0%',
  '#,##0;(#,##0);-',
];
const ANGULAR_DATES = [
  ...ANGULAR_DATE_PRESETS,
  'dd/MM/y',
  'dd/MM/y HH:mm',
  'y-MM-dd',
  'HH:mm',
  'EEEE d MMMM y',
  'MMMM y',
];
const ANGULAR_DIGITS = ['1.0-0', '1.2-2', '1.0-2', '1.1-1', '2.0-0', '3.0-0'];

function preview(
  kind: 'dotnet-date' | 'dotnet-number' | 'angular-date' | 'angular-digits',
  format: string,
  pipe = 'number',
): string {
  const locale = uiCulture();
  try {
    if (kind === 'dotnet-date') return formatDotnetDate(new Date(), format, culture(locale));
    if (kind === 'dotnet-number')
      return formatDotnetNumber(sampleNumber(format), format, culture(locale));
    if (kind === 'angular-date') return formatAngularDate(new Date(), format, locale);
    return formatAngularNumber(
      pipe === 'percent' ? 0.256 : 1234.5678,
      pipe as 'number',
      format,
      locale,
    );
  } catch {
    return '';
  }
}

const completions: monaco.languages.CompletionItemProvider = {
  triggerCharacters: ['"', "'", ':'],
  provideCompletionItems(model, position) {
    const offset = model.getOffsetAt(position);
    const found = foundAt(model, offset);
    if (!found) return { suggestions: [] };
    const range = rangeOf(
      model,
      offsetIn(found.string, found.from),
      offsetIn(found.string, found.to),
    );
    const items: { label: string; kind: Parameters<typeof preview>[0]; pipe?: string }[] = [];
    if (found.flavour === 'dotnet') {
      if (found.kind !== 'number')
        items.push(...DOTNET_DATES.map((label) => ({ label, kind: 'dotnet-date' as const })));
      if (found.kind !== 'date')
        items.push(...DOTNET_NUMBERS.map((label) => ({ label, kind: 'dotnet-number' as const })));
    } else if (found.pipe === 'date')
      items.push(...ANGULAR_DATES.map((label) => ({ label, kind: 'angular-date' as const })));
    else if (found.pipe !== 'currencyCode') {
      const pipe = found.pipe;
      items.push(
        ...ANGULAR_DIGITS.map((label) => ({ label, kind: 'angular-digits' as const, pipe })),
      );
    }
    return {
      suggestions: items.map((item, k) => ({
        label: { label: item.label, description: preview(item.kind, item.label, item.pipe) },
        kind: monaco.languages.CompletionItemKind.Value,
        detail: preview(item.kind, item.label, item.pipe),
        insertText: item.label,
        filterText: item.label,
        range,
        sortText: `!${String(k).padStart(3, '0')}`,
      })),
    };
  },
};

for (const language of LANGUAGES) {
  monaco.languages.registerHoverProvider(language, {
    provideHover: (model, position) => hoverFor(model, model.getOffsetAt(position)),
  });
  monaco.languages.registerCompletionItemProvider(language, completions);
}

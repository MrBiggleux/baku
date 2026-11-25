// What the typing aids of the editor share (editor/connectionStrings.ts, cron.ts, formats.ts,
// translations.ts, values.ts): the strings of a document with their decoded text and where
// each character is, Markdown escaping for hovers, ranges from offsets, markers that follow a
// document's edits, and dates written in the UI's language.
import { currentLocale } from '../i18n';
import { decodeLiteral, type Decoded, type LiteralEncoding } from '../lib/regex/literal';
import { csharpLiterals, scriptLiterals, type Literal } from '../lib/regex/locate';
import { useWorkspace } from '../store/workspace';
import { monaco } from './monaco';

/** Longest document the aids read (a minified bundle is skipped). */
export const MAX_TEXT = 1_000_000;

export const tabOf = (model: monaco.editor.ITextModel) => ({
  tabId: model.uri.authority,
  path: model.uri.path.replace(/^\//, ''),
});

export const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? null;

export const folderOf = (location: string) =>
  location.includes('/') ? location.slice(0, location.lastIndexOf('/')) : '';

export function rangeOf(model: monaco.editor.ITextModel, start: number, end: number) {
  const a = model.getPositionAt(start);
  const b = model.getPositionAt(Math.max(end, start));
  return new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
}

/** Markdown text, its specials escaped. */
export const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');

/** A code span that holds any backtick (and no line break). */
export const code = (s: string) => {
  const flat = s.replace(/\n/g, ' ');
  const ticks = '`'.repeat(Math.max(1, ...[...flat.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${ticks}${flat.startsWith('`') || flat.endsWith('`') ? ' ' : ''}${flat}${flat.startsWith('`') || flat.endsWith('`') ? ' ' : ''}${ticks}`;
};

/** A string of a document, decoded: `text[i]` is at `contentStart + decoded.map[i]`. */
export interface CodeString extends Literal {
  decoded: Decoded;
}

const C_SHARP = new Set(['csharp', 'csharp-scratch']);
const SCRIPT = new Set([
  'typescript',
  'angular-ts',
  'javascript',
  'typescriptreact',
  'javascriptreact',
  'json',
  'jsonc',
]);

/** The string literals of a C#, script or JSON document (interpolated ones included). */
export function codeStrings(text: string, language: string): CodeString[] {
  const literals = C_SHARP.has(language)
    ? csharpLiterals(text)
    : SCRIPT.has(language)
      ? scriptLiterals(text).filter((l) => l.encoding !== 'js-regex')
      : [];
  return literals.map((lit) => ({
    ...lit,
    decoded: decodeLiteral(text.slice(lit.contentStart, lit.contentEnd), lit.encoding),
  }));
}

/** An HTML / XML attribute value as a string (`connectionString="…"`). */
export function attributeString(start: number, content: string): CodeString {
  const encoding: LiteralEncoding = 'html-attr';
  return {
    start: start - 1,
    contentStart: start,
    contentEnd: start + content.length,
    end: start + content.length + 1,
    encoding,
    interpolated: false,
    decoded: decodeLiteral(content, encoding),
  };
}

/** The document offset of a decoded string's character. */
export const offsetIn = (s: CodeString, index: number) =>
  s.contentStart + s.decoded.map[Math.min(Math.max(index, 0), s.decoded.map.length - 1)];

/** The decoded index of a document offset inside a string. */
export function indexIn(s: CodeString, offset: number): number {
  const at = offset - s.contentStart;
  const k = s.decoded.map.findIndex((m) => m >= at);
  return k < 0 ? s.decoded.text.length : k;
}

export const stringAt = <T extends { contentStart: number; contentEnd: number }>(
  list: readonly T[],
  offset: number,
) => list.find((s) => offset >= s.contentStart && offset <= s.contentEnd);

/** A model's derived data, computed once per version. */
export function perVersion<T>(compute: (model: monaco.editor.ITextModel) => T) {
  const cache = new WeakMap<monaco.editor.ITextModel, { version: number; value: T }>();
  return (model: monaco.editor.ITextModel): T => {
    const known = cache.get(model);
    if (known && known.version === model.getVersionId()) return known.value;
    const value = compute(model);
    cache.set(model, { version: model.getVersionId(), value });
    return value;
  };
}

/**
 * Markers of an owner that follow the edits of the documents of some languages (400 ms after
 * the last one); `refresh` asks again for a model (a file the markers depend on changed).
 */
export function followMarkers(
  owner: string,
  languages: readonly string[],
  markersOf: (
    model: monaco.editor.ITextModel,
  ) => monaco.editor.IMarkerData[] | Promise<monaco.editor.IMarkerData[]>,
  delay = 400,
) {
  const timers = new WeakMap<monaco.editor.ITextModel, number>();
  const schedule = (model: monaco.editor.ITextModel, wait = delay) => {
    window.clearTimeout(timers.get(model));
    timers.set(
      model,
      window.setTimeout(async () => {
        if (model.isDisposed()) return;
        const markers = model.getValueLength() > MAX_TEXT ? [] : await markersOf(model);
        if (!model.isDisposed()) monaco.editor.setModelMarkers(model, owner, markers);
      }, wait),
    );
  };
  const follow = (model: monaco.editor.ITextModel) => {
    let marked = false;
    const update = () => {
      if (languages.includes(model.getLanguageId())) {
        marked = true;
        schedule(model);
      } else if (marked) {
        marked = false;
        monaco.editor.setModelMarkers(model, owner, []);
      }
    };
    update();
    model.onDidChangeContent(update);
    model.onDidChangeLanguage(update);
  };
  monaco.editor.getModels().forEach(follow);
  monaco.editor.onDidCreateModel(follow);
  return {
    refresh: (model: monaco.editor.ITextModel) => {
      if (languages.includes(model.getLanguageId())) schedule(model, delay * 2);
    },
  };
}

/** A date and time in the UI's language (`utc`: in UTC, else the local time). */
export function dateTimeText(date: Date, utc = false): string {
  return new Intl.DateTimeFormat(currentLocale(), {
    dateStyle: 'full',
    timeStyle: 'medium',
    ...(utc ? { timeZone: 'UTC' } : {}),
  }).format(date);
}

/** How far a date is from now (`in 3 days`, `2 hours ago`). */
export function relativeText(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
    ['second', 1],
  ];
  const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
  return new Intl.RelativeTimeFormat(currentLocale(), { numeric: 'auto' }).format(
    Math.round(seconds / size),
    unit,
  );
}

/** A string whose text is written as is (a YAML value, an attribute without entities). */
export function plainString(start: number, content: string): CodeString {
  return {
    start: start - 1,
    contentStart: start,
    contentEnd: start + content.length,
    end: start + content.length + 1,
    encoding: 'js-double',
    interpolated: false,
    decoded: {
      text: content,
      map: Array.from({ length: content.length + 1 }, (_, i) => i),
      lost: [],
    },
  };
}

/** Month and weekday names in the UI's language (weekdays 0 = Sunday). */
export function calendarNames() {
  const locale = currentLocale();
  const month = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  return {
    months: Array.from({ length: 12 }, (_, i) => month.format(new Date(Date.UTC(2021, i, 15)))),
    weekdays: Array.from({ length: 7 }, (_, i) =>
      weekday.format(new Date(Date.UTC(2021, 0, 3 + i))),
    ),
  };
}

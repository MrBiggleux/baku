// What the editor suggests while a regular expression is typed: the escapes after `\`, the
// groups after `(?`, the group names after `\k<` (and `${` in a replacement), the Unicode
// categories after `\p{`, and ready-made patterns in an empty one (library.ts). Texts are the
// pattern's: the editor writes them in the literal (`\\d` in a C# string). Pure, tested.
import { REGEX_LIBRARY } from './library';
import type { CaptureGroup, Flavour, PatternOptions } from './parse';

export interface RegexCompletion {
  /** As shown (`\d`, `(?<name>…)`). */
  label: string;
  /** The pattern text inserted from `from` to the cursor. */
  insert: string;
  /** A part of `insert` to type over (a group name), as a placeholder. */
  placeholder?: { start: number; end: number };
  /** Where the cursor ends in `insert` (inside a group); its end otherwise. */
  caret?: number;
  /** Description: a key of `regex.complete.*` (or of `regex.library.*`, `regex.categories.*`). */
  key: string;
  kind: 'escape' | 'group' | 'category' | 'name' | 'library' | 'replacement';
  /** Offset in the pattern where the inserted text starts (what was typed is replaced). */
  from: number;
  /** A JavaScript construct that needs the `u` flag. */
  needsUnicode?: boolean;
}

const ESCAPES: [string, string, Flavour?][] = [
  ['\\d', 'digit'],
  ['\\D', 'notDigit'],
  ['\\w', 'word'],
  ['\\W', 'notWord'],
  ['\\s', 'space'],
  ['\\S', 'notSpace'],
  ['\\b', 'wordBoundary'],
  ['\\B', 'notWordBoundary'],
  ['\\n', 'newline'],
  ['\\r', 'carriageReturn'],
  ['\\t', 'tab'],
  ['\\.', 'dot'],
  ['\\\\', 'backslash'],
  ['\\(', 'paren'],
  ['\\[', 'bracket'],
  ['\\{', 'brace'],
  ['\\|', 'pipe'],
  ['\\?', 'question'],
  ['\\*', 'star'],
  ['\\+', 'plus'],
  ['\\^', 'caret'],
  ['\\$', 'dollar'],
  ['\\A', 'textStart', 'dotnet'],
  ['\\z', 'textEnd', 'dotnet'],
  ['\\Z', 'textEndOrNewline', 'dotnet'],
  ['\\G', 'previousMatch', 'dotnet'],
];

const GENERAL_CATEGORIES = [
  'L',
  'Lu',
  'Ll',
  'Lt',
  'Lo',
  'M',
  'N',
  'Nd',
  'P',
  'Pd',
  'Ps',
  'Pe',
  'S',
  'Sc',
  'Sm',
  'Z',
  'Zs',
  'C',
  'Cc',
];
const DOTNET_BLOCKS = [
  'IsBasicLatin',
  'IsLatin-1Supplement',
  'IsLatinExtended-A',
  'IsGreek',
  'IsCyrillic',
  'IsArabic',
  'IsHebrew',
  'IsCJKUnifiedIdeographs',
];
const JS_PROPERTIES = [
  'Script=Latin',
  'Script=Greek',
  'Script=Cyrillic',
  'Script=Arabic',
  'Script=Han',
  'Emoji',
  'Alphabetic',
  'White_Space',
];

/** Backslashes right before `offset`: an odd count starts an escape. */
const trailingBackslashes = (before: string) => /\\*$/.exec(before)![0].length;

export function regexCompletions(
  pattern: string,
  offset: number,
  flavour: Flavour,
  options: PatternOptions,
  groups: readonly CaptureGroup[],
): RegexCompletion[] {
  const before = pattern.slice(0, offset);
  const dotnet = flavour === 'dotnet';
  const unicodeOk = dotnet || !!options.unicode;
  const names = groups.filter((g) => g.name).map((g) => g.name!);

  const name = /\\k([<'])(\w*)$/.exec(before);
  if (name && trailingBackslashes(before.slice(0, name.index)) % 2 === 0) {
    const close = name[1] === '<' ? '>' : "'";
    return names.map((n) => ({
      label: `\\k${name[1]}${n}${close}`,
      insert: `\\k${name[1]}${n}${close}`,
      key: 'backrefNamed',
      kind: 'name' as const,
      from: name.index,
    }));
  }

  const category = /\\([pP])\{([\w=-]*)$/.exec(before);
  if (category && trailingBackslashes(before.slice(0, category.index)) % 2 === 0) {
    const list = [...GENERAL_CATEGORIES, ...(dotnet ? DOTNET_BLOCKS : JS_PROPERTIES)];
    return list.map((c) => ({
      label: `\\${category[1]}{${c}}`,
      insert: `\\${category[1]}{${c}}`,
      key: c,
      kind: 'category' as const,
      from: category.index,
      ...(unicodeOk ? {} : { needsUnicode: true }),
    }));
  }

  if (trailingBackslashes(before) % 2 === 1) {
    const from = offset - 1;
    const out: RegexCompletion[] = ESCAPES.filter(([, , only]) => !only || only === flavour).map(
      ([label, key]) => ({ label, insert: label, key, kind: 'escape' as const, from }),
    );
    out.push(
      {
        label: '\\p{…}',
        insert: '\\p{L}',
        placeholder: { start: 3, end: 4 },
        key: 'category',
        kind: 'escape',
        from,
        ...(unicodeOk ? {} : { needsUnicode: true }),
      },
      {
        label: '\\u0000',
        insert: '\\u0000',
        placeholder: { start: 2, end: 6 },
        key: 'unicode',
        kind: 'escape',
        from,
      },
    );
    // The groups already written: `\1`, `\k<name>`.
    for (const g of groups)
      out.push(
        g.name
          ? {
              label: `\\k<${g.name}>`,
              insert: `\\k<${g.name}>`,
              key: 'backrefNamed',
              kind: 'name',
              from,
            }
          : { label: `\\${g.index}`, insert: `\\${g.index}`, key: 'backref', kind: 'name', from },
      );
    return out;
  }

  if (/\(\?$/.test(before) && trailingBackslashes(before.slice(0, -2)) % 2 === 0) {
    const from = offset - 2;
    const group = (
      label: string,
      insert: string,
      key: string,
      placeholder?: [number, number],
    ): RegexCompletion => ({
      label,
      insert,
      key,
      kind: 'group',
      from,
      caret: insert.length - 1,
      ...(placeholder ? { placeholder: { start: placeholder[0], end: placeholder[1] } } : {}),
    });
    const out = [
      group('(?<name>…)', '(?<name>)', 'named', [3, 7]),
      group('(?:…)', '(?:)', 'noncapture'),
      group('(?=…)', '(?=)', 'lookahead'),
      group('(?!…)', '(?!)', 'negativeLookahead'),
      group('(?<=…)', '(?<=)', 'lookbehind'),
      group('(?<!…)', '(?<!)', 'negativeLookbehind'),
    ];
    if (dotnet)
      out.push(
        group('(?>…)', '(?>)', 'atomic'),
        group('(?i:…)', '(?i:)', 'scopedOptions', [2, 3]),
        {
          label: '(?i)',
          insert: '(?i)',
          key: 'options',
          kind: 'group',
          from,
          placeholder: { start: 2, end: 3 },
        },
        group('(?#…)', '(?#)', 'comment'),
      );
    return out;
  }

  // An empty pattern, or a word typed alone in it: the library of common patterns.
  if (offset === pattern.length && /^[\p{L}\d]*$/u.test(pattern))
    return REGEX_LIBRARY.filter((p) => !p.flavour || p.flavour === flavour).map((p) => ({
      label: p.id,
      insert: p.pattern,
      key: p.id,
      kind: 'library' as const,
      from: 0,
    }));

  return [];
}

/** In a replacement (`Regex.Replace`, `.replace`): `$1`, `${name}`, `$&`… after `$`. */
export function replacementCompletions(
  text: string,
  offset: number,
  flavour: Flavour,
  groups: readonly CaptureGroup[],
): RegexCompletion[] {
  const before = text.slice(0, offset);
  const m = /\$(\{|<)?\w*$/.exec(before);
  if (!m) return [];
  const from = m.index;
  const named = (n: string) => (flavour === 'dotnet' ? `\${${n}}` : `$<${n}>`);
  const out: RegexCompletion[] = groups.map((g) =>
    g.name
      ? {
          label: named(g.name),
          insert: named(g.name),
          key: 'groupNamed',
          kind: 'replacement' as const,
          from,
        }
      : {
          label: `$${g.index}`,
          insert: `$${g.index}`,
          key: 'group',
          kind: 'replacement' as const,
          from,
        },
  );
  out.push(
    {
      label: flavour === 'dotnet' ? '$0' : '$&',
      insert: flavour === 'dotnet' ? '$0' : '$&',
      key: 'whole',
      kind: 'replacement',
      from,
    },
    { label: '$`', insert: '$`', key: 'before', kind: 'replacement', from },
    { label: "$'", insert: "$'", key: 'after', kind: 'replacement', from },
    { label: '$$', insert: '$$', key: 'dollar', kind: 'replacement', from },
  );
  return out;
}

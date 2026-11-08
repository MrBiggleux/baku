// Where the regular expressions of a file are: in C#, the pattern of `new Regex(…)`,
// `Regex.IsMatch(input, …)` and the other static methods, `[GeneratedRegex(…)]`,
// `[RegularExpression(…)]` and any string after a `// lang=regex` comment (Roslyn's convention),
// with its `RegexOptions`; in TypeScript and JavaScript, the `/…/flags` literals, `new RegExp(…)`
// and Angular's `Validators.pattern(…)`; in HTML, `pattern="…"` and AngularJS's `ng-pattern`.
// The replacement of `Regex.Replace` and `.replace(/…/, '…')` comes too, for `$1` / `${name}`.
// A light scanner (strings, comments, regex literals), not a compiler: what it cannot tell
// (a pattern in a variable) it leaves out. Pure, tested.
import { decodeLiteral, type LiteralEncoding } from './literal';
import { dotnetOptions, jsOptions, type Flavour, type PatternOptions } from './parse';

export interface FoundRegex {
  /** The literal, quotes included (offsets in the file). */
  start: number;
  end: number;
  /** Its content, between the quotes or slashes. */
  contentStart: number;
  contentEnd: number;
  encoding: LiteralEncoding;
  flavour: Flavour;
  role: 'pattern' | 'replacement';
  /** The pattern (the content decoded). */
  pattern: string;
  /** `map[i]`: offset in the file of the pattern's character `i`; one more at the end. */
  map: number[];
  options: PatternOptions;
  /** As written: `RegexOptions.IgnoreCase | RegexOptions.Multiline`, `gi`. */
  optionsText: string;
  /** Replacement: the index of its pattern in the list. */
  patternIndex?: number;
  /** JavaScript strings: `\d` written in a string is `d` (offsets in the file). */
  lost: { offset: number; char: string }[];
  /** Angular and HTML anchor the whole value (`^(?:…)$`). */
  anchored?: boolean;
}

export interface Literal {
  start: number;
  contentStart: number;
  contentEnd: number;
  end: number;
  encoding: LiteralEncoding;
  /** Interpolated strings (`$"…"`, `` `${…}` ``): not a pattern. */
  interpolated: boolean;
  /** A JavaScript `/…/flags` literal. */
  regexFlags?: string;
}

const C_SHARP = new Set(['csharp', 'csharp-scratch']);
const SCRIPT = new Set([
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
  'angular-ts',
]);
const MARKUP = new Set(['html', 'angular-html']);

/** Languages whose regular expressions Baku finds. */
export const REGEX_LANGUAGES = [...C_SHARP, ...SCRIPT, ...MARKUP];

/** String literals of C# (comments and characters skipped). */
export function csharpLiterals(text: string): Literal[] {
  const out: Literal[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const eol = text.indexOf('\n', i);
      i = eol < 0 ? text.length : eol;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === "'") {
      // A character: 'x', '\n', '\'', '\u0041'.
      i = text[i + 1] === '\\' ? Math.max(text.indexOf("'", i + 3), i + 3) + 1 : i + 3;
      continue;
    }
    // Prefixes: $ (one or more for raw), @, in either order.
    const prefix = /^(\$*@?\$*)"/.exec(text.slice(i, i + 8));
    if (prefix && (c === '"' || c === '$' || c === '@')) {
      // Not the end of an identifier (`name@"…"` does not exist, but `x$"` neither).
      const interpolated = prefix[1].includes('$');
      const verbatim = prefix[1].includes('@');
      const quoteAt = i + prefix[1].length;
      const quotes = /^"+/.exec(text.slice(quoteAt))![0].length;
      if (quotes >= 3 && !verbatim) {
        // Raw string: as many quotes to close; single line only (a multi-line one loses its
        // indentation, which this offset map does not follow).
        const closer = '"'.repeat(quotes);
        const close = text.indexOf(closer, quoteAt + quotes);
        const end = close < 0 ? text.length : close + quotes;
        const contentStart = quoteAt + quotes;
        const contentEnd = close < 0 ? text.length : close;
        if (!text.slice(contentStart, contentEnd).includes('\n'))
          out.push({ start: i, contentStart, contentEnd, end, encoding: 'cs-raw', interpolated });
        i = end;
        continue;
      }
      if (quotes === 2 && !verbatim) {
        // `""`: an empty string.
        out.push({
          start: i,
          contentStart: quoteAt + 1,
          contentEnd: quoteAt + 1,
          end: quoteAt + 2,
          encoding: 'cs-regular',
          interpolated,
        });
        i = quoteAt + 2;
        continue;
      }
      let j = quoteAt + 1;
      let depth = 0;
      for (; j < text.length; j++) {
        const d = text[j];
        if (interpolated && d === '{') {
          if (text[j + 1] === '{') j++;
          else depth++;
          continue;
        }
        if (interpolated && d === '}' && depth > 0) {
          depth--;
          continue;
        }
        if (depth > 0) continue;
        if (verbatim) {
          if (d === '"') {
            if (text[j + 1] === '"') {
              j++;
              continue;
            }
            break;
          }
        } else {
          if (d === '\\') {
            j++;
            continue;
          }
          if (d === '"' || d === '\n') break;
        }
      }
      out.push({
        start: i,
        contentStart: quoteAt + 1,
        contentEnd: Math.min(j, text.length),
        end: Math.min(j + 1, text.length),
        encoding: verbatim ? 'cs-verbatim' : 'cs-regular',
        interpolated,
      });
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}

const JS_KEYWORDS_BEFORE_REGEX = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await',
]);

/** String, template and regex literals of TypeScript / JavaScript. */
export function scriptLiterals(text: string): Literal[] {
  const out: Literal[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const eol = text.indexOf('\n', i);
      i = eol < 0 ? text.length : eol;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let interpolated = false;
      for (; j < text.length; j++) {
        const d = text[j];
        if (d === '\\') {
          j++;
          continue;
        }
        if (c === '`' && d === '$' && text[j + 1] === '{') {
          interpolated = true;
          // Skip the expression, braces balanced.
          let depth = 0;
          for (j += 1; j < text.length; j++) {
            if (text[j] === '{') depth++;
            else if (text[j] === '}' && --depth === 0) break;
          }
          continue;
        }
        if (d === c || (c !== '`' && d === '\n')) break;
      }
      const encoding: LiteralEncoding =
        c === '"' ? 'js-double' : c === "'" ? 'js-single' : 'js-template';
      out.push({
        start: i,
        contentStart: i + 1,
        contentEnd: Math.min(j, text.length),
        end: Math.min(j + 1, text.length),
        encoding,
        interpolated,
      });
      i = j + 1;
      continue;
    }
    if (c === '/') {
      // A regex literal where an expression starts, else a division.
      const before = text.slice(Math.max(0, i - 40), i).replace(/\s+$/, '');
      const last = before[before.length - 1] ?? '';
      const word = /[\w$]+$/.exec(before)?.[0] ?? '';
      const division =
        (/[\w$)\]]/.test(last) && !JS_KEYWORDS_BEFORE_REGEX.has(word)) ||
        (last === '+' && before.endsWith('++')) ||
        (last === '-' && before.endsWith('--'));
      if (!division) {
        let j = i + 1;
        let inClass = false;
        let ok = false;
        for (; j < text.length; j++) {
          const d = text[j];
          if (d === '\n') break;
          if (d === '\\') {
            j++;
            continue;
          }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) {
            ok = j > i + 1;
            break;
          }
        }
        if (ok) {
          const flags = /^[a-z]*/.exec(text.slice(j + 1))![0];
          out.push({
            start: i,
            contentStart: i + 1,
            contentEnd: j,
            end: j + 1 + flags.length,
            encoding: 'js-regex',
            interpolated: false,
            regexFlags: flags,
          });
          i = j + 1 + flags.length;
          continue;
        }
      }
    }
    i++;
  }
  return out;
}

/**
 * The argument a literal is in a call whose name `before` ends with: its index, or -1 when the
 * literal is not a whole argument of that call (`text` from the call's `(`, offset of the
 * literal in it).
 */
export function argumentIndex(text: string, open: number, literalStart: number): number {
  let depth = 0;
  let index = 0;
  let separator = open;
  let quote: string | null = null;
  for (let k = open + 1; k < literalStart; k++) {
    const c = text[k];
    if (quote) {
      if (c === '\\') k++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return -1;
      depth--;
    } else if (c === ',' && depth === 0) {
      index++;
      separator = k;
    }
  }
  if (depth !== 0) return -1;
  // Only spaces (and a name, `pattern:`) between the separator and the literal: `@` and `$`
  // prefixes belong to the literal.
  return /^\s*(?:\w+\s*:\s*)?$/.test(text.slice(separator + 1, literalStart)) ? index : -1;
}

/** The arguments after a literal, up to the call's `)`, as text (`RegexOptions.IgnoreCase`). */
function followingArguments(text: string, from: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = '';
  let quote: string | null = null;
  if (!/^\s*,/.test(text.slice(from, from + 200))) return args;
  for (let k = text.indexOf(',', from) + 1; k < text.length && k < from + 400; k++) {
    const c = text[k];
    if (quote) {
      current += c;
      if (c === '\\') current += text[++k] ?? '';
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    if (c === '(' || c === '[' || c === '{') depth++;
    if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--;
    }
    if (c === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += c;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/** The innermost call around a position: its name and the offset of its `(`. */
export function enclosingCall(text: string, at: number): { name: string; open: number } | null {
  let depth = 0;
  for (let k = at - 1; k >= 0 && k > at - 600; k--) {
    const c = text[k];
    if (c === ')' || c === ']') depth++;
    else if (c === '(' || c === '[') {
      if (depth === 0) {
        if (c === '[') return null;
        // A generic call keeps its name: `AddOrUpdate<Job>(…)`.
        const name = /([\w$.]+)(?:\s*<[^<>()]*(?:<[^<>()]*>[^<>()]*)*>)?\s*$/.exec(
          text.slice(Math.max(0, k - 120), k),
        )?.[1];
        return name ? { name, open: k } : null;
      }
      depth--;
    } else if (c === ';' || c === '{' || c === '}') {
      if (depth === 0) return null;
    }
  }
  return null;
}

const CS_STATICS =
  /(?:^|\.)Regex\.(IsMatch|Match|Matches|Replace|Split|Count|EnumerateMatches|EnumerateSplits)$/;
const CS_CONSTRUCTORS =
  /(?:^|\s|\.)(?:new\s+)?(?:[\w.]+\.)?(Regex|GeneratedRegex|GeneratedRegexAttribute|RegularExpression|RegularExpressionAttribute)$/;

function found(
  text: string,
  lit: Literal,
  flavour: Flavour,
  role: FoundRegex['role'],
  options: PatternOptions,
  optionsText: string,
  extra: Partial<FoundRegex> = {},
): FoundRegex {
  const decoded = decodeLiteral(text.slice(lit.contentStart, lit.contentEnd), lit.encoding);
  return {
    start: lit.start,
    end: lit.end,
    contentStart: lit.contentStart,
    contentEnd: lit.contentEnd,
    encoding: lit.encoding,
    flavour,
    role,
    pattern: decoded.text,
    map: decoded.map.map((m) => m + lit.contentStart),
    options,
    optionsText,
    lost: decoded.lost.map((l) => ({ offset: l.offset + lit.contentStart, char: l.char })),
    ...extra,
  };
}

function findCSharp(text: string): FoundRegex[] {
  const out: FoundRegex[] = [];
  for (const lit of csharpLiterals(text)) {
    if (lit.interpolated) continue;
    // `// lang=regex` on the line before, or `/* lang=regex */` just before.
    const lineStart = text.lastIndexOf('\n', lit.start - 1) + 1;
    const linePrefix = text.slice(lineStart, lit.start);
    const previousLine = text.slice(
      text.lastIndexOf('\n', lineStart - 2) + 1,
      Math.max(lineStart - 1, 0),
    );
    const comment =
      /lang\s*=\s*regex\b([^*\n]*)/i.exec(linePrefix) ??
      (/^\s*\/\/\s*lang\s*=\s*regex\b(.*)$/i.test(previousLine) && !/["']/.test(linePrefix)
        ? /lang\s*=\s*regex\b(.*)$/i.exec(previousLine)
        : null);
    if (comment) {
      const names = comment[1].split(/[,\s]+/).filter((n) => /^[A-Z]\w+$/.test(n));
      out.push(found(text, lit, 'dotnet', 'pattern', dotnetOptions(names), names.join(', ')));
      continue;
    }
    const call = enclosingCall(text, lit.start);
    if (!call) continue;
    const index = argumentIndex(text, call.open, lit.start);
    if (index < 0) continue;
    // `Regex sku = new(…)`: a target-typed `new` of a Regex field or variable.
    const targetTyped =
      call.name === 'new' &&
      /\bRegex\??\s+@?\w+\s*=\s*new\s*$/.test(text.slice(Math.max(0, call.open - 200), call.open));
    const constructor = targetTyped ? 'Regex' : CS_CONSTRUCTORS.exec(` ${call.name}`)?.[1];
    const isStatic = CS_STATICS.exec(call.name);
    const optionsOf = () => {
      const args = followingArguments(text, lit.end);
      const optionsArg = args.find((a) => /RegexOptions\./.test(a)) ?? '';
      const names = [...optionsArg.matchAll(/RegexOptions\.(\w+)/g)].map((m) => m[1]);
      return { options: dotnetOptions(names), optionsText: optionsArg };
    };
    if (constructor && index === 0) {
      const { options, optionsText } = optionsOf();
      // DataAnnotations' [RegularExpression] matches the whole value.
      const anchored = constructor.startsWith('RegularExpression');
      out.push(
        found(text, lit, 'dotnet', 'pattern', options, optionsText, anchored ? { anchored } : {}),
      );
    } else if (isStatic && index === 1) {
      const { options, optionsText } = optionsOf();
      out.push(found(text, lit, 'dotnet', 'pattern', options, optionsText));
    } else if (isStatic?.[1] === 'Replace' && index === 2) {
      // The replacement of `Regex.Replace(input, pattern, replacement)`.
      const patternIndex = out.findIndex(
        (f) => f.role === 'pattern' && f.start > call.open && f.end <= lit.start,
      );
      if (patternIndex >= 0)
        out.push(
          found(text, lit, 'dotnet', 'replacement', out[patternIndex].options, '', {
            patternIndex,
          }),
        );
    }
  }
  return out;
}

function findScript(text: string): FoundRegex[] {
  const out: FoundRegex[] = [];
  const literals = scriptLiterals(text);
  literals.forEach((lit, k) => {
    if (lit.interpolated) return;
    if (lit.encoding === 'js-regex') {
      const flags = lit.regexFlags ?? '';
      out.push(found(text, lit, 'js', 'pattern', jsOptions(flags), flags));
      // `.replace(/…/, '$1')`: the next literal is the replacement.
      const call = enclosingCall(text, lit.start);
      const next = literals[k + 1];
      if (
        call &&
        /\.replace(All)?$/.test(call.name) &&
        next &&
        next.encoding !== 'js-regex' &&
        argumentIndex(text, call.open, next.start) === 1
      )
        out.push(
          found(text, next, 'js', 'replacement', jsOptions(flags), '', {
            patternIndex: out.length - 1,
          }),
        );
      return;
    }
    const call = enclosingCall(text, lit.start);
    if (!call || argumentIndex(text, call.open, lit.start) !== 0) return;
    if (/(^|\.)RegExp$/.test(call.name)) {
      const flagsArg = followingArguments(text, lit.end)[0] ?? '';
      const flags = /^["'`]([a-z]*)["'`]$/.exec(flagsArg)?.[1] ?? '';
      out.push(found(text, lit, 'js', 'pattern', jsOptions(flags), flags));
    } else if (/(^|\.)Validators\.pattern$/.test(call.name))
      out.push(found(text, lit, 'js', 'pattern', jsOptions(''), '', { anchored: true }));
  });
  return out;
}

function findMarkup(text: string): FoundRegex[] {
  const out: FoundRegex[] = [];
  for (const m of text.matchAll(/\s(pattern|ng-pattern)\s*=\s*(["'])/g)) {
    const quote = m[2];
    const contentStart = m.index! + m[0].length;
    const close = text.indexOf(quote, contentStart);
    if (close < 0) continue;
    const lit: Literal = {
      start: contentStart - 1,
      contentStart,
      contentEnd: close,
      end: close + 1,
      encoding: 'html-attr',
      interpolated: false,
    };
    const value = text.slice(contentStart, close);
    if (m[1] === 'ng-pattern') {
      // AngularJS: a `/…/flags` literal in the attribute (an expression otherwise).
      const regex = /^\/(.+)\/([a-z]*)$/.exec(value);
      if (!regex) continue;
      const inner: Literal = {
        ...lit,
        contentStart: contentStart + 1,
        contentEnd: contentStart + 1 + regex[1].length,
      };
      out.push(found(text, inner, 'js', 'pattern', jsOptions(regex[2]), regex[2]));
    } else {
      // HTML compiles `pattern` with the `v` flag, anchored.
      out.push(found(text, lit, 'js', 'pattern', jsOptions('v'), '', { anchored: true }));
    }
  }
  return out;
}

/** The regular expressions of a file, by its editor language. */
export function findRegexes(text: string, language: string): FoundRegex[] {
  if (C_SHARP.has(language)) return findCSharp(text);
  if (SCRIPT.has(language)) return findScript(text);
  if (MARKUP.has(language)) return findMarkup(text);
  return [];
}

/** The regular expression at an offset of the file (inside its literal, quotes included). */
export const regexAt = (list: readonly FoundRegex[], offset: number) =>
  list.find((f) => offset >= f.contentStart && offset <= f.contentEnd);

/** The offset in the pattern of an offset in the file (inside the content). */
export function patternOffset(f: FoundRegex, offset: number): number {
  let k = 0;
  while (k < f.map.length - 1 && f.map[k + 1] <= offset) k++;
  return offset >= f.map[f.map.length - 1] ? f.pattern.length : k;
}

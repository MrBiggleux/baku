// Regular expressions as the editor and the tester see them: a parser of the two flavours Baku's
// code uses, .NET (System.Text.RegularExpressions) and JavaScript (ECMAScript, with or without
// the `u` / `v` flags), into a tree with the offset of every node, and the faults with theirs
// (unclosed group, nothing to repeat, reversed range, unknown group…). Its tree feeds the
// explanation (explain.ts) and the completion (complete.ts). Pure, tested.

export type Flavour = 'dotnet' | 'js';

/** Options of a pattern: .NET's `RegexOptions`, JavaScript's flags. */
export interface PatternOptions {
  ignoreCase?: boolean;
  /** `^` and `$` at each line. */
  multiline?: boolean;
  /** `.` matches line ends (.NET Singleline, JS `s`). */
  singleline?: boolean;
  /** .NET ExplicitCapture: only named groups capture. */
  explicitCapture?: boolean;
  /** .NET IgnorePatternWhitespace: spaces and `#` comments of the pattern ignored. */
  ignoreWhitespace?: boolean;
  /** JS `u` or `v`: strict syntax, `\p{…}`. */
  unicode?: boolean;
  /** .NET ECMAScript: `\d`, `\w`, `\s` are ASCII. */
  ecmaScript?: boolean;
}

/** `\d`, `\w`, `\s`, their negations, and Unicode categories (`\p{L}`). */
export type SetKind =
  'digit' | 'notDigit' | 'word' | 'notWord' | 'space' | 'notSpace' | 'category' | 'notCategory';

export type AnchorKind =
  | 'lineStart'
  | 'lineEnd'
  | 'wordBoundary'
  | 'notWordBoundary'
  | 'textStart'
  | 'textEnd'
  | 'textEndOrNewline'
  | 'previousMatch';

export type GroupKind =
  | 'capture'
  | 'named'
  | 'noncapture'
  | 'lookahead'
  | 'negativeLookahead'
  | 'lookbehind'
  | 'negativeLookbehind'
  | 'atomic'
  | 'balancing'
  | 'conditional'
  | 'scopedOptions';

/** How a single character is written: `\.`, `\n`, `\x41`, `é`, `\cM`, `\0`. */
export type CharKind = 'escaped' | 'control' | 'code' | 'ctrl';

interface Span {
  start: number;
  end: number;
}

export type ClassItem =
  | (Span & { kind: 'char'; char: string; how?: CharKind })
  | (Span & { kind: 'range'; from: string; to: string })
  | (Span & { kind: 'set'; set: SetKind; name?: string })
  | (Span & { kind: 'subtract'; cls: Extract<RegexNode, { type: 'class' }> });

export type RegexNode =
  | (Span & { type: 'sequence'; items: RegexNode[] })
  | (Span & { type: 'alternation'; branches: RegexNode[] })
  | (Span & { type: 'literal'; text: string })
  | (Span & { type: 'char'; char: string; how: CharKind })
  | (Span & { type: 'any' })
  | (Span & { type: 'anchor'; anchor: AnchorKind })
  | (Span & { type: 'set'; set: SetKind; name?: string })
  | (Span & { type: 'class'; negated: boolean; items: ClassItem[] })
  | (Span & {
      type: 'group';
      kind: GroupKind;
      /** Where the body starts (after `(?<name>`). */
      bodyStart: number;
      name?: string;
      /** Balancing group: the group whose capture is removed. */
      other?: string;
      /** Number of a capturing group (the flavour's numbering). */
      index?: number;
      /** Options of `(?i:…)`. */
      options?: string;
      body: RegexNode;
    })
  | (Span & {
      type: 'quantified';
      min: number;
      max: number | null;
      lazy: boolean;
      target: RegexNode;
    })
  | (Span & { type: 'backref'; ref: string })
  | (Span & { type: 'options'; on: string; off: string })
  | (Span & { type: 'comment'; text: string });

export type RegexErrorCode =
  | 'unclosed-group'
  | 'unmatched-paren'
  | 'nothing-to-repeat'
  | 'nested-quantifier'
  | 'reversed-quantifier'
  | 'unclosed-class'
  | 'reversed-range'
  | 'class-in-range'
  | 'trailing-backslash'
  | 'unknown-escape'
  | 'unclosed-brace'
  | 'invalid-group'
  | 'invalid-group-name'
  | 'duplicate-group-name'
  | 'unknown-group'
  | 'unknown-option'
  | 'dotnet-only'
  | 'needs-unicode-flag'
  | 'possessive';

export interface RegexError extends Span {
  code: RegexErrorCode;
  /** A fault that would fail at run time, or a warning (valid but surely not meant). */
  severity: 'error' | 'warning';
  /** The construct, group, character or option concerned. */
  detail?: string;
}

export interface CaptureGroup {
  index: number;
  name?: string;
  start: number;
}

export interface ParsedRegex {
  pattern: string;
  flavour: Flavour;
  ast: RegexNode;
  errors: RegexError[];
  /** Capturing groups in the flavour's numbering (.NET: numbered ones first, then named). */
  groups: CaptureGroup[];
}

const GROUP_NAME = /^[A-Za-z_][\w]*$/;
const DOTNET_OPTIONS = 'imnsx';
const QUANTIFIER = /^\{(\d+)(,(\d*))?\}/;

export function parseRegex(
  pattern: string,
  flavour: Flavour,
  options: PatternOptions = {},
): ParsedRegex {
  const errors: RegexError[] = [];
  const dotnet = flavour === 'dotnet';
  const strict = !dotnet && !!options.unicode;
  let ignoreWhitespace = dotnet && !!options.ignoreWhitespace;
  const groupNodes: Extract<RegexNode, { type: 'group' }>[] = [];
  const backrefs: Extract<RegexNode, { type: 'backref' }>[] = [];
  let i = 0;

  const error = (
    code: RegexErrorCode,
    start: number,
    end = start + 1,
    detail?: string,
    severity: 'error' | 'warning' = 'error',
  ) =>
    errors.push({
      code,
      start,
      end: Math.max(end, start + 1),
      severity,
      ...(detail !== undefined ? { detail } : {}),
    });
  const dotnetOnly = (start: number, end: number, construct: string) => {
    if (!dotnet) error('dotnet-only', start, end, construct);
  };

  const codePoint = () => {
    const cp = pattern.codePointAt(i)!;
    return String.fromCodePoint(cp);
  };

  const skipIgnored = () => {
    if (!ignoreWhitespace) return;
    for (;;) {
      if (/\s/.test(pattern[i] ?? '')) i++;
      else if (pattern[i] === '#') {
        while (i < pattern.length && pattern[i] !== '\n') i++;
      } else return;
    }
  };

  /** An escape after `\` at `start` (i is after the backslash). */
  const escape = (start: number, inClass: boolean): RegexNode | ClassItem => {
    const c = pattern[i];
    if (c === undefined) {
      error('trailing-backslash', start);
      return { type: 'literal', text: '\\', start, end: i } as RegexNode;
    }
    i++;
    const span = { start, end: i };
    const sets: Record<string, SetKind> = {
      d: 'digit',
      D: 'notDigit',
      w: 'word',
      W: 'notWord',
      s: 'space',
      S: 'notSpace',
    };
    if (sets[c])
      return inClass
        ? { kind: 'set', set: sets[c], ...span }
        : { type: 'set', set: sets[c], ...span };
    if (c === 'p' || c === 'P') {
      if (pattern[i] !== '{') {
        if (dotnet || strict) error('unclosed-brace', start, i);
        return literalChar(c, 'escaped', span, inClass);
      }
      const close = pattern.indexOf('}', i);
      if (close < 0) {
        error('unclosed-brace', start, pattern.length);
        i = pattern.length;
        return literalChar(c, 'escaped', { start, end: i }, inClass);
      }
      const name = pattern.slice(i + 1, close);
      i = close + 1;
      if (!dotnet && !strict) error('needs-unicode-flag', start, i, `\\${c}{${name}}`, 'warning');
      const set: SetKind = c === 'p' ? 'category' : 'notCategory';
      return inClass
        ? { kind: 'set', set, name, start, end: i }
        : { type: 'set', set, name, start, end: i };
    }
    if (!inClass) {
      if (c === 'b' || c === 'B')
        return { type: 'anchor', anchor: c === 'b' ? 'wordBoundary' : 'notWordBoundary', ...span };
      if ('AZzG'.includes(c)) {
        dotnetOnly(start, i, `\\${c}`);
        const anchor: AnchorKind =
          c === 'A'
            ? 'textStart'
            : c === 'z'
              ? 'textEnd'
              : c === 'Z'
                ? 'textEndOrNewline'
                : 'previousMatch';
        return { type: 'anchor', anchor, ...span };
      }
      if (c === 'k') {
        const open = pattern[i];
        const close = open === '<' ? '>' : open === "'" && dotnet ? "'" : null;
        const end = close ? pattern.indexOf(close, i + 1) : -1;
        if (close && end > 0) {
          const ref = pattern.slice(i + 1, end);
          i = end + 1;
          const node: Extract<RegexNode, { type: 'backref' }> = {
            type: 'backref',
            ref,
            start,
            end: i,
          };
          backrefs.push(node);
          return node;
        }
        if (dotnet || strict) error('invalid-group-name', start, i);
        return literalChar('k', 'escaped', span, false);
      }
      if (/[1-9]/.test(c)) {
        let digits = c;
        while (/\d/.test(pattern[i] ?? '')) digits += pattern[i++];
        const node: Extract<RegexNode, { type: 'backref' }> = {
          type: 'backref',
          ref: digits,
          start,
          end: i,
        };
        backrefs.push(node);
        return node;
      }
    }
    if (inClass && c === 'b') return literalChar('\b', 'control', span, true);
    const controls: Record<string, string> = {
      n: '\n',
      t: '\t',
      r: '\r',
      f: '\f',
      v: '\v',
      0: '\0',
    };
    if (dotnet) Object.assign(controls, { a: '\x07', e: '\x1b' });
    if (controls[c] !== undefined) return literalChar(controls[c], 'control', span, inClass);
    if (c === 'x') {
      const hex = /^[0-9a-fA-F]{2}/.exec(pattern.slice(i));
      if (hex) {
        i += 2;
        return literalChar(
          String.fromCharCode(parseInt(hex[0], 16)),
          'code',
          { start, end: i },
          inClass,
        );
      }
      if (dotnet || strict) error('unknown-escape', start, i, '\\x');
      return literalChar('x', 'escaped', span, inClass);
    }
    if (c === 'u') {
      const braced = !dotnet && strict ? /^\{([0-9a-fA-F]{1,6})\}/.exec(pattern.slice(i)) : null;
      const hex = braced ?? /^[0-9a-fA-F]{4}/.exec(pattern.slice(i));
      if (hex) {
        i += hex[0].length;
        const code = parseInt(braced ? braced[1] : hex[0], 16);
        return literalChar(
          String.fromCodePoint(Math.min(code, 0x10ffff)),
          'code',
          { start, end: i },
          inClass,
        );
      }
      if (dotnet || strict) error('unknown-escape', start, i, '\\u');
      return literalChar('u', 'escaped', span, inClass);
    }
    if (c === 'c' && /[A-Za-z]/.test(pattern[i] ?? '')) {
      const letter = pattern[i++].toUpperCase();
      return literalChar(
        String.fromCharCode(letter.charCodeAt(0) - 64),
        'ctrl',
        { start, end: i },
        inClass,
      );
    }
    // An escaped character: punctuation always; letters and digits are faults in .NET and with `u`.
    if (/[A-Za-z0-9]/.test(c) && (dotnet || strict)) error('unknown-escape', start, i, `\\${c}`);
    return literalChar(c, 'escaped', span, inClass);
  };

  function literalChar(
    char: string,
    how: CharKind,
    span: Span,
    inClass: boolean,
  ): RegexNode | ClassItem {
    return inClass ? { kind: 'char', char, how, ...span } : { type: 'char', char, how, ...span };
  }

  const quantifierAt = (at: number): { min: number; max: number | null; length: number } | null => {
    const c = pattern[at];
    if (c === '*') return { min: 0, max: null, length: 1 };
    if (c === '+') return { min: 1, max: null, length: 1 };
    if (c === '?') return { min: 0, max: 1, length: 1 };
    if (c === '{') {
      const m = QUANTIFIER.exec(pattern.slice(at));
      if (!m) return null;
      const min = Number(m[1]);
      const max = m[2] === undefined ? min : m[3] === '' ? null : Number(m[3]);
      return { min, max, length: m[0].length };
    }
    return null;
  };

  const parseClass = (start: number): Extract<RegexNode, { type: 'class' }> => {
    // i is after `[`.
    const negated = pattern[i] === '^';
    if (negated) i++;
    const items: ClassItem[] = [];
    // .NET: a `]` first is a character (`[]a]`); JavaScript: `[]` is the empty class.
    if (dotnet && pattern[i] === ']') {
      items.push({ kind: 'char', char: ']', start: i, end: i + 1 });
      i++;
    }
    for (;;) {
      if (i >= pattern.length) {
        error('unclosed-class', start, pattern.length);
        break;
      }
      const c = pattern[i];
      if (c === ']') {
        i++;
        break;
      }
      if (dotnet && c === '-' && pattern[i + 1] === '[' && items.length) {
        const subStart = i;
        i += 2;
        const sub = parseClass(subStart + 1);
        items.push({ kind: 'subtract', cls: sub, start: subStart, end: i });
        continue;
      }
      const itemStart = i;
      let item: ClassItem;
      if (c === '\\') {
        i++;
        item = escape(itemStart, true) as ClassItem;
      } else {
        const ch = codePoint();
        i += ch.length;
        item = { kind: 'char', char: ch, start: itemStart, end: i };
      }
      // A range: `a-z`.
      if (
        pattern[i] === '-' &&
        pattern[i + 1] !== ']' &&
        pattern[i + 1] !== undefined &&
        !(dotnet && pattern[i + 1] === '[')
      ) {
        const dash = i;
        i++;
        const toStart = i;
        let to: ClassItem;
        if (pattern[i] === '\\') {
          i++;
          to = escape(toStart, true) as ClassItem;
        } else {
          const ch = codePoint();
          i += ch.length;
          to = { kind: 'char', char: ch, start: toStart, end: i };
        }
        if (item.kind === 'char' && to.kind === 'char') {
          if (item.char.codePointAt(0)! > to.char.codePointAt(0)!)
            error('reversed-range', itemStart, i, `${item.char}-${to.char}`);
          items.push({ kind: 'range', from: item.char, to: to.char, start: itemStart, end: i });
        } else {
          if (dotnet || strict) error('class-in-range', itemStart, i);
          items.push(item, { kind: 'char', char: '-', start: dash, end: dash + 1 }, to);
        }
        continue;
      }
      items.push(item);
    }
    return { type: 'class', negated, items, start, end: i };
  };

  const parseGroup = (start: number): RegexNode | null => {
    // i is after `(`.
    let kind: GroupKind = 'capture';
    let name: string | undefined;
    let other: string | undefined;
    let groupOptions: string | undefined;
    if (pattern[i] === '?') {
      const rest = pattern.slice(i + 1);
      const simple: [string, GroupKind][] = [
        [':', 'noncapture'],
        ['=', 'lookahead'],
        ['!', 'negativeLookahead'],
        ['<=', 'lookbehind'],
        ['<!', 'negativeLookbehind'],
        ['>', 'atomic'],
      ];
      const found = simple.find(([prefix]) => rest.startsWith(prefix));
      if (found) {
        kind = found[1];
        i += 1 + found[0].length;
        if (kind === 'atomic') dotnetOnly(start, i, '(?>');
      } else if (rest.startsWith('#')) {
        const close = pattern.indexOf(')', i);
        const end = close < 0 ? pattern.length : close + 1;
        dotnetOnly(start, end, '(?#');
        if (close < 0) error('unclosed-group', start);
        i = end;
        return {
          type: 'comment',
          text: pattern.slice(start + 3, close < 0 ? end : close),
          start,
          end,
        };
      } else if (rest.startsWith('(')) {
        kind = 'conditional';
        i += 1;
        dotnetOnly(start, i + 1, '(?(');
      } else if (/^<|^'/.test(rest) && !(rest[0] === "'" && !dotnet)) {
        const close = rest[0] === '<' ? '>' : "'";
        const end = pattern.indexOf(close, i + 2);
        if (end < 0) {
          error('invalid-group-name', start, pattern.length);
          i = pattern.length;
        } else {
          const raw = pattern.slice(i + 2, end);
          const [a, b] = raw.split('-');
          if (b !== undefined) {
            kind = 'balancing';
            dotnetOnly(start, end + 1, '(?<a-b>');
            name = a || undefined;
            other = b;
            if (
              (a && !GROUP_NAME.test(a) && !/^\d+$/.test(a)) ||
              !(GROUP_NAME.test(b) || /^\d+$/.test(b))
            )
              error('invalid-group-name', i + 2, end, raw);
          } else {
            kind = 'named';
            name = raw;
            const valid = dotnet
              ? GROUP_NAME.test(raw) || /^\d+$/.test(raw)
              : /^[A-Za-z_$][\w$]*$/.test(raw);
            if (!valid) error('invalid-group-name', i + 2, end, raw);
          }
          i = end + 1;
        }
      } else {
        // Inline options: `(?i)`, `(?i-s:…)`.
        const m = /^([a-zA-Z]*)(?:-([a-zA-Z]*))?([:)])/.exec(rest);
        if (m && (m[1] || m[2])) {
          const allowed = dotnet ? DOTNET_OPTIONS : 'ims';
          // `m[0]` starts right after `(?`, at `i + 1`.
          [...m[0]].forEach((letter, k) => {
            if (/[a-zA-Z]/.test(letter) && !allowed.includes(letter))
              error('unknown-option', i + 1 + k, undefined, letter);
          });
          const end = i + 1 + m[0].length;
          if (m[3] === ')') {
            dotnetOnly(start, end, '(?i)');
            i = end;
            if (m[1].includes('x')) ignoreWhitespace = dotnet;
            if ((m[2] ?? '').includes('x')) ignoreWhitespace = false;
            return { type: 'options', on: m[1], off: m[2] ?? '', start, end };
          }
          kind = 'scopedOptions';
          groupOptions = m[1] + (m[2] ? `-${m[2]}` : '');
          i = end;
        } else {
          error('invalid-group', start, i + 2);
          i += 1;
          kind = 'noncapture';
        }
      }
    }
    const bodyStart = i;
    const body = parseAlternation(1);
    if (pattern[i] === ')') i++;
    else error('unclosed-group', start, bodyStart);
    const node: Extract<RegexNode, { type: 'group' }> = {
      type: 'group',
      kind,
      bodyStart,
      body,
      start,
      end: i,
      ...(name !== undefined ? { name } : {}),
      ...(other !== undefined ? { other } : {}),
      ...(groupOptions !== undefined ? { options: groupOptions } : {}),
    };
    groupNodes.push(node);
    return node;
  };

  const parseAtom = (): RegexNode | null => {
    skipIgnored();
    const start = i;
    const c = pattern[i];
    if (c === undefined) return null;
    i++;
    switch (c) {
      case '(':
        return parseGroup(start);
      case '[':
        return parseClass(start);
      case '\\':
        return escape(start, false) as RegexNode;
      case '.':
        return { type: 'any', start, end: i };
      case '^':
        return { type: 'anchor', anchor: 'lineStart', start, end: i };
      case '$':
        return { type: 'anchor', anchor: 'lineEnd', start, end: i };
      case '*':
      case '+':
      case '?':
        error('nothing-to-repeat', start);
        return null;
      case '{': {
        const q = quantifierAt(start);
        if (q) {
          error('nothing-to-repeat', start, start + q.length);
          i = start + q.length;
          return null;
        }
        if (strict) error('nothing-to-repeat', start);
        return { type: 'literal', text: '{', start, end: i };
      }
      default: {
        i = start;
        const ch = codePoint();
        i += ch.length;
        return { type: 'literal', text: ch, start, end: i };
      }
    }
  };

  function parseSequence(depth: number): RegexNode {
    const start = i;
    const items: RegexNode[] = [];
    for (;;) {
      skipIgnored();
      const c = pattern[i];
      if (c === undefined || c === '|') break;
      if (c === ')') {
        if (depth > 0) break;
        error('unmatched-paren', i);
        i++;
        continue;
      }
      const atom = parseAtom();
      if (!atom) continue;
      skipIgnored();
      const q = quantifierAt(i);
      if (q) {
        const qStart = i;
        i += q.length;
        let lazy = false;
        if (pattern[i] === '?') {
          lazy = true;
          i++;
        } else if (pattern[i] === '+') {
          error('possessive', qStart, i + 1);
          i++;
        }
        if (q.max !== null && q.min > q.max)
          error('reversed-quantifier', qStart, qStart + q.length);
        if (atom.type === 'anchor' && strict) error('nothing-to-repeat', qStart, qStart + q.length);
        const next = quantifierAt(i);
        if (next) {
          error('nested-quantifier', i, i + next.length);
          i += next.length;
        }
        items.push({
          type: 'quantified',
          min: q.min,
          max: q.max,
          lazy,
          target: atom,
          start: atom.start,
          end: i,
        });
        continue;
      }
      // Characters side by side read as one text (`Order`), unless the next is quantified.
      const last = items[items.length - 1];
      if (atom.type === 'literal' && last?.type === 'literal' && last.end === atom.start) {
        last.text += atom.text;
        last.end = atom.end;
      } else items.push(atom);
    }
    if (items.length === 1) return items[0];
    return { type: 'sequence', items, start, end: i };
  }

  function parseAlternation(depth: number): RegexNode {
    const start = i;
    const branches = [parseSequence(depth)];
    while (pattern[i] === '|') {
      i++;
      branches.push(parseSequence(depth));
    }
    return branches.length === 1 ? branches[0] : { type: 'alternation', branches, start, end: i };
  }

  const ast = parseAlternation(0);

  // Numbering: JavaScript in order; .NET numbered groups first, then the named ones (a name made
  // of digits is that number), unnamed groups not capturing with ExplicitCapture.
  const ordered = [...groupNodes].sort((a, b) => a.start - b.start);
  const groups: CaptureGroup[] = [];
  const captures = ordered.filter(
    (g) => g.kind === 'capture' || g.kind === 'named' || (g.kind === 'balancing' && g.name),
  );
  if (dotnet) {
    let n = 0;
    for (const g of captures)
      if (g.kind === 'capture' && !options.explicitCapture) {
        g.index = ++n;
        groups.push({ index: n, start: g.start });
      }
    const named = new Map<string, number>();
    for (const g of captures) {
      if (g.kind === 'capture' || !g.name) continue;
      if (/^\d+$/.test(g.name)) {
        g.index = Number(g.name);
        continue;
      }
      const known = named.get(g.name);
      if (known !== undefined) g.index = known;
      else {
        g.index = ++n;
        named.set(g.name, n);
        groups.push({ index: n, name: g.name, start: g.start });
      }
    }
  } else {
    let n = 0;
    const seen = new Set<string>();
    for (const g of captures) {
      g.index = ++n;
      groups.push({ index: n, start: g.start, ...(g.name ? { name: g.name } : {}) });
      if (g.name) {
        if (seen.has(g.name)) error('duplicate-group-name', g.start, g.bodyStart, g.name);
        seen.add(g.name);
      }
    }
  }
  const names = new Set(groups.map((g) => g.name).filter(Boolean));
  const numbers = new Set(groups.map((g) => g.index));
  for (const ref of backrefs) {
    const known = /^\d+$/.test(ref.ref) ? numbers.has(Number(ref.ref)) : names.has(ref.ref);
    if (!known) error('unknown-group', ref.start, ref.end, ref.ref);
  }
  for (const g of ordered)
    if (g.kind === 'balancing' && g.other) {
      const known = /^\d+$/.test(g.other) ? numbers.has(Number(g.other)) : names.has(g.other);
      if (!known) error('unknown-group', g.start, g.bodyStart, g.other);
    }
  errors.sort((a, b) => a.start - b.start);
  return { pattern, flavour, ast, errors, groups };
}

/** .NET `RegexOptions` names (`IgnoreCase`…) as pattern options. */
export function dotnetOptions(names: readonly string[]): PatternOptions {
  const has = (n: string) => names.includes(n);
  return {
    ignoreCase: has('IgnoreCase'),
    multiline: has('Multiline'),
    singleline: has('Singleline'),
    explicitCapture: has('ExplicitCapture'),
    ignoreWhitespace: has('IgnorePatternWhitespace'),
    ecmaScript: has('ECMAScript'),
  };
}

/** JavaScript flags (`gimsuy`) as pattern options. */
export const jsOptions = (flags: string): PatternOptions => ({
  ignoreCase: flags.includes('i'),
  multiline: flags.includes('m'),
  singleline: flags.includes('s'),
  unicode: flags.includes('u') || flags.includes('v'),
});

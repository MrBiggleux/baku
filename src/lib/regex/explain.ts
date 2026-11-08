// A regular expression explained element by element, for the editor's hover and the tester: the
// tree of parse.ts as lines (depth, the piece of the pattern, a phrase to translate), with the
// options in effect where each element is (`^` is the start of a line only with Multiline).
// The phrases are keys of `regex.explain.*` with their parameters (describe.ts writes them in
// the UI language). Pure, tested.
import type { ClassItem, ParsedRegex, PatternOptions, RegexNode, SetKind } from './parse';

export interface Phrase {
  key: string;
  params?: Record<string, string | number>;
}

export interface ExplainLine {
  depth: number;
  /** The piece of the pattern (a group as `(?<name>…)`). */
  source: string;
  start: number;
  end: number;
  phrase: Phrase;
  /** How many times (`\d{4}`: exactly 4 times). */
  quantifier?: Phrase & { lazy: boolean };
  /** The members of a character class. */
  items?: Phrase[];
}

/** Characters made visible in a phrase: a space, a tab… */
export const visibleChar = (c: string) =>
  c === ' ' ? '␣' : c === '\t' ? '⇥' : c === '\n' ? '↵' : c;

const MAX_SOURCE = 48;
const shorten = (s: string) => (s.length > MAX_SOURCE ? `${s.slice(0, MAX_SOURCE - 1)}…` : s);

const SET_KEYS: Record<SetKind, string> = {
  digit: 'digit',
  notDigit: 'notDigit',
  word: 'word',
  notWord: 'notWord',
  space: 'space',
  notSpace: 'notSpace',
  category: 'category',
  notCategory: 'notCategory',
};

const CONTROL_KEYS: Record<string, string> = {
  '\n': 'newline',
  '\t': 'tab',
  '\r': 'carriageReturn',
  '\f': 'formFeed',
  '\v': 'verticalTab',
  '\0': 'nullChar',
  '\x07': 'bell',
  '\x1b': 'escapeChar',
  '\b': 'backspace',
};

function setPhrase(
  set: SetKind,
  name: string | undefined,
  options: PatternOptions,
  dotnet: boolean,
): Phrase {
  // .NET's \d and \w are Unicode (Arabic digits, accented letters) unless ECMAScript.
  const ascii = !dotnet || options.ecmaScript;
  if ((set === 'digit' || set === 'word') && ascii) return { key: `${set}Ascii` };
  return { key: SET_KEYS[set], ...(name !== undefined ? { params: { name } } : {}) };
}

const codeOf = (c: string) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

function charPhrase(char: string, how: string): Phrase {
  if (CONTROL_KEYS[char] && how !== 'escaped') return { key: CONTROL_KEYS[char] };
  if (how === 'ctrl') return { key: 'ctrl', params: { code: codeOf(char) } };
  if (how === 'code')
    return { key: 'charCode', params: { char: visibleChar(char), code: codeOf(char) } };
  return { key: 'char', params: { char: visibleChar(char) } };
}

function itemPhrase(item: ClassItem, options: PatternOptions, dotnet: boolean): Phrase {
  switch (item.kind) {
    case 'char':
      return charPhrase(item.char, item.how ?? 'plain');
    case 'range':
      return {
        key: 'itemRange',
        params: { from: visibleChar(item.from), to: visibleChar(item.to) },
      };
    case 'set':
      return setPhrase(item.set, item.name, options, dotnet);
    case 'subtract':
      return {
        key: 'itemSubtract',
        params: { items: item.cls.items.length },
      };
  }
}

/** Applies inline options (`im-s`) to a copy of the options. */
function withOptions(options: PatternOptions, on: string, off: string): PatternOptions {
  const next = { ...options };
  const set = (letters: string, value: boolean) => {
    for (const l of letters) {
      if (l === 'i') next.ignoreCase = value;
      if (l === 'm') next.multiline = value;
      if (l === 's') next.singleline = value;
      if (l === 'n') next.explicitCapture = value;
      if (l === 'x') next.ignoreWhitespace = value;
    }
  };
  set(on, true);
  set(off, false);
  return next;
}

export function explainRegex(parsed: ParsedRegex, initial: PatternOptions = {}): ExplainLine[] {
  const { pattern } = parsed;
  const dotnet = parsed.flavour === 'dotnet';
  const lines: ExplainLine[] = [];
  let options = { ...initial };

  const line = (
    node: RegexNode,
    depth: number,
    phrase: Phrase,
    quantifier?: ExplainLine['quantifier'],
    source = shorten(pattern.slice(node.start, node.end)),
    items?: Phrase[],
  ) =>
    lines.push({
      depth,
      source,
      start: node.start,
      end: node.end,
      phrase,
      ...(quantifier ? { quantifier } : {}),
      ...(items ? { items } : {}),
    });

  const walk = (
    node: RegexNode,
    depth: number,
    quantifier?: ExplainLine['quantifier'],
    outer?: RegexNode,
  ) => {
    // A quantified element shows its quantifier in its source (`\d{4}`).
    const sourceOf = (inner: string) =>
      outer ? shorten(inner + pattern.slice(node.end, outer.end)) : shorten(inner);
    switch (node.type) {
      case 'sequence':
        for (const item of node.items) walk(item, depth);
        return;
      case 'alternation':
        line(
          node,
          depth,
          { key: 'alternation', params: { count: node.branches.length } },
          quantifier,
          '|',
        );
        node.branches.forEach((branch, index) => {
          lines.push({
            depth: depth + 1,
            source: shorten(pattern.slice(branch.start, branch.end)) || '∅',
            start: branch.start,
            end: branch.end,
            phrase: { key: 'branch', params: { n: index + 1 } },
          });
          if (branch.start === branch.end)
            lines.push({
              depth: depth + 2,
              source: '∅',
              start: branch.start,
              end: branch.end,
              phrase: { key: 'empty' },
            });
          else walk(branch, depth + 2);
        });
        return;
      case 'quantified': {
        const { min, max, lazy } = node;
        const phrase: Phrase =
          min === 0 && max === null
            ? { key: 'zeroOrMore' }
            : min === 1 && max === null
              ? { key: 'oneOrMore' }
              : min === 0 && max === 1
                ? { key: 'optional' }
                : max === null
                  ? { key: 'atLeast', params: { n: min } }
                  : min === max
                    ? { key: 'exactly', params: { n: min } }
                    : { key: 'between', params: { min, max } };
        walk(node.target, depth, { ...phrase, lazy }, node);
        return;
      }
      case 'literal':
        line(
          node,
          depth,
          {
            // "Ignoring case" only says something about letters.
            key:
              options.ignoreCase && /\p{L}/u.test(node.text)
                ? 'literalIgnoreCase'
                : node.text.length > 1
                  ? 'literal'
                  : 'literalChar',
            params: { text: [...node.text].map(visibleChar).join('') },
          },
          quantifier,
          sourceOf(node.text),
        );
        return;
      case 'char':
        line(
          node,
          depth,
          charPhrase(node.char, node.how),
          quantifier,
          sourceOf(pattern.slice(node.start, node.end)),
        );
        return;
      case 'any':
        line(
          node,
          depth,
          { key: options.singleline ? 'anySingleline' : 'any' },
          quantifier,
          sourceOf('.'),
        );
        return;
      case 'anchor': {
        const key =
          node.anchor === 'lineStart'
            ? options.multiline
              ? 'lineStart'
              : 'textStartCaret'
            : node.anchor === 'lineEnd'
              ? options.multiline
                ? 'lineEnd'
                : 'textEndDollar'
              : node.anchor;
        line(node, depth, { key }, quantifier, sourceOf(pattern.slice(node.start, node.end)));
        return;
      }
      case 'set':
        line(
          node,
          depth,
          setPhrase(node.set, node.name, options, dotnet),
          quantifier,
          sourceOf(pattern.slice(node.start, node.end)),
        );
        return;
      case 'class':
        line(
          node,
          depth,
          { key: node.negated ? 'negatedClass' : 'class' },
          quantifier,
          sourceOf(pattern.slice(node.start, node.end)),
          node.items.map((item) => itemPhrase(item, options, dotnet)),
        );
        return;
      case 'backref':
        line(
          node,
          depth,
          { key: /^\d+$/.test(node.ref) ? 'backref' : 'backrefNamed', params: { ref: node.ref } },
          quantifier,
          sourceOf(pattern.slice(node.start, node.end)),
        );
        return;
      case 'options':
        options = withOptions(options, node.on, node.off);
        line(node, depth, { key: 'options', params: { on: node.on || '—', off: node.off || '—' } });
        return;
      case 'comment':
        line(node, depth, { key: 'comment', params: { text: node.text.trim() } });
        return;
      case 'group': {
        const head = pattern.slice(node.start, node.bodyStart);
        const params: Record<string, string | number> = {};
        if (node.index !== undefined) params.index = node.index;
        if (node.name) params.name = node.name;
        if (node.other) params.other = node.other;
        if (node.options) params.options = node.options;
        const key = node.kind === 'balancing' && node.name ? 'balancingNamed' : node.kind;
        // An unnamed group under ExplicitCapture does not capture.
        const phraseKey = key === 'capture' && node.index === undefined ? 'noncapture' : key;
        const quantText = outer ? pattern.slice(node.end, outer.end) : '';
        lines.push({
          depth,
          source: shorten(`${head}…)${quantText}`),
          start: node.start,
          end: outer?.end ?? node.end,
          phrase: { key: phraseKey, params },
          ...(quantifier ? { quantifier } : {}),
        });
        const saved = options;
        if (node.kind === 'scopedOptions' && node.options) {
          const [on, off = ''] = node.options.split('-');
          options = withOptions(options, on, off);
        }
        if (node.body.start === node.body.end)
          lines.push({
            depth: depth + 1,
            source: '∅',
            start: node.bodyStart,
            end: node.bodyStart,
            phrase: { key: 'empty' },
          });
        else walk(node.body, depth + 1);
        options = saved;
        return;
      }
    }
  };

  if (parsed.ast.start === parsed.ast.end && !pattern)
    return [{ depth: 0, source: '∅', start: 0, end: 0, phrase: { key: 'empty' } }];
  walk(parsed.ast, 0);
  return lines;
}

// Regular expression tester of the developer toolbox: matches with their groups and positions,
// the replacement, and the constructs of .NET's engine that JavaScript's lacks (the patterns of
// a C# project are .NET ones). The matching itself runs in a worker that is stopped after a
// time limit (regexWorker.ts), so that a catastrophic pattern never freezes Baku. Pure, tested.

export interface RegexMatch {
  index: number;
  /** Matched text. */
  value: string;
  /** Numbered then named groups: `null` when a group did not take part. */
  groups: { name: string; value: string | null; index: number | null }[];
}

export interface RegexRun {
  matches: RegexMatch[];
  /** More matches than the limit: the list is cut. */
  truncated: boolean;
  /** The text with the replacement, when one is given. */
  replaced?: string;
}

export const MATCH_LIMIT = 1000;

/** Runs a pattern (throws `{ code: 'invalid-regex', detail }` on a syntax error). */
export function runRegex(
  pattern: string,
  flags: string,
  text: string,
  replacement?: string,
): RegexRun {
  let re: RegExp;
  try {
    re = new RegExp(pattern, `${[...new Set(flags.replace(/[gd]/g, ''))].join('')}gd`);
  } catch (error) {
    throw { code: 'invalid-regex', detail: (error as Error).message };
  }
  const matches: RegexMatch[] = [];
  let truncated = false;
  const names = captureNames(pattern);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (matches.length >= MATCH_LIMIT) {
      truncated = true;
      break;
    }
    const indices = m.indices ?? [];
    const groups: RegexMatch['groups'] = [];
    // Named groups are numbered too: each group once, by its name when it has one.
    for (let g = 1; g < m.length; g++)
      groups.push({
        name: names[g - 1] ?? String(g),
        value: m[g] ?? null,
        index: indices[g]?.[0] ?? null,
      });
    matches.push({ index: m.index, value: m[0], groups });
    // An empty match moves on by one character (as String.prototype.matchAll does).
    if (m[0] === '') re.lastIndex += 1;
  }
  return {
    matches,
    truncated,
    ...(replacement !== undefined
      ? { replaced: text.replace(re, dotnetReplacement(replacement)) }
      : {}),
  };
}

/** The capturing groups of a pattern in order: their name, or `undefined` when numbered only. */
export function captureNames(pattern: string): (string | undefined)[] {
  const names: (string | undefined)[] = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === '(') {
      if (pattern[i + 1] !== '?') names.push(undefined);
      else {
        const named = /^\?<([A-Za-z_$][\w$]*)>/.exec(pattern.slice(i + 1));
        if (named) names.push(named[1]);
      }
    }
  }
  return names;
}

/** .NET's `${name}` is JavaScript's `$<name>`; `$0` is `$&`. */
export const dotnetReplacement = (replacement: string) =>
  replacement.replace(/\$\{([A-Za-z_]\w*)\}/g, '$<$1>').replace(/\$0(?!\d)/g, '$$&');

export type DotnetDifference =
  | 'inline-options'
  | 'atomic-group'
  | 'possessive'
  | 'anchors'
  | 'balancing-group'
  | 'comment'
  | 'conditional'
  | 'named-group-quote'
  | 'unicode-class';

/**
 * Constructs a .NET pattern may use that JavaScript reads differently or refuses: the tester
 * says so instead of showing results that would differ from the C# program's.
 */
export function dotnetDifferences(pattern: string): DotnetDifference[] {
  const found = new Set<DotnetDifference>();
  const rules: [RegExp, DotnetDifference][] = [
    [/\(\?[imnsx-]+\)|\(\?[imnsx-]+:/, 'inline-options'],
    [/\(\?>/, 'atomic-group'],
    [/[*+?}]\+/, 'possessive'],
    [/\\[AZzG]/, 'anchors'],
    [/\(\?<\w*-\w+>|\(\?'\w*-\w+'/, 'balancing-group'],
    [/\(\?#/, 'comment'],
    [/\(\?\(/, 'conditional'],
    [/\(\?'\w+'/, 'named-group-quote'],
    // Named blocks (`\p{IsGreek}`) exist only in .NET.
    [/\\p\{Is\w+\}/, 'unicode-class'],
  ];
  // Escaped characters (`\\(`) never count.
  const plain = pattern.replace(/\\\\/g, '');
  for (const [re, difference] of rules) if (re.test(plain)) found.add(difference);
  return [...found];
}

/** C# code that runs the pattern (verbatim string, options from the flags). */
export function csharpRegex(pattern: string, flags: string): string {
  const options = [
    flags.includes('i') && 'RegexOptions.IgnoreCase',
    flags.includes('m') && 'RegexOptions.Multiline',
    flags.includes('s') && 'RegexOptions.Singleline',
  ].filter(Boolean);
  const args = options.length ? `, ${options.join(' | ')}` : '';
  return `var regex = new Regex(@"${pattern.replace(/"/g, '""')}"${args});`;
}

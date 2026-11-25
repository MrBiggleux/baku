// The layers between a pattern and the code: a C# string (`"\\d+"`, `@"\d+"`, `"""\d+"""`), a
// JavaScript regex literal (`/\d+/`) or string (`'\\d+'`), an HTML attribute (`pattern="\d+"`).
// Decoding keeps where each character of the pattern is in the code (errors underlined at the
// right place, completions inserted there); encoding writes a pattern back. Pure, tested.

export type LiteralEncoding =
  | 'cs-regular'
  | 'cs-verbatim'
  | 'cs-raw'
  | 'js-regex'
  | 'js-double'
  | 'js-single'
  | 'js-template'
  | 'html-attr';

export interface Decoded {
  text: string;
  /** `map[i]`: offset in the literal's content of the pattern's character `i`; one more at the end. */
  map: number[];
  /** Escapes a JavaScript string drops (`'\d'` is `d`): where, and the letter lost. */
  lost: { offset: number; char: string }[];
}

const CS_ESCAPES: Record<string, string> = {
  "'": "'",
  '"': '"',
  '\\': '\\',
  '0': '\0',
  a: '\x07',
  b: '\b',
  e: '\x1b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};

const JS_ESCAPES: Record<string, string> = {
  "'": "'",
  '"': '"',
  '`': '`',
  '\\': '\\',
  '0': '\0',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  $: '$',
};

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

export function decodeLiteral(content: string, encoding: LiteralEncoding): Decoded {
  let text = '';
  const map: number[] = [];
  const lost: Decoded['lost'] = [];
  const push = (s: string, at: number) => {
    for (const ch of s) {
      for (let k = 0; k < ch.length; k++) map.push(at);
      text += ch;
    }
  };
  let i = 0;
  while (i < content.length) {
    const c = content[i];
    if (
      (encoding === 'cs-regular' || encoding.startsWith('js-')) &&
      encoding !== 'js-regex' &&
      c === '\\'
    ) {
      const e = content[i + 1];
      const table = encoding === 'cs-regular' ? CS_ESCAPES : JS_ESCAPES;
      if (e === undefined) {
        push('\\', i);
        i++;
      } else if (table[e] !== undefined) {
        push(table[e], i);
        i += 2;
      } else if (e === 'u' && /^[0-9a-fA-F]{4}/.test(content.slice(i + 2))) {
        push(String.fromCharCode(parseInt(content.slice(i + 2, i + 6), 16)), i);
        i += 6;
      } else if (
        e === 'x' &&
        encoding !== 'cs-regular' &&
        /^[0-9a-fA-F]{2}/.test(content.slice(i + 2))
      ) {
        push(String.fromCharCode(parseInt(content.slice(i + 2, i + 4), 16)), i);
        i += 4;
      } else if (e === 'x' && encoding === 'cs-regular') {
        const hex = /^[0-9a-fA-F]{1,4}/.exec(content.slice(i + 2));
        push(hex ? String.fromCharCode(parseInt(hex[0], 16)) : 'x', i);
        i += 2 + (hex?.[0].length ?? 0);
      } else if (e === '\n' && encoding !== 'cs-regular') {
        // A line continuation.
        i += 2;
      } else {
        // JavaScript drops the backslash of an unknown escape (`'\d'` is `d`); C# refuses it to
        // compile (the language server says so): the pattern keeps the letter.
        if (encoding !== 'cs-regular') lost.push({ offset: i, char: e });
        push(encoding === 'cs-regular' ? `\\${e}` : e, i);
        i += 2;
      }
    } else if (encoding === 'cs-verbatim' && c === '"' && content[i + 1] === '"') {
      push('"', i);
      i += 2;
    } else if (encoding === 'html-attr' && c === '&') {
      const m = /^&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/.exec(content.slice(i));
      if (m) {
        const body = m[1];
        push(
          body[0] === '#'
            ? String.fromCodePoint(
                body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10),
              )
            : (ENTITIES[body] ?? m[0]),
          i,
        );
        i += m[0].length;
      } else {
        push('&', i);
        i++;
      }
    } else {
      push(c, i);
      i++;
    }
  }
  map.push(content.length);
  return { text, map, lost };
}

/** A pattern written for a literal's content (the quotes and prefixes are not included). */
export function encodeLiteral(pattern: string, encoding: LiteralEncoding): string {
  switch (encoding) {
    case 'cs-regular':
      return pattern
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\t/g, '\\t');
    case 'cs-verbatim':
      return pattern.replace(/"/g, '""');
    case 'cs-raw':
      return pattern;
    case 'js-regex': {
      // A `/` outside a class ends the literal: escaped.
      let out = '';
      let inClass = false;
      for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === '\\') {
          out += c + (pattern[i + 1] ?? '');
          i++;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        out += c === '/' && !inClass ? '\\/' : c === '\n' ? '\\n' : c;
      }
      return out;
    }
    case 'js-double':
    case 'js-single':
    case 'js-template': {
      const quote = encoding === 'js-double' ? '"' : encoding === 'js-single' ? "'" : '`';
      let out = pattern
        .replace(/\\/g, '\\\\')
        .replace(new RegExp(quote, 'g'), `\\${quote}`)
        .replace(/\n/g, '\\n');
      if (encoding === 'js-template') out = out.replace(/\$\{/g, '\\${');
      return out;
    }
    case 'html-attr':
      return pattern.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }
}

/** The whole literal (quotes and prefix) for a pattern: what "Convert to verbatim" writes. */
export function literalOf(pattern: string, encoding: LiteralEncoding): string {
  const body = encodeLiteral(pattern, encoding);
  switch (encoding) {
    case 'cs-regular':
      return `"${body}"`;
    case 'cs-verbatim':
      return `@"${body}"`;
    case 'cs-raw': {
      // More quotes than the longest run in the pattern; a pattern ending with `"` stays apart.
      const run = Math.max(2, ...[...pattern.matchAll(/"+/g)].map((m) => m[0].length));
      const quotes = '"'.repeat(run + 1);
      return `${quotes}${body}${quotes}`;
    }
    case 'js-regex':
      return `/${body}/`;
    case 'js-double':
      return `"${body}"`;
    case 'js-single':
      return `'${body}'`;
    case 'js-template':
      return `\`${body}\``;
    case 'html-attr':
      return `"${body}"`;
  }
}

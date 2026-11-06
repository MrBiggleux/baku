// JSON with comments (JSONC), as VS Code writes its `settings.json`, `keybindings.json`,
// `launch.json` and `tasks.json`: `//` and `/* */` comments and trailing commas are allowed.
// Pure functions, tested in jsonc.test.ts.

/**
 * The text as strict JSON: comments replaced by spaces (positions kept for the error offsets)
 * and the commas before `]` or `}` removed. Strings are left untouched.
 */
export function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      // A string, escapes included, copied as it is.
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') {
        out += ' ';
        i++;
      }
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (; i < stop; i++) out += text[i] === '\n' ? '\n' : ' ';
    } else if (c === ',') {
      // A trailing comma: the next significant character closes the array or object.
      let j = i + 1;
      for (;;) {
        while (j < n && /\s/.test(text[j])) j++;
        if (text[j] === '/' && text[j + 1] === '/') {
          while (j < n && text[j] !== '\n') j++;
        } else if (text[j] === '/' && text[j + 1] === '*') {
          const end = text.indexOf('*/', j + 2);
          j = end < 0 ? n : end + 2;
        } else break;
      }
      out += text[j] === ']' || text[j] === '}' ? ' ' : ',';
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Parses JSONC (a byte order mark allowed); throws a `SyntaxError` like `JSON.parse`. */
export function parseJsonc(text: string): unknown {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const stripped = stripJsonc(body);
  return stripped.trim() ? JSON.parse(stripped) : undefined;
}

/** A plain object (not an array, not `null`). */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

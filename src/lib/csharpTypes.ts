// Types declared at the top of a C# file (issue #72), to rename a type with its file as Rider
// does: a `.cs` file renamed from `Order.cs` to `PurchaseOrder.cs` that declares exactly one
// top-level type named `Order` offers to rename the type (through the C# language server), and
// a type renamed while it is alone in a file named after it offers to rename the file. A
// tolerant scan of the text (comments, strings, preprocessor lines skipped; file-scoped and
// block namespaces); nested types are not top-level. Pure, tested.

export interface TopLevelType {
  /** `class`, `struct`, `interface`, `enum`, `record`, `delegate`. */
  kind: string;
  /** Name without its type parameters (`Repository` of `Repository<T>`); `''` for a delegate. */
  name: string;
  /** Offset of the name in the text. */
  offset: number;
}

const TYPE_KEYWORDS = new Set(['class', 'struct', 'interface', 'enum', 'record', 'delegate']);

/** Index after a string literal starting at `i` (regular, verbatim, raw, interpolated). */
function skipString(text: string, i: number): number {
  let j = i;
  let verbatim = false;
  while (text[j] === '$' || text[j] === '@') {
    if (text[j] === '@') verbatim = true;
    j++;
  }
  // Raw string literal: three quotes or more, closed by as many.
  const quotes = /^"{3,}/.exec(text.slice(j))?.[0];
  if (quotes) {
    const end = text.indexOf(quotes, j + quotes.length);
    return end < 0 ? text.length : end + quotes.length;
  }
  j++;
  while (j < text.length) {
    const c = text[j];
    if (c === '"') {
      if (verbatim && text[j + 1] === '"') {
        j += 2;
        continue;
      }
      return j + 1;
    }
    if (c === '\\' && !verbatim) j += 2;
    else if (c === '\n' && !verbatim) return j;
    else j++;
  }
  return text.length;
}

/** Types declared outside any other type, in order. */
export function topLevelTypes(text: string): TopLevelType[] {
  const types: TopLevelType[] = [];
  // Open braces: those of namespaces keep the declarations top-level.
  const stack: ('namespace' | 'other')[] = [];
  let pending: 'namespace' | 'type' | null = null;
  const topLevel = () => stack.every((s) => s === 'namespace');
  let i = 0;
  let lineStart = true;
  while (i < text.length) {
    const c = text[i];
    if (c === '\n') {
      lineStart = true;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (lineStart && c === '#') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
      continue;
    }
    lineStart = false;
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (c === '"' || ((c === '$' || c === '@') && /^[$@]+"/.test(text.slice(i, i + 4)))) {
      i = skipString(text, i);
    } else if (c === "'") {
      const end = /^'(\\.|[^'\\])*'/.exec(text.slice(i, i + 12));
      i += end ? end[0].length : 1;
    } else if (c === '{') {
      stack.push(pending === 'namespace' ? 'namespace' : 'other');
      pending = null;
      i++;
    } else if (c === '}') {
      stack.pop();
      i++;
    } else if (c === ';') {
      // `namespace A;` (file-scoped), `record R(int X);`, `delegate void D();`.
      pending = null;
      i++;
    } else if (/[A-Za-z_@]/.test(c)) {
      const word = /^@?[A-Za-z_]\w*/.exec(text.slice(i))![0];
      if (word === 'namespace' && topLevel()) pending = 'namespace';
      else if (TYPE_KEYWORDS.has(word) && topLevel() && pending !== 'type') {
        pending = 'type';
        // `record struct R`, `record class R`: the name comes after the second keyword.
        let j = i + word.length;
        let next = /^\s*(@?[A-Za-z_]\w*)/.exec(text.slice(j));
        if (word === 'record' && next && (next[1] === 'struct' || next[1] === 'class')) {
          j += next[0].length;
          next = /^\s*(@?[A-Za-z_]\w*)/.exec(text.slice(j));
        }
        if (word === 'delegate') types.push({ kind: word, name: '', offset: i });
        else if (next) {
          const offset = j + next[0].length - next[1].length;
          types.push({ kind: word, name: next[1].replace(/^@/, ''), offset });
        }
      }
      i += word.length;
    } else i++;
  }
  return types;
}

/** A C# identifier (what a file name may become as a type name). */
export const isIdentifier = (name: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);

const stemOf = (name: string) => name.replace(/\.cs$/i, '');

/**
 * The type to rename with a `.cs` file renamed from `from` to `to` (file names): the one
 * top-level type of `text` named after the old file; `null` otherwise (several types, another
 * name, not a C# file, a new name that is no identifier).
 */
export function typeToRename(
  from: string,
  to: string,
  text: string,
): { from: string; to: string; offset: number } | null {
  if (!/\.cs$/i.test(from) || !/\.cs$/i.test(to)) return null;
  const [oldName, newName] = [stemOf(from), stemOf(to)];
  if (oldName === newName || !isIdentifier(newName)) return null;
  const types = topLevelTypes(text);
  if (types.length !== 1 || types[0].name !== oldName) return null;
  return { from: oldName, to: newName, offset: types[0].offset };
}

/**
 * The file name to give a `.cs` file after its type was renamed from `from` to `to`: when the
 * file was named after the type and the type is alone in it (`text`, after the rename).
 */
export function fileToRename(fileName: string, from: string, to: string, text: string) {
  if (!/\.cs$/i.test(fileName) || stemOf(fileName) !== from || from === to) return null;
  const types = topLevelTypes(text);
  return types.length === 1 && types[0].name === to ? `${to}.cs` : null;
}

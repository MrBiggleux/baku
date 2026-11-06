// Demo engine: inlay hints of a C# document (`textDocument/inlayHint`), as Roslyn gives them
// with Baku's settings (roslyn.rs): the type of a `var` whose value is a literal or an object
// creation, and the name of a parameter for a literal argument of a method declared in the
// document. A few regular expressions, enough for the demo files.

interface Position {
  line: number;
  character: number;
}

export interface DemoInlayHint {
  position: Position;
  label: string;
  /** 1: type, 2: parameter (LSP `InlayHintKind`). */
  kind: 1 | 2;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

const positionAt = (text: string, offset: number): Position => {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { line, character: offset - (before.lastIndexOf('\n') + 1) };
};

/** Type of a literal (`null`: not a literal). */
function literalType(value: string): string | null {
  const v = value.trim();
  if (/^\$?@?"/.test(v)) return 'string';
  if (/^'.'$/.test(v)) return 'char';
  if (/^(true|false)$/.test(v)) return 'bool';
  if (/^-?\d+(\.\d+)?m$/i.test(v)) return 'decimal';
  if (/^-?\d+\.\d+$/.test(v)) return 'double';
  if (/^-?\d+L$/i.test(v)) return 'long';
  if (/^-?\d+$/.test(v)) return 'int';
  return null;
}

const isLiteral = (value: string) => literalType(value) !== null || value.trim() === 'null';

/** Arguments of a call, split at the top-level commas (strings and nested calls kept whole). */
function splitArgs(text: string): { value: string; offset: number }[] {
  const out: { value: string; offset: number }[] = [];
  let depth = 0;
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      out.push({ value: text.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  if (text.slice(start).trim()) out.push({ value: text.slice(start), offset: start });
  return out;
}

/** What a few calls of the demo sources return (the types Roslyn would infer). */
const KNOWN_RETURNS: [RegExp, string][] = [
  [/^WebApplication\.CreateBuilder\(/, 'WebApplicationBuilder'],
  [/^builder\.Build\(\)/, 'WebApplication'],
  [/^Order\.Create\(/, 'Order'],
  [/^_lines\.Find\(/, 'OrderLine?'],
];

/**
 * Hints of a document between two offsets (the visible range Monaco asks for); `sources`: the
 * other files of the project, whose methods give their parameter names too.
 */
export function demoInlayHints(
  text: string,
  from = 0,
  to = text.length,
  sources: readonly string[] = [],
): DemoInlayHint[] {
  const hints: DemoInlayHint[] = [];
  // Types of `var`: `var total = 0m;`, `var order = Order.Create(...)` (not of a `new`: obvious).
  for (const m of text.matchAll(/\bvar\s+(\w+)\s*=\s*([^;\n]+)/g)) {
    const value = m[2].trim();
    const type = literalType(value) ?? KNOWN_RETURNS.find(([call]) => call.test(value))?.[1];
    if (!type) continue;
    const end = m.index + m[0].indexOf(m[1]) + m[1].length;
    if (end < from || end > to) continue;
    hints.push({
      position: positionAt(text, end),
      label: `: ${type}`,
      kind: 1,
      paddingLeft: false,
    });
  }
  // Parameters of the methods declared here: `Discount(decimal rate, bool rounded)`.
  const signatures = new Map<string, string[]>();
  for (const m of [...sources, text]
    .join('\n')
    .matchAll(
      /\b(?:public|private|protected|internal|static|async|override|virtual)[\w<>[\],.?\s]*?\s(\w+)\s*\(([^)]*)\)\s*(?:\{|=>|where|\n)/g,
    )) {
    const names = m[2]
      .split(',')
      .map(
        (p) =>
          p
            .trim()
            .replace(/\s*=.*$/, '')
            .split(/\s+/)
            .pop() ?? '',
      )
      .filter(Boolean);
    if (names.length) signatures.set(m[1], names);
  }
  for (const m of text.matchAll(/\b(\w+)\s*\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g)) {
    const names = signatures.get(m[1]);
    if (!names) continue;
    // The declaration itself is not a call.
    if (
      /\b(void|Task|bool|int|string|decimal|[A-Z]\w*)\s*$/.test(
        text.slice(Math.max(0, m.index - 40), m.index),
      ) &&
      /\)\s*(\{|=>)/.test(text.slice(m.index + m[0].length - 1, m.index + m[0].length + 4))
    )
      continue;
    const argsStart = m.index + m[0].indexOf('(') + 1;
    splitArgs(m[2]).forEach((arg, i) => {
      const name = names[i];
      if (!name || !isLiteral(arg.value)) return;
      const lead = arg.value.length - arg.value.trimStart().length;
      const offset = argsStart + arg.offset + lead;
      if (offset < from || offset > to) return;
      hints.push({
        position: positionAt(text, offset),
        label: `${name}:`,
        kind: 2,
        paddingRight: true,
      });
    });
  }
  return hints.sort(
    (a, b) => a.position.line - b.position.line || a.position.character - b.position.character,
  );
}

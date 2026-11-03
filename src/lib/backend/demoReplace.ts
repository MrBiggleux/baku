/*
 * Replace in files of the demo engine (issue #71), as `baku_core::replace` does it: the
 * occurrences of the search with their replacements (regex groups `$1`, `${name}`, `$0` / `$&`,
 * `$$`, `\n` and `\t`), the fingerprint of each text (FNV-1a 64 bits), edits applied with the
 * edits that undo them. Only depends on types (engine split, vite.config.ts).
 */
import type { ReplaceApplied, ReplaceEdit, ReplaceOccurrence, SearchOptions } from '../types';

/** Fingerprint of a text, as the engine computes it (FNV-1a over UTF-8, 16 hex digits). */
export function demoDigest(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text))
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return hash.toString(16).padStart(16, '0');
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function regexOf(options: SearchOptions): RegExp {
  const source = options.regex ? options.query : escapeRegex(options.query);
  const word = '[\\p{L}\\p{N}_]';
  return new RegExp(
    options.wholeWord ? `(?<!${word})(?:${source})(?!${word})` : source,
    `gu${options.caseSensitive ? '' : 'i'}`,
  );
}

/** A regex replacement expanded for one match (the engine's syntax, as ripgrep's). */
function expand(replacement: string, match: RegExpMatchArray, eol: string): string {
  return replacement.replace(
    /\\n|\\t|\\\\|\$\$|\$&|\$\{(\w+)\}|\$(\d+|[A-Za-z_]\w*)/g,
    (all, braced?: string, bare?: string) => {
      if (all === '\\n') return eol;
      if (all === '\\t') return '\t';
      if (all === '\\\\') return '\\';
      if (all === '$$') return '$';
      if (all === '$&') return match[0];
      const name = braced ?? bare ?? '';
      return (/^\d+$/.test(name) ? match[Number(name)] : match.groups?.[name]) ?? '';
    },
  );
}

/** The occurrences of the search in a text, each with its replacement. */
export function demoOccurrences(
  text: string,
  options: SearchOptions,
  replacement: string,
): ReplaceOccurrence[] {
  if (!options.query) return [];
  let regex: RegExp;
  try {
    regex = regexOf(options);
  } catch (error) {
    throw { code: 'invalid-pattern', subject: options.query, detail: String(error) };
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const out: ReplaceOccurrence[] = [];
  text.split('\n').forEach((raw, index) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    for (const m of line.matchAll(regex)) {
      if (!m[0].length) continue;
      out.push({
        line: index + 1,
        column: (m.index ?? 0) + 1,
        length: m[0].length,
        text: options.regex ? expand(replacement, m, eol) : replacement,
        lineText: line,
        lineStart: 0,
      });
    }
  });
  return out;
}

/** `text` with the edits applied, and the edits that undo them (as `apply_edits`). */
export function demoApplyEdits(text: string, edits: readonly ReplaceEdit[]) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const offset = (line: number, column: number) => {
    const start = starts[line - 1];
    if (start === undefined) throw { code: 'invalid-data', detail: 'edit outside the text' };
    return start + column - 1;
  };
  const ranges = edits
    .map((e) => ({ from: offset(e.line, e.column), to: offset(e.endLine, e.endColumn), e }))
    .sort((a, b) => a.from - b.from);
  let out = '';
  let done = 0;
  const replaced: { from: number; to: number; old: string }[] = [];
  for (const { from, to, e } of ranges) {
    out += text.slice(done, from);
    const at = out.length;
    out += e.text;
    replaced.push({ from: at, to: out.length, old: text.slice(from, to) });
    done = to;
  }
  out += text.slice(done);
  const position = (at: number) => {
    const before = out.slice(0, at);
    const line = before.split('\n').length;
    return { line, column: at - before.lastIndexOf('\n') };
  };
  const undo = replaced.map((r): ReplaceEdit => {
    const start = position(r.from);
    const end = position(r.to);
    return {
      line: start.line,
      column: start.column,
      endLine: end.line,
      endColumn: end.column,
      text: r.old,
    };
  });
  return { text: out, undo };
}

/** Result of an application: the new fingerprint and the edits that undo it. */
export function demoApplied(text: string, undo: ReplaceEdit[]): ReplaceApplied {
  return { digest: demoDigest(text), undo };
}

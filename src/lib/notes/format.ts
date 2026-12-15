// Formatting of a note (Notepad++'s "JSON Viewer" and "XML Tools"): JSON and XML indented or
// minified. Pure, tested; a text that is not well-formed is refused with the place of the
// problem (1-based line and column), never changed.
import type { NoteFormat } from './detect';

export type FormatResult =
  { ok: true; text: string } | { ok: false; line: number; column: number; reason: string };

export interface FormatOptions {
  /** Indentation unit: spaces (2, 4…) or a tab. */
  indent: string;
  /** Line end of the document. */
  eol: '\n' | '\r\n';
}

const DEFAULTS: FormatOptions = { indent: '  ', eol: '\n' };

/** 1-based line and column of an offset. */
export function placeOf(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, Math.min(offset, text.length)));
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

// ── JSON ─────────────────────────────────────────────────────────────────────────────────

function jsonFailure(text: string, error: unknown): FormatResult {
  const message = error instanceof Error ? error.message : String(error);
  // V8: "… at position 12 (line 2 column 3)" or "… at position 12".
  const lineColumn = /line (\d+) column (\d+)/.exec(message);
  if (lineColumn)
    return { ok: false, line: +lineColumn[1], column: +lineColumn[2], reason: message };
  const position = /position (\d+)/.exec(message);
  const place = placeOf(text, position ? +position[1] : text.length);
  return { ok: false, ...place, reason: message };
}

function formatJson(text: string, minify: boolean, options: FormatOptions): FormatResult {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    return jsonFailure(text, error);
  }
  if (minify) return { ok: true, text: JSON.stringify(value) };
  const pretty = JSON.stringify(value, null, options.indent);
  return { ok: true, text: options.eol === '\n' ? pretty : pretty.replace(/\n/g, options.eol) };
}

// ── XML ──────────────────────────────────────────────────────────────────────────────────

type XmlToken =
  | { kind: 'decl' | 'comment' | 'cdata' | 'doctype' | 'pi'; raw: string }
  | { kind: 'open'; raw: string; name: string; selfClosing: boolean }
  | { kind: 'close'; raw: string; name: string }
  | { kind: 'text'; raw: string };

class XmlError extends Error {
  constructor(
    readonly offset: number,
    reason: string,
  ) {
    super(reason);
  }
}

/** The end of a construct starting at `from` (`-1`: never closed). */
function endOf(text: string, from: number, close: string): number {
  const at = text.indexOf(close, from);
  return at < 0 ? -1 : at + close.length;
}

/** The end of a tag (`>` outside quoted attribute values). */
function tagEnd(text: string, from: number): number {
  let quote = '';
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i + 1;
    else if (c === '<') return -1;
  }
  return -1;
}

function tokenize(text: string): XmlToken[] {
  const tokens: XmlToken[] = [];
  const stack: { name: string; offset: number }[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '<') {
      const next = text.indexOf('<', i);
      const end = next < 0 ? text.length : next;
      tokens.push({ kind: 'text', raw: text.slice(i, end) });
      i = end;
      continue;
    }
    const rest = (prefix: string, at: number) => text.startsWith(prefix, at);
    let end: number;
    let kind: 'decl' | 'comment' | 'cdata' | 'doctype' | 'pi' | null = null;
    if (rest('<!--', i)) {
      end = endOf(text, i + 4, '-->');
      kind = 'comment';
    } else if (rest('<![CDATA[', i)) {
      end = endOf(text, i + 9, ']]>');
      kind = 'cdata';
    } else if (rest('<?', i)) {
      end = endOf(text, i + 2, '?>');
      kind = /^<\?xml[\s?]/i.test(text.slice(i, i + 6)) ? 'decl' : 'pi';
    } else if (/^<!doctype/i.test(text.slice(i, i + 9))) {
      // An internal subset (`[ … ]`) may hold `>`.
      const bracket = text.indexOf('[', i);
      const close = text.indexOf('>', i);
      end =
        bracket >= 0 && close >= 0 && bracket < close
          ? endOf(text, bracket, ']>')
          : close + 1 || -1;
      if (end === 0) end = -1;
      kind = 'doctype';
    } else {
      end = tagEnd(text, i + 1);
    }
    if (end < 0) throw new XmlError(i, 'unclosed');
    const raw = text.slice(i, end);
    if (kind) tokens.push({ kind, raw });
    else if (raw[1] === '/') {
      const name = raw.slice(2, -1).trim();
      const open = stack.pop();
      if (!open) throw new XmlError(i, `unexpected </${name}>`);
      if (open.name !== name) throw new XmlError(i, `expected </${open.name}>`);
      tokens.push({ kind: 'close', raw, name });
    } else {
      const match = /^<([A-Za-z_][\w.:-]*)/.exec(raw);
      if (!match) throw new XmlError(i, 'invalid tag');
      const selfClosing = raw.endsWith('/>');
      tokens.push({ kind: 'open', raw, name: match[1], selfClosing });
      if (!selfClosing) stack.push({ name: match[1], offset: i });
    }
    i = end;
  }
  const open = stack.pop();
  if (open) throw new XmlError(open.offset, `<${open.name}> not closed`);
  return tokens;
}

/** Attributes on one line, single spaces between them (quoted values untouched). */
function tidyTag(raw: string): string {
  let out = '';
  let quote = '';
  let space = false;
  for (const c of raw) {
    if (quote) {
      out += c;
      if (c === quote) quote = '';
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      continue;
    }
    if (space) out += ' ';
    space = false;
    if (c === '"' || c === "'") quote = c;
    out += c;
  }
  return out.replace(/ >$/, '>');
}

function formatXml(text: string, minify: boolean, options: FormatOptions): FormatResult {
  let tokens: XmlToken[];
  try {
    tokens = tokenize(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    if (!(error instanceof XmlError)) throw error;
    return { ok: false, ...placeOf(text, error.offset), reason: error.message };
  }
  if (minify)
    return {
      ok: true,
      text: tokens
        .filter((t) => t.kind !== 'text' || t.raw.trim())
        .map((t) => (t.kind === 'open' ? tidyTag(t.raw) : t.raw))
        .join(''),
    };

  const lines: string[] = [];
  let depth = 0;
  const pad = () => options.indent.repeat(depth);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    switch (token.kind) {
      case 'text': {
        const value = token.raw.trim();
        if (value) lines.push(pad() + value);
        break;
      }
      case 'open': {
        const tag = tidyTag(token.raw);
        if (token.selfClosing) {
          lines.push(pad() + tag);
          break;
        }
        // `<a>text</a>` and `<a></a>` stay on one line.
        const next = tokens[i + 1];
        const after = tokens[i + 2];
        if (next?.kind === 'close') {
          lines.push(pad() + tag + next.raw);
          i += 1;
          break;
        }
        if (next?.kind === 'text' && after?.kind === 'close' && !next.raw.includes('\n')) {
          lines.push(pad() + tag + next.raw.trim() + after.raw);
          i += 2;
          break;
        }
        lines.push(pad() + tag);
        depth++;
        break;
      }
      case 'close':
        depth = Math.max(0, depth - 1);
        lines.push(pad() + token.raw);
        break;
      default:
        lines.push(pad() + token.raw.trim());
    }
  }
  return { ok: true, text: lines.join(options.eol) };
}

/** A note's text formatted (indented) or minified. */
export function formatNote(
  text: string,
  format: NoteFormat,
  minify: boolean,
  options: Partial<FormatOptions> = {},
): FormatResult {
  const all = { ...DEFAULTS, ...options };
  return format === 'json' ? formatJson(text, minify, all) : formatXml(text, minify, all);
}

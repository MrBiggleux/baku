// A small XML reader that keeps the offsets of everything it reads (issue #62): the `.resx` and
// `.settings` editors change a file by splicing its text, so its formatting, comments, schema
// header and unknown elements stay as they were. Not a validating parser: it reads what Visual
// Studio and `ResXResourceWriter` write (elements, attributes, text, CDATA, comments,
// processing instructions, a DOCTYPE), and throws `XmlError` on what it cannot read.

export class XmlError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

export interface XmlAttribute {
  name: string;
  /** Decoded value. */
  value: string;
  /** Offsets of the raw value, quotes excluded. */
  valueStart: number;
  valueEnd: number;
}

export interface XmlElement {
  name: string;
  attributes: XmlAttribute[];
  /** Offset of `<`. */
  start: number;
  /** Offset after the `>` of the start tag (the end for a self-closing element). */
  openEnd: number;
  /** Offset of `</`, `openEnd` for a self-closing element. */
  closeStart: number;
  /** Offset after the last `>`. */
  end: number;
  selfClosing: boolean;
  children: XmlElement[];
}

const NAME = /[A-Za-z_:][\w.:-]*/y;

/** Decodes the entities of a text or attribute value. */
export function decodeXml(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (whole, entity: string) => {
    switch (entity.toLowerCase()) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
    }
    const code =
      entity[1] === 'x' || entity[1] === 'X'
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  });
}

/** Escapes a text for an element's content (as `XmlWriter` does: `&`, `<`, `>`). */
export const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Escapes a text for a double-quoted attribute value. */
export const escapeAttribute = (text: string) =>
  escapeText(text).replace(/"/g, '&quot;').replace(/\r/g, '&#xD;').replace(/\n/g, '&#xA;');

/** Reads a document; the root element and its descendants, with their offsets. */
export function parseXml(text: string): XmlElement {
  let i = 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  const fail = (message: string): never => {
    throw new XmlError(message, i);
  };
  const skipTo = (marker: string) => {
    const at = text.indexOf(marker, i);
    if (at < 0) fail(`unterminated, expected ${marker}`);
    i = at + marker.length;
  };
  const readName = () => {
    NAME.lastIndex = i;
    const match = NAME.exec(text);
    if (!match) fail('name expected');
    i += match![0].length;
    return match![0];
  };
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };

  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (text.startsWith('<!--', i)) skipTo('-->');
    else if (text.startsWith('<![CDATA[', i)) {
      if (!stack.length) fail('CDATA outside an element');
      skipTo(']]>');
    } else if (text.startsWith('<?', i)) skipTo('?>');
    else if (text.startsWith('<!', i)) {
      // DOCTYPE, with an internal subset in brackets.
      let depth = 0;
      for (i += 2; i < text.length; i++) {
        if (text[i] === '[') depth++;
        else if (text[i] === ']') depth--;
        else if (text[i] === '>' && depth <= 0) break;
      }
      i++;
    } else if (text.startsWith('</', i)) {
      const closeStart = i;
      i += 2;
      const name = readName();
      skipSpace();
      if (text[i] !== '>') fail('> expected');
      i++;
      const element = stack.pop();
      if (!element || element.name !== name) fail(`unexpected </${name}>`);
      element!.closeStart = closeStart;
      element!.end = i;
    } else {
      const start = i;
      i++;
      const name = readName();
      const attributes: XmlAttribute[] = [];
      for (;;) {
        skipSpace();
        if (text[i] === '>' || text.startsWith('/>', i)) break;
        if (i >= text.length) fail('unterminated start tag');
        const attribute = readName();
        skipSpace();
        if (text[i] !== '=') fail('= expected');
        i++;
        skipSpace();
        const quote = text[i];
        if (quote !== '"' && quote !== "'") fail('quote expected');
        const valueStart = ++i;
        const close = text.indexOf(quote, i);
        if (close < 0) fail('unterminated attribute');
        attributes.push({
          name: attribute,
          value: decodeXml(text.slice(valueStart, close)),
          valueStart,
          valueEnd: close,
        });
        i = close + 1;
      }
      const selfClosing = text[i] === '/';
      i += selfClosing ? 2 : 1;
      const element: XmlElement = {
        name,
        attributes,
        start,
        openEnd: i,
        closeStart: i,
        end: i,
        selfClosing,
        children: [],
      };
      const parent = stack.at(-1);
      if (parent) parent.children.push(element);
      else if (root) fail('second root element');
      else root = element;
      if (!selfClosing) stack.push(element);
    }
  }
  if (stack.length) throw new XmlError(`unclosed <${stack.at(-1)!.name}>`, text.length);
  if (!root) throw new XmlError('no root element', 0);
  return root;
}

/** Value of an attribute (by its full name, `xml:space`), `undefined` when absent. */
export const attr = (element: XmlElement, name: string) =>
  element.attributes.find((a) => a.name === name)?.value;

/** First child element of a name (local name: a prefix is ignored). */
export const child = (element: XmlElement, name: string) =>
  element.children.find((c) => localName(c.name) === name);

export const localName = (name: string) => name.slice(name.indexOf(':') + 1);

/** Text content of an element: its text and CDATA decoded, child elements' markup dropped. */
export function textOf(text: string, element: XmlElement): string {
  if (element.selfClosing) return '';
  const inner = text.slice(element.openEnd, element.closeStart);
  let out = '';
  let i = 0;
  while (i < inner.length) {
    const lt = inner.indexOf('<', i);
    const chunk = inner.slice(i, lt < 0 ? inner.length : lt);
    out += decodeXml(chunk);
    if (lt < 0) break;
    if (inner.startsWith('<![CDATA[', lt)) {
      const end = inner.indexOf(']]>', lt);
      out += inner.slice(lt + 9, end < 0 ? inner.length : end);
      i = end < 0 ? inner.length : end + 3;
    } else if (inner.startsWith('<!--', lt)) {
      const end = inner.indexOf('-->', lt);
      i = end < 0 ? inner.length : end + 3;
    } else {
      const end = inner.indexOf('>', lt);
      i = end < 0 ? inner.length : end + 1;
    }
  }
  return out;
}

/** Indentation of the line where `offset` is (its leading spaces and tabs). */
export function indentAt(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, offset))![0];
}

/** Line break used by a text (`\r\n` when its first one is). */
export const newlineOf = (text: string) => (/\r\n/.test(text.slice(0, 4096)) ? '\r\n' : '\n');

/** A text change: `[start, end)` replaced by `text`. */
export interface Splice {
  start: number;
  end: number;
  text: string;
}

/** Applies non-overlapping splices (in any order). */
export function applySplices(text: string, splices: readonly Splice[]): string {
  const sorted = [...splices].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const s of sorted) out = out.slice(0, s.start) + s.text + out.slice(s.end);
  return out;
}

/**
 * Range of an element with its line: from the start of its line when only spaces precede it,
 * to after its line break, so that a removal leaves no empty line.
 */
export function lineRange(text: string, element: XmlElement): { start: number; end: number } {
  let start = element.start;
  const before = text.lastIndexOf('\n', start - 1) + 1;
  if (/^[ \t]*$/.test(text.slice(before, start))) start = before;
  let end = element.end;
  const after = /^[ \t]*(\r?\n)?/.exec(text.slice(end))![0];
  if (start === before && after.endsWith('\n')) end += after.length;
  return { start, end };
}

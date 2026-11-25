// XML tool of the developer toolbox: a well-formedness check with the line and column of the
// fault (the same in every web view, which `DOMParser` is not), then formatting and minifying
// that keep comments, CDATA, processing instructions and `xml:space="preserve"` content.
// Not a validating parser (no DTD or XSD). Pure, tested.
import { positionAt, type TextPosition } from './json';

export type XmlNode =
  | {
      kind: 'element';
      name: string;
      /** Attributes as written: name, value (raw, entities kept), quote. */
      attributes: { name: string; value: string; quote: '"' | "'" }[];
      children: XmlNode[];
      /** `<a/>` in the source. */
      selfClosing: boolean;
    }
  /** Raw text (entities kept as written). */
  | { kind: 'text'; text: string }
  | { kind: 'cdata'; text: string }
  | { kind: 'comment'; text: string }
  /** `<?xml …?>`, `<?xml-stylesheet …?>`: the raw content between `<?` and `?>`. */
  | { kind: 'pi'; text: string }
  | { kind: 'doctype'; text: string };

export type XmlErrorCode =
  | 'unexpected-end'
  | 'no-root'
  | 'several-roots'
  | 'text-outside-root'
  | 'invalid-name'
  | 'mismatched-tag'
  | 'unclosed-tag'
  | 'unexpected-close'
  | 'duplicate-attribute'
  | 'attribute-without-value'
  | 'unquoted-attribute'
  | 'lt-in-attribute'
  | 'invalid-entity'
  | 'double-dash-in-comment'
  | 'misplaced-declaration'
  | 'expected-gt';

export interface XmlError extends TextPosition {
  code: XmlErrorCode;
  /** The element expected or found (mismatched tags), the attribute, the entity. */
  name?: string;
  expected?: string;
}

export type XmlParse = { ok: true; nodes: XmlNode[] } | { ok: false; error: XmlError };

const NAME = /^[A-Za-z_:À-￯][\w.:\-·À-￯]*/;
const ENTITY = /^&(?:[A-Za-z_][\w.-]*|#\d+|#x[0-9a-fA-F]+);/;

class Failure {
  constructor(
    readonly code: XmlErrorCode,
    readonly offset: number,
    readonly name?: string,
    readonly expected?: string,
  ) {}
}

/** Parses a document (or a fragment with `fragment`: several roots and loose text allowed). */
export function parseXml(text: string, options: { fragment?: boolean } = {}): XmlParse {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const fail = (code: XmlErrorCode, at = i, name?: string, expected?: string): never => {
    throw new Failure(code, at, name, expected);
  };
  /** Text or attribute value: every `&` must start an entity or a character reference. */
  const checkEntities = (raw: string, start: number) => {
    for (let k = raw.indexOf('&'); k >= 0; k = raw.indexOf('&', k + 1))
      if (!ENTITY.test(raw.slice(k, k + 40)))
        fail('invalid-entity', start + k, /^&[^\s;<&]{0,20}/.exec(raw.slice(k))?.[0]);
  };
  const name = (): string => {
    const match = NAME.exec(text.slice(i, i + 300));
    if (!match) fail(i >= text.length ? 'unexpected-end' : 'invalid-name');
    i += match![0].length;
    return match![0];
  };
  const spaces = () => {
    while (/\s/.test(text[i] ?? '')) i++;
  };

  const root: XmlNode[] = [];
  const stack: { node: Extract<XmlNode, { kind: 'element' }>; at: number }[] = [];
  const add = (node: XmlNode) =>
    (stack.length ? stack[stack.length - 1].node.children : root).push(node);
  let roots = 0;

  try {
    while (i < text.length) {
      if (text[i] !== '<') {
        const end = text.indexOf('<', i);
        const raw = text.slice(i, end < 0 ? text.length : end);
        if (!stack.length && raw.trim() && !options.fragment)
          fail('text-outside-root', i + raw.search(/\S/));
        if (raw.includes(']]>')) fail('invalid-entity', i + raw.indexOf(']]>'), ']]>');
        checkEntities(raw, i);
        add({ kind: 'text', text: raw });
        i += raw.length;
        continue;
      }
      const start = i;
      if (text.startsWith('<!--', i)) {
        const end = text.indexOf('-->', i + 4);
        if (end < 0) fail('unexpected-end', start);
        const body = text.slice(i + 4, end);
        const dash = body.indexOf('--');
        if (dash >= 0 || body.endsWith('-'))
          fail('double-dash-in-comment', i + 4 + (dash >= 0 ? dash : body.length - 1));
        add({ kind: 'comment', text: body });
        i = end + 3;
      } else if (text.startsWith('<![CDATA[', i)) {
        if (!stack.length && !options.fragment) fail('text-outside-root');
        const end = text.indexOf(']]>', i + 9);
        if (end < 0) fail('unexpected-end', start);
        add({ kind: 'cdata', text: text.slice(i + 9, end) });
        i = end + 3;
      } else if (text.startsWith('<!DOCTYPE', i)) {
        if (stack.length || roots) fail('misplaced-declaration');
        // The internal subset `[ … ]` may hold `>`.
        let k = i + 9;
        let depth = 0;
        for (; k < text.length; k++) {
          if (text[k] === '[') depth++;
          else if (text[k] === ']') depth--;
          else if (text[k] === '>' && depth <= 0) break;
        }
        if (k >= text.length) fail('unexpected-end', start);
        add({ kind: 'doctype', text: text.slice(i + 2, k) });
        i = k + 1;
      } else if (text.startsWith('<?', i)) {
        const end = text.indexOf('?>', i + 2);
        if (end < 0) fail('unexpected-end', start);
        const body = text.slice(i + 2, end);
        if (/^xml(\s|$)/i.test(body) && start > (text.charCodeAt(0) === 0xfeff ? 1 : 0))
          fail('misplaced-declaration');
        add({ kind: 'pi', text: body });
        i = end + 2;
      } else if (text[i + 1] === '/') {
        i += 2;
        const tag = name();
        spaces();
        if (text[i] !== '>') fail(i >= text.length ? 'unexpected-end' : 'expected-gt');
        const open = stack.pop();
        if (!open) fail('unexpected-close', start, tag);
        if (open!.node.name !== tag) fail('mismatched-tag', start, tag, open!.node.name);
        i++;
      } else {
        i++;
        if (!stack.length) {
          roots++;
          if (roots > 1 && !options.fragment) fail('several-roots', start);
        }
        const element: Extract<XmlNode, { kind: 'element' }> = {
          kind: 'element',
          name: name(),
          attributes: [],
          children: [],
          selfClosing: false,
        };
        for (;;) {
          const before = i;
          spaces();
          if (i >= text.length) fail('unexpected-end', start);
          if (text[i] === '>') {
            i++;
            add(element);
            stack.push({ node: element, at: start });
            break;
          }
          if (text.startsWith('/>', i)) {
            i += 2;
            element.selfClosing = true;
            add(element);
            break;
          }
          if (before === i) fail('expected-gt');
          const attrAt = i;
          const attr = name();
          spaces();
          if (text[i] !== '=') fail('attribute-without-value', attrAt, attr);
          i++;
          spaces();
          const quote = text[i];
          if (quote !== '"' && quote !== "'") fail('unquoted-attribute', i, attr);
          const end = text.indexOf(quote, i + 1);
          if (end < 0) fail('unexpected-end', i);
          const value = text.slice(i + 1, end);
          if (value.includes('<')) fail('lt-in-attribute', i + 1 + value.indexOf('<'), attr);
          checkEntities(value, i + 1);
          if (element.attributes.some((a) => a.name === attr))
            fail('duplicate-attribute', attrAt, attr);
          element.attributes.push({ name: attr, value, quote: quote as '"' | "'" });
          i = end + 1;
        }
      }
    }
    if (stack.length) {
      const open = stack[stack.length - 1];
      fail('unclosed-tag', open.at, open.node.name);
    }
    if (!roots && !options.fragment) fail('no-root', 0);
    return { ok: true, nodes: root };
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    return {
      ok: false,
      error: {
        code: error.code,
        ...positionAt(text, Math.min(error.offset, text.length)),
        ...(error.name !== undefined ? { name: error.name } : {}),
        ...(error.expected !== undefined ? { expected: error.expected } : {}),
      },
    };
  }
}

export interface XmlFormatOptions {
  /** Spaces per level, or a tab. */
  indent: number | '\t';
  /** Each attribute on its own line when an element has more than one. */
  attributesOnLines: boolean;
}

const preserves = (n: Extract<XmlNode, { kind: 'element' }>, inherited: boolean) => {
  const space = n.attributes.find((a) => a.name === 'xml:space')?.value;
  return space === 'preserve' ? true : space === 'default' ? false : inherited;
};

function startTag(n: Extract<XmlNode, { kind: 'element' }>, pad: string, onLines: boolean) {
  const attrs = n.attributes.map((a) => `${a.name}=${a.quote}${a.value}${a.quote}`);
  const head =
    onLines && attrs.length > 1
      ? `<${n.name} ${attrs[0]}${attrs
          .slice(1)
          .map((a) => `\n${pad}${' '.repeat(n.name.length + 2)}${a}`)
          .join('')}`
      : `<${n.name}${attrs.map((a) => ` ${a}`).join('')}`;
  return head;
}

const raw = (n: XmlNode): string => {
  switch (n.kind) {
    case 'element': {
      const head = startTag(n, '', false);
      return n.children.length || !n.selfClosing
        ? `${head}>${n.children.map(raw).join('')}</${n.name}>`
        : `${head}/>`;
    }
    case 'text':
      return n.text;
    case 'cdata':
      return `<![CDATA[${n.text}]]>`;
    case 'comment':
      return `<!--${n.text}-->`;
    case 'pi':
      return `<?${n.text}?>`;
    case 'doctype':
      return `<!${n.text}>`;
  }
};

/** Indented text. Mixed content (text beside elements) and preserved space stay as written. */
export function formatXml(nodes: readonly XmlNode[], options: XmlFormatOptions): string {
  const unit = options.indent === '\t' ? '\t' : ' '.repeat(options.indent);
  const lines: string[] = [];
  const write = (n: XmlNode, level: number, preserve: boolean) => {
    const pad = unit.repeat(level);
    if (n.kind === 'text') {
      const trimmed = n.text.trim();
      if (trimmed) lines.push(pad + trimmed);
      return;
    }
    if (n.kind !== 'element') {
      lines.push(pad + raw(n).trim());
      return;
    }
    const keep = preserves(n, preserve);
    const head = startTag(n, pad, options.attributesOnLines);
    const children = n.children.filter((c) => c.kind !== 'text' || c.text.trim() || keep);
    if (!children.length) {
      // As written: `<a />` stays empty-element, `<a></a>` keeps its end tag.
      lines.push(`${pad}${head}${n.selfClosing ? ' />' : `></${n.name}>`}`);
      return;
    }
    const mixed =
      children.some((c) => c.kind === 'text' || c.kind === 'cdata') &&
      children.some((c) => c.kind === 'element');
    const onlyText = children.every((c) => c.kind === 'text' || c.kind === 'cdata');
    if (keep || mixed || onlyText) {
      const inner =
        keep || mixed ? n.children.map(raw).join('') : children.map(raw).join('').trim();
      lines.push(`${pad}${head}>${inner}</${n.name}>`);
      return;
    }
    lines.push(`${pad}${head}>`);
    for (const child of children) write(child, level + 1, keep);
    lines.push(`${pad}</${n.name}>`);
  };
  for (const n of nodes) write(n, 0, false);
  return `${lines.join('\n')}\n`;
}

/** One line: whitespace between tags removed (not in mixed content or preserved space). */
export function minifyXml(nodes: readonly XmlNode[], options: { comments: boolean }): string {
  const write = (n: XmlNode, preserve: boolean): string => {
    if (n.kind === 'comment') return options.comments ? raw(n) : '';
    if (n.kind !== 'element') return n.kind === 'text' && !preserve && !n.text.trim() ? '' : raw(n);
    const keep = preserves(n, preserve);
    const mixed =
      n.children.some((c) => c.kind === 'text' && c.text.trim()) &&
      n.children.some((c) => c.kind === 'element');
    const head = startTag(n, '', false);
    const inner = n.children.map((c) => (mixed || keep ? raw(c) : write(c, keep))).join('');
    return inner || !n.selfClosing ? `${head}>${inner}</${n.name}>` : `${head}/>`;
  };
  return nodes.map((n) => write(n, false)).join('');
}

/** Counts for the status line: elements, attributes, deepest level. */
export function xmlStats(nodes: readonly XmlNode[]) {
  const stats = { elements: 0, attributes: 0, depth: 0 };
  const walk = (n: XmlNode, depth: number) => {
    if (n.kind !== 'element') return;
    stats.elements++;
    stats.attributes += n.attributes.length;
    stats.depth = Math.max(stats.depth, depth);
    for (const c of n.children) walk(c, depth + 1);
  };
  for (const n of nodes) walk(n, 1);
  return stats;
}

/**
 * Evaluates an XPath expression with the web view's own engine (`DOMParser` and
 * `document.evaluate`): the nodes found as text, or the value of a number, string or boolean
 * expression. Throws the engine's message when the expression is wrong.
 */
export function xpath(text: string, expression: string): string[] {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  // Default namespaces: `/configuration` should find `<configuration xmlns="…">`, as people type.
  const resolver = (prefix: string | null) =>
    prefix ? doc.documentElement.lookupNamespaceURI(prefix) : doc.documentElement.namespaceURI;
  const result = doc.evaluate(expression, doc, resolver, XPathResult.ANY_TYPE, null);
  switch (result.resultType) {
    case XPathResult.NUMBER_TYPE:
      return [String(result.numberValue)];
    case XPathResult.STRING_TYPE:
      return [result.stringValue];
    case XPathResult.BOOLEAN_TYPE:
      return [String(result.booleanValue)];
    default: {
      const out: string[] = [];
      const serializer = new XMLSerializer();
      for (let node = result.iterateNext(); node && out.length < 1000; node = result.iterateNext())
        out.push(
          node.nodeType === Node.ELEMENT_NODE
            ? serializer.serializeToString(node)
            : (node.nodeValue ?? ''),
        );
      return out;
    }
  }
}

// web.config / app.config transformations (XDT: `Web.Release.config` applied to `Web.config`),
// for the preview of what a publication deploys, as Visual Studio's "Preview Transform". A
// small XML tree that keeps the text around the elements (indentation, comments), the
// transforms Replace, Insert, InsertIfMissing, InsertBefore / InsertAfter (a path of the
// transform's level), Remove, RemoveAll, SetAttributes, RemoveAttributes, and the locators
// Match(…) and Condition(@a='x' [and|or …]). An XPath locator or an unknown transform is reported,
// never guessed. Pure and tested (xdt.test.ts).

export interface XmlElement {
  kind: 'element';
  name: string;
  /** In order, with their raw values (entities kept). */
  attributes: [string, string][];
  children: XmlNode[];
  /** `<a/>`. */
  selfClosing: boolean;
}
export type XmlNode = XmlElement | { kind: 'text'; text: string };

/** The document: what comes before and after the root element kept as text. */
export interface XmlDocument {
  prolog: string;
  root: XmlElement;
  epilog: string;
}

const NAME = /[A-Za-z_:][\w:.-]*/y;

/** Parses a document (elements, attributes, text; comments, CDATA and declarations kept as text). */
export function parseXml(text: string): XmlDocument {
  let i = 0;
  const fail = (message: string) => {
    throw new Error(`${message} at ${i}`);
  };
  const skipMarkup = () => {
    // Comments, CDATA, declarations, processing instructions: kept verbatim.
    const ends: [string, string][] = [
      ['<!--', '-->'],
      ['<![CDATA[', ']]>'],
      ['<?', '?>'],
      ['<!', '>'],
    ];
    for (const [open, close] of ends)
      if (text.startsWith(open, i)) {
        const end = text.indexOf(close, i + open.length);
        if (end < 0) fail(`unclosed ${open}`);
        const start = i;
        i = end + close.length;
        return text.slice(start, i);
      }
    return null;
  };
  const readText = () => {
    let out = '';
    while (i < text.length) {
      if (text[i] === '<') {
        const markup = skipMarkup();
        if (markup === null) break;
        out += markup;
      } else {
        const next = text.indexOf('<', i);
        const end = next < 0 ? text.length : next;
        out += text.slice(i, end);
        i = end;
      }
    }
    return out;
  };
  const readName = () => {
    NAME.lastIndex = i;
    const m = NAME.exec(text);
    if (!m) fail('name expected');
    i += m![0].length;
    return m![0];
  };
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const readElement = (): XmlElement => {
    if (text[i] !== '<') fail('element expected');
    i++;
    const name = readName();
    const attributes: [string, string][] = [];
    for (;;) {
      skipSpace();
      if (text.startsWith('/>', i)) {
        i += 2;
        return { kind: 'element', name, attributes, children: [], selfClosing: true };
      }
      if (text[i] === '>') {
        i++;
        break;
      }
      const attribute = readName();
      skipSpace();
      if (text[i] !== '=') fail('= expected');
      i++;
      skipSpace();
      const quote = text[i];
      if (quote !== '"' && quote !== "'") fail('quote expected');
      const end = text.indexOf(quote, i + 1);
      if (end < 0) fail('unclosed attribute');
      attributes.push([attribute, text.slice(i + 1, end)]);
      i = end + 1;
    }
    const children: XmlNode[] = [];
    for (;;) {
      const chunk = readText();
      if (chunk) children.push({ kind: 'text', text: chunk });
      if (i >= text.length) fail(`unclosed <${name}>`);
      if (text.startsWith('</', i)) {
        i += 2;
        const closing = readName();
        if (closing !== name) fail(`</${closing}> closes <${name}>`);
        skipSpace();
        i++;
        return { kind: 'element', name, attributes, children, selfClosing: false };
      }
      children.push(readElement());
    }
  };
  const prolog = readText();
  const root = readElement();
  const epilog = text.slice(i);
  return { prolog, root, epilog };
}

export function serializeXml(document: XmlDocument): string {
  const element = (e: XmlElement): string => {
    const attributes = e.attributes
      .map(([n, v]) => ` ${n}="${v.replace(/"/g, '&quot;')}"`)
      .join('');
    if (e.selfClosing && !e.children.length) return `<${e.name}${attributes} />`;
    return `<${e.name}${attributes}>${e.children.map(node).join('')}</${e.name}>`;
  };
  const node = (n: XmlNode) => (n.kind === 'text' ? n.text : element(n));
  return document.prolog + element(document.root) + document.epilog;
}

const attr = (e: XmlElement, name: string) => e.attributes.find(([n]) => n === name)?.[1];
const elements = (e: XmlElement) => e.children.filter((c): c is XmlElement => c.kind === 'element');
const XDT = 'xdt:';

/** A copy without the `xdt:` attributes and the `xmlns:xdt` declaration. */
function clean(e: XmlElement): XmlElement {
  return {
    ...e,
    attributes: e.attributes.filter(([n]) => !n.startsWith(XDT) && n !== 'xmlns:xdt'),
    children: e.children.map((c) => (c.kind === 'element' ? clean(c) : { ...c })),
  };
}

/** `Name(a, b)` → `['Name', ['a', 'b']]`. */
function call(value: string | undefined): [string, string] | null {
  if (!value) return null;
  const m = /^\s*(\w+)\s*(?:\((.*)\))?\s*$/s.exec(value);
  return m ? [m[1], (m[2] ?? '').trim()] : null;
}
const list = (args: string) =>
  args
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

/** `@name='x' and @key!='y'` (and / or, no parentheses). */
function condition(expression: string): ((e: XmlElement) => boolean) | null {
  const tests = expression.split(/\s+(and|or)\s+/);
  const parts: { test: (e: XmlElement) => boolean; join?: string }[] = [];
  for (let k = 0; k < tests.length; k += 2) {
    const m = /^@([\w:.-]+)\s*(!?=)\s*'([^']*)'$/.exec(tests[k].trim());
    const exists = /^@([\w:.-]+)$/.exec(tests[k].trim());
    if (m) {
      const [, name, op, value] = m;
      parts.push({ test: (e) => (attr(e, name) === value) === (op === '='), join: tests[k - 1] });
    } else if (exists) {
      parts.push({ test: (e) => attr(e, exists[1]) !== undefined, join: tests[k - 1] });
    } else return null;
  }
  return (e) =>
    parts.reduce<boolean>(
      (result, part, index) =>
        index === 0
          ? part.test(e)
          : part.join === 'or'
            ? result || part.test(e)
            : result && part.test(e),
      false,
    );
}

export interface TransformResult {
  text: string;
  /** What was not applied (an XPath locator, an unknown transform), in English. */
  warnings: string[];
}

/** Applies an XDT transform file to a configuration file. */
export function applyTransform(source: string, transform: string): TransformResult {
  const document = parseXml(source);
  const patch = parseXml(transform);
  const warnings: string[] = [];
  if (patch.root.name !== document.root.name) {
    warnings.push(`The roots differ: <${patch.root.name}> and <${document.root.name}>.`);
    return { text: source, warnings };
  }

  /** Children of `parent` that the transform element `t` designates. */
  const targets = (parent: XmlElement, t: XmlElement): XmlElement[] => {
    let found = elements(parent).filter((e) => e.name === t.name);
    const locator = call(attr(t, 'xdt:Locator'));
    if (!locator) return found;
    const [kind, args] = locator;
    if (kind === 'Match') {
      const names = list(args);
      found = found.filter((e) => names.every((n) => attr(e, n) === attr(t, n)));
    } else if (kind === 'Condition') {
      const test = condition(args);
      if (!test) {
        warnings.push(`Condition(${args}) is not understood by the preview: <${t.name}> skipped.`);
        return [];
      }
      found = found.filter(test);
    } else {
      warnings.push(`${kind}(${args}) is not supported by the preview: <${t.name}> skipped.`);
      return [];
    }
    return found;
  };

  /** Indentation of the children of `parent` (the text before its first element child). */
  const indentOf = (parent: XmlElement) => {
    const first = parent.children.findIndex((c) => c.kind === 'element');
    const before = first > 0 ? parent.children[first - 1] : null;
    return before?.kind === 'text' ? (/\n[ \t]*$/.exec(before.text)?.[0] ?? '\n') : '\n';
  };
  const insertAt = (parent: XmlElement, index: number, e: XmlElement) => {
    if (parent.selfClosing) parent.selfClosing = false;
    const indent = indentOf(parent);
    if (!parent.children.length) {
      parent.children.push({ kind: 'text', text: `${indent}  ` }, e, {
        kind: 'text',
        text: indent,
      });
      return;
    }
    parent.children.splice(index, 0, { kind: 'text', text: indent }, e);
  };
  const append = (parent: XmlElement, e: XmlElement) => {
    // Before the trailing text (the closing tag's indentation).
    const last = parent.children.at(-1);
    insertAt(
      parent,
      last?.kind === 'text' ? parent.children.length - 1 : parent.children.length,
      e,
    );
  };
  const remove = (parent: XmlElement, e: XmlElement) => {
    const index = parent.children.indexOf(e);
    if (index < 0) return;
    const before = parent.children[index - 1];
    // Its indentation goes with it.
    if (before?.kind === 'text' && /^\s*$/.test(before.text)) parent.children.splice(index - 1, 2);
    else parent.children.splice(index, 1);
  };

  const apply = (parent: XmlElement, t: XmlElement) => {
    const transform = call(attr(t, 'xdt:Transform'));
    const matched = targets(parent, t);
    if (!transform) {
      // Navigation only: its children apply inside each match.
      for (const target of matched) for (const child of elements(t)) apply(target, child);
      return;
    }
    const [kind, args] = transform;
    switch (kind) {
      case 'Replace':
        for (const target of matched) {
          const index = parent.children.indexOf(target);
          parent.children[index] = clean(t);
        }
        break;
      case 'Insert':
        append(parent, clean(t));
        break;
      case 'InsertIfMissing':
        if (!matched.length) append(parent, clean(t));
        break;
      case 'InsertBefore':
      case 'InsertAfter': {
        const name = args.replace(/^\/?(\w+\/)*/, '').split(/[[(]/)[0];
        const anchor = elements(parent).find((e) => e.name === name);
        if (!anchor) {
          warnings.push(`${kind}(${args}): no <${name}> found, <${t.name}> appended.`);
          append(parent, clean(t));
        } else {
          const index = parent.children.indexOf(anchor) + (kind === 'InsertAfter' ? 1 : 0);
          insertAt(parent, index, clean(t));
        }
        break;
      }
      case 'Remove':
        if (matched[0]) remove(parent, matched[0]);
        break;
      case 'RemoveAll':
        for (const target of matched) remove(parent, target);
        break;
      case 'SetAttributes': {
        const names = args
          ? list(args)
          : t.attributes.map(([n]) => n).filter((n) => !n.startsWith(XDT) && n !== 'xmlns:xdt');
        for (const target of matched)
          for (const name of names) {
            const value = attr(t, name);
            if (value === undefined) continue;
            const existing = target.attributes.find(([n]) => n === name);
            if (existing) existing[1] = value;
            else target.attributes.push([name, value]);
          }
        break;
      }
      case 'RemoveAttributes': {
        const names = list(args);
        for (const target of matched)
          target.attributes = target.attributes.filter(([n]) => !names.includes(n));
        break;
      }
      default:
        warnings.push(
          `xdt:Transform="${kind}" is not supported by the preview: <${t.name}> skipped.`,
        );
    }
    // A transform with children (SetAttributes on a section…) goes on below.
    if (kind === 'SetAttributes' || kind === 'RemoveAttributes')
      for (const target of matched) for (const child of elements(t)) apply(target, child);
  };

  for (const child of elements(patch.root)) apply(document.root, child);
  return { text: serializeXml(document), warnings };
}

/**
 * The configuration file a transform applies to: `Web.Release.config` → `Web.config`,
 * `App.Debug.config` → `App.config`; `null` for a file that is not a transform.
 */
export function transformBase(path: string): string | null {
  const m = /^(.*[\\/])?((?:web|app))\.([^.\\/]+)\.config$/i.exec(path);
  return m ? `${m[1] ?? ''}${m[2]}.config` : null;
}

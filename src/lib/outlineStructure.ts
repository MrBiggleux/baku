// Structural outlines (issue #70): the tree of a JSON document (keys, array items) and of an XML
// one (elements: .csproj, .props, .resx, .config, XAML…), from a light, tolerant scan. A file
// being edited is often invalid: the scan never throws, skips what it does not understand and
// closes what is left open at the end. One pass, linear; it stops after `MAX_NODES` nodes.
import { MAX_NODES, OUTLINE_KINDS, type OutlinePosition, type OutlineSymbol } from './outline';

export interface StructureOutline {
  symbols: OutlineSymbol[];
  truncated: boolean;
}

/** Offsets → 1-based positions, by a binary search in the starts of the lines. */
function positions(text: string) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset: number): OutlinePosition => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, column: offset - starts[low] + 1 };
  };
}

/** Longest text kept as the detail of a node (a value, an attribute). */
const DETAIL = 80;
const short = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > DETAIL ? `${flat.slice(0, DETAIL - 1)}…` : flat;
};

/** Deepest nesting read; deeper values are skipped as a whole (no symbol, no recursion). */
const MAX_DEPTH = 64;

// --- JSON -----------------------------------------------------------------------------------

/** A bare word: up to a space, a delimiter or a quote (sticky: read where the scan is). */
const WORD = /[^\s,:[\]{}"'/]+/y;

/** Properties naming an object of an array (`configurations` of launch.json: its `name`). */
const NAME_KEYS = ['name', 'label', 'id', 'key', 'title', 'type'];

/**
 * Outline of a JSON (or JSON with comments) document: one symbol per property, and per item of
 * an array (named after its `name`, `id`… when it is an object that has one, its index
 * otherwise). Primitive values are shown as the detail.
 */
export function jsonOutline(text: string): StructureOutline {
  const at = positions(text);
  let i = 0;
  let count = 0;
  let truncated = false;

  const skipSpace = () => {
    for (;;) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xfeff) i++;
      else if (c === 47 && text[i + 1] === '/') {
        const end = text.indexOf('\n', i);
        i = end < 0 ? text.length : end;
      } else if (c === 47 && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? text.length : end + 2;
      } else return;
    }
  };

  /** A string at `i` (on its opening quote): its value, `i` after its closing quote. */
  const readString = () => {
    const quote = text.charCodeAt(i);
    const start = ++i;
    let escaped = false;
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === quote) break;
      if (c === 10) return text.slice(start, i); // Unterminated: up to the line end.
      if (c === 92) {
        escaped = true;
        i++;
      }
      i++;
    }
    const raw = text.slice(start, Math.min(i, text.length));
    i++;
    return escaped ? raw.replace(/\\(.)/g, '$1') : raw;
  };

  /** A bare word or number (`true`, `-1.5e3`, an unquoted key of JSON5). */
  const readWord = () => {
    WORD.lastIndex = i;
    const word = WORD.exec(text)?.[0] ?? '';
    i += word.length;
    return word;
  };

  interface Value {
    kind: number;
    detail: string;
    children: OutlineSymbol[];
    /** Offset after the value. */
    end: number;
    /** Name of an object item of an array (`NAME_KEYS`). */
    label?: string;
  }

  const value = (depth: number): Value => {
    skipSpace();
    const c = text[i];
    if (c === '{' || c === '[') {
      const children = depth < MAX_DEPTH ? (c === '{' ? object(depth) : array(depth)) : skip();
      const label =
        c === '{'
          ? NAME_KEYS.map((k) =>
              children.find((s) => s.name === k && s.kind === OUTLINE_KINDS.string),
            )
              .find(Boolean)
              ?.detail.replace(/^"|"$/g, '')
          : undefined;
      return {
        kind: c === '{' ? OUTLINE_KINDS.object : OUTLINE_KINDS.array,
        detail: '',
        children,
        end: i,
        label,
      };
    }
    if (c === '"' || c === "'") {
      const start = i;
      readString();
      return {
        kind: OUTLINE_KINDS.string,
        detail: short(text.slice(start, i)),
        children: [],
        end: i,
      };
    }
    const word = readWord();
    if (!word) return { kind: OUTLINE_KINDS.null, detail: '', children: [], end: i };
    const kind =
      word === 'true' || word === 'false'
        ? OUTLINE_KINDS.boolean
        : word === 'null'
          ? OUTLINE_KINDS.null
          : OUTLINE_KINDS.number;
    return { kind, detail: short(word), children: [], end: i };
  };

  /** A container too deep: skipped to its end (brackets balanced, strings respected). */
  const skip = (): OutlineSymbol[] => {
    let depth = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '"' || c === "'") {
        readString();
        continue;
      }
      i++;
      if (c === '{' || c === '[') depth++;
      else if ((c === '}' || c === ']') && --depth === 0) break;
    }
    return [];
  };

  const symbol = (
    name: string,
    nameStart: number,
    nameLength: number,
    start: number,
    v: Value,
  ): OutlineSymbol | null => {
    if (count >= MAX_NODES) {
      truncated = true;
      return null;
    }
    count++;
    return {
      name,
      detail: v.detail,
      kind: v.kind,
      start: at(start),
      end: at(Math.max(start, v.end)),
      at: at(nameStart),
      length: nameLength,
      children: v.children,
    };
  };

  const object = (depth: number): OutlineSymbol[] => {
    const out: OutlineSymbol[] = [];
    i++; // {
    for (;;) {
      skipSpace();
      // Past the end, or past the last node kept: the rest is not read.
      if (i >= text.length || truncated) return out;
      const c = text[i];
      if (c === '}') {
        i++;
        return out;
      }
      if (c === ']') return out; // Unbalanced: the array above closes.
      if (c === ',') {
        i++;
        continue;
      }
      const start = i;
      const quoted = c === '"' || c === "'";
      const name = quoted ? readString() : readWord();
      if (!quoted && !name) {
        i++; // Something else: skipped.
        continue;
      }
      skipSpace();
      if (text[i] !== ':') {
        // A key without a value (being typed).
        const node = symbol(name, quoted ? start + 1 : start, name.length, start, {
          kind: OUTLINE_KINDS.null,
          detail: '',
          children: [],
          end: i,
        });
        if (node) out.push(node);
        continue;
      }
      i++;
      const v = value(depth + 1);
      const node = symbol(name, quoted ? start + 1 : start, name.length, start, v);
      if (node) out.push(node);
    }
  };

  const array = (depth: number): OutlineSymbol[] => {
    const out: OutlineSymbol[] = [];
    let index = 0;
    i++; // [
    for (;;) {
      skipSpace();
      if (i >= text.length || truncated) return out;
      const c = text[i];
      if (c === ']') {
        i++;
        return out;
      }
      if (c === '}') return out;
      if (c === ',') {
        i++;
        continue;
      }
      const start = i;
      const v = value(depth + 1);
      if (v.end === start) {
        i++; // Not a value: skipped.
        continue;
      }
      const name = v.label || String(index);
      const node = symbol(name, start, 0, start, {
        ...v,
        detail: v.label ? `[${index}]` : v.detail,
      });
      index++;
      if (node) out.push(node);
    }
  };

  skipSpace();
  const top = text[i] === '{' ? object(0) : text[i] === '[' ? array(0) : [];
  return { symbols: top, truncated };
}

// --- XML ------------------------------------------------------------------------------------

/**
 * Attributes that name an element, in this order: MSBuild items (`Include`), resources
 * (`name`), keys and identifiers, imports, then a condition.
 */
const XML_NAMES = [
  'Include',
  'Update',
  'Remove',
  'Name',
  'name',
  'Key',
  'key',
  'x:Key',
  'x:Name',
  'Id',
  'id',
  'Project',
  'Sdk',
  'Condition',
];

// Sticky expressions: matched where the scan is, without copying the rest of the text.
const TAG_NAME = /[^\s>/=<"']+/y;
const END_NAME = /[^\s>/]+/y;
const ATTRIBUTE = /([^\s=>/<]+)\s*=\s*("([^"]*)"?|'([^']*)'?)/y;
/** Longest text kept inside an element (enough for its detail). */
const MAX_TEXT = 256;

interface OpenElement {
  name: string;
  /** Offset of `<`. */
  start: number;
  /** Offset of the name. */
  nameAt: number;
  detail: string;
  children: OutlineSymbol[];
  /** Text directly inside (the value of `<TargetFramework>net8.0</TargetFramework>`). */
  text: string;
}

/**
 * Outline of an XML document: one symbol per element, named after its tag, with the attribute
 * that identifies it (`XML_NAMES`) or, for an element that only holds text, that text as the
 * detail. Comments, CDATA, processing instructions and the DOCTYPE are skipped; an end tag
 * closes the elements left open inside it.
 */
export function xmlOutline(text: string): StructureOutline {
  const at = positions(text);
  const roots: OutlineSymbol[] = [];
  const stack: OpenElement[] = [];
  let count = 0;
  let truncated = false;

  const finish = (element: OpenElement, end: number) => {
    const holder = stack.length ? stack[stack.length - 1].children : roots;
    if (count >= MAX_NODES) {
      truncated = true;
      return;
    }
    count++;
    const detail = element.detail || (element.children.length ? '' : short(decode(element.text)));
    holder.push({
      name: element.name,
      detail,
      kind: OUTLINE_KINDS.element,
      start: at(element.start),
      end: at(Math.max(element.start, end)),
      at: at(element.nameAt),
      length: element.name.length,
      children: element.children,
    });
  };

  /** Text inside the open element, kept while it has no child element (its detail). */
  const keepText = (from: number, to: number) => {
    const open = stack[stack.length - 1];
    if (open && !open.children.length && open.text.length < MAX_TEXT && to > from)
      open.text += text.slice(from, Math.min(to, from + MAX_TEXT));
  };

  let i = 0;
  // Up to the end, or to the last node kept (the rest is not read).
  while (i < text.length && !truncated) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    keepText(i, lt);
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      keepText(lt + 9, end < 0 ? text.length : end);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    if (text[lt + 1] === '?' || text[lt + 1] === '!') {
      const end = text.indexOf('>', lt + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (text[lt + 1] === '/') {
      END_NAME.lastIndex = lt + 2;
      const name = END_NAME.exec(text)?.[0] ?? '';
      const gt = text.indexOf('>', lt);
      const end = gt < 0 ? text.length : gt + 1;
      // The matching open element, and those left open inside it.
      const index = stack.map((e) => e.name).lastIndexOf(name);
      if (index >= 0)
        while (stack.length > index) {
          const element = stack.pop()!;
          finish(element, stack.length === index ? end : lt);
        }
      i = end;
      continue;
    }
    // A start tag: its name, then its attributes up to `>` (quotes may hold one).
    TAG_NAME.lastIndex = lt + 1;
    const name = TAG_NAME.exec(text)?.[0];
    if (!name) {
      i = lt + 1;
      continue;
    }
    let j = lt + 1 + name.length;
    const attributes = new Map<string, string>();
    let selfClosing = false;
    let closed = false;
    while (j < text.length) {
      const c = text[j];
      if (c === '>') {
        closed = true;
        j++;
        break;
      }
      if (c === '/' && text[j + 1] === '>') {
        selfClosing = closed = true;
        j += 2;
        break;
      }
      if (c === '<') break; // An unfinished tag: the next one starts here.
      ATTRIBUTE.lastIndex = j;
      const attribute = ATTRIBUTE.exec(text);
      if (attribute) {
        attributes.set(attribute[1], attribute[3] ?? attribute[4] ?? '');
        j += attribute[0].length;
      } else j++;
    }
    const detail = XML_NAMES.map((k) => attributes.get(k)).find((v) => v !== undefined);
    const element: OpenElement = {
      name,
      start: lt,
      nameAt: lt + 1,
      detail: detail === undefined ? '' : short(detail),
      children: [],
      text: '',
    };
    if (selfClosing || !closed) finish(element, j);
    else if (stack.length >= MAX_DEPTH) {
      // Too deep: counted as a leaf, its content read as text of its parent.
      finish(element, j);
    } else stack.push(element);
    i = j;
  }
  while (stack.length) finish(stack.pop()!, text.length);
  return { symbols: roots, truncated };
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/&(lt|gt|amp|quot|apos);/g, (_, name: string) => ENTITIES[name]);

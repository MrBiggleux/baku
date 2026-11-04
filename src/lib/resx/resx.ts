// `.resx` files (issue #62): their resources read with their offsets (xml.ts), and written back
// by splicing the text, so that the schema header, the comments, the `resheader`, `metadata`
// and `assembly` elements and anything unknown stay as they were. Pure, tested (resx.test.ts).
import {
  applySplices,
  attr,
  child,
  escapeAttribute,
  escapeText,
  indentAt,
  lineRange,
  newlineOf,
  parseXml,
  textOf,
  type Splice,
  type XmlElement,
} from './xml';

/** What a resource holds. */
export type ResourceKind =
  /** A string (no `type`, or `System.String`). */
  | 'string'
  /** A linked file (`System.Resources.ResXFileRef`): `path;type[;encoding]`. */
  | 'file'
  /** Serialised data in base64 (`mimetype`): images, byte arrays, objects. */
  | 'binary'
  /** `System.Resources.ResXNullRef`. */
  | 'null'
  /** Another type written as text (`System.Drawing.Size`: `10, 20`). */
  | 'object';

export interface Resource {
  name: string;
  kind: ResourceKind;
  /** The value as text (base64 of a binary resource, `path;type` of a linked file). */
  value: string;
  comment?: string;
  /** `type` attribute, as written (`System.Drawing.Bitmap, System.Drawing`). */
  type?: string;
  mimetype?: string;
  /** Linked file (`file`): its path relative to the `.resx` folder, `\` turned into `/`. */
  filePath?: string;
  /** Type of the linked file's or binary's content, without its assembly. */
  valueType?: string;
}

/** A parsed `.resx`: its resources in file order, and their elements. */
export interface ResxDocument {
  text: string;
  resources: Resource[];
  /** Elements of the resources, same order. */
  elements: XmlElement[];
  root: XmlElement;
}

const typeName = (type: string | undefined) => type?.split(',')[0].trim();

function kindOf(type: string | undefined, mimetype: string | undefined): ResourceKind {
  const name = typeName(type);
  if (name === 'System.Resources.ResXFileRef') return 'file';
  if (name === 'System.Resources.ResXNullRef') return 'null';
  if (mimetype) return 'binary';
  if (!name || name === 'System.String') return 'string';
  return 'object';
}

/** Reads a `.resx`; throws `XmlError` when it is not XML, or has no `<root>`. */
export function parseResx(text: string): ResxDocument {
  const root = parseXml(text);
  if (root.name !== 'root') throw new Error('not a .resx file: the root element is not <root>');
  const resources: Resource[] = [];
  const elements: XmlElement[] = [];
  for (const element of root.children) {
    if (element.name !== 'data') continue;
    const name = attr(element, 'name');
    if (name === undefined) continue;
    const type = attr(element, 'type');
    const mimetype = attr(element, 'mimetype');
    const valueElement = child(element, 'value');
    const commentElement = child(element, 'comment');
    const value = valueElement ? textOf(text, valueElement) : '';
    const kind = kindOf(type, mimetype);
    const resource: Resource = { name, kind, value };
    if (commentElement) resource.comment = textOf(text, commentElement);
    if (type !== undefined) resource.type = type;
    if (mimetype !== undefined) resource.mimetype = mimetype;
    if (kind === 'file') {
      const [path, fileType] = value.split(';');
      resource.filePath = path.trim().replace(/\\/g, '/');
      resource.valueType = typeName(fileType);
    } else if (kind === 'binary' || kind === 'object') resource.valueType = typeName(type);
    resources.push(resource);
    elements.push(element);
  }
  return { text, resources, elements, root };
}

/** What a resource should become when the file is written. */
export interface ResourceChange {
  /** Name in the file as read; absent for a new resource. */
  origin?: string;
  name: string;
  value: string;
  comment?: string;
  /** For a new resource only: a string unless given. */
  type?: string;
  mimetype?: string;
}

/** Value written between `<value>` and `</value>`: escaped, a base64 value kept as written. */
const valueXml = (value: string) => escapeText(value);

/** Splices of one resource whose value or comment changed. */
function changeSplices(
  doc: ResxDocument,
  element: XmlElement,
  before: Resource,
  after: ResourceChange,
  eol: string,
): Splice[] {
  const { text } = doc;
  const out: Splice[] = [];
  if (after.name !== before.name) {
    const name = element.attributes.find((a) => a.name === 'name')!;
    out.push({ start: name.valueStart, end: name.valueEnd, text: escapeAttribute(after.name) });
  }
  const valueElement = child(element, 'value');
  if (after.value !== before.value) {
    if (valueElement && !valueElement.selfClosing)
      out.push({
        start: valueElement.openEnd,
        end: valueElement.closeStart,
        text: valueXml(after.value),
      });
    else if (valueElement)
      out.push({
        start: valueElement.start,
        end: valueElement.end,
        text: `<value>${valueXml(after.value)}</value>`,
      });
    else if (element.selfClosing)
      out.push({
        start: element.openEnd - 2,
        end: element.end,
        text: `><value>${valueXml(after.value)}</value></data>`,
      });
    else
      out.push({
        start: element.openEnd,
        end: element.openEnd,
        text: `<value>${valueXml(after.value)}</value>`,
      });
  }
  const comment = after.comment ?? '';
  if (comment !== (before.comment ?? '')) {
    const commentElement = child(element, 'comment');
    if (commentElement && comment)
      out.push(
        commentElement.selfClosing
          ? {
              start: commentElement.start,
              end: commentElement.end,
              text: `<comment>${escapeText(comment)}</comment>`,
            }
          : {
              start: commentElement.openEnd,
              end: commentElement.closeStart,
              text: escapeText(comment),
            },
      );
    else if (commentElement) out.push({ ...lineRange(text, commentElement), text: '' });
    else if (valueElement && !element.selfClosing) {
      const indent = indentAt(text, valueElement.start);
      const sameLine = !text.slice(element.openEnd, valueElement.start).includes('\n');
      out.push({
        start: valueElement.end,
        end: valueElement.end,
        text: `${sameLine ? '' : eol + indent}<comment>${escapeText(comment)}</comment>`,
      });
    }
  }
  return out;
}

/** Text of a new `<data>` element, in Visual Studio's layout. */
function newElement(change: ResourceChange, indent: string, inner: string, eol: string): string {
  const attributes = [`name="${escapeAttribute(change.name)}"`];
  if (change.type) attributes.push(`type="${escapeAttribute(change.type)}"`);
  if (change.mimetype) attributes.push(`mimetype="${escapeAttribute(change.mimetype)}"`);
  if (!change.type && !change.mimetype) attributes.push('xml:space="preserve"');
  const lines = [
    `${indent}<data ${attributes.join(' ')}>`,
    `${indent}${inner}<value>${valueXml(change.value)}</value>`,
  ];
  if (change.comment)
    lines.push(`${indent}${inner}<comment>${escapeText(change.comment)}</comment>`);
  lines.push(`${indent}</data>`);
  return lines.join(eol);
}

/**
 * Writes the resources of a `.resx`: `changes` is what the file must hold, in order (resources
 * of the file left out are removed, `origin` follows a rename, new ones are added after the
 * last resource). Everything else in the text is kept byte for byte.
 */
export function writeResx(doc: ResxDocument, changes: readonly ResourceChange[]): string {
  const { text } = doc;
  const eol = newlineOf(text);
  const byOrigin = new Map<string, ResourceChange>();
  for (const change of changes)
    if (change.origin !== undefined) byOrigin.set(change.origin, change);
  const splices: Splice[] = [];
  doc.resources.forEach((resource, index) => {
    const element = doc.elements[index];
    const change = byOrigin.get(resource.name);
    if (!change) {
      splices.push({ ...lineRange(text, element), text: '' });
      return;
    }
    splices.push(...changeSplices(doc, element, resource, change, eol));
  });
  const added = changes.filter(
    (c) => c.origin === undefined || !doc.resources.some((r) => r.name === c.origin),
  );
  if (added.length) {
    // Layout of the existing resources, else two spaces.
    const last = doc.elements.at(-1);
    const indent = last ? indentAt(text, last.start) : '  ';
    const lastValue = last && child(last, 'value');
    const inner = lastValue ? indentAt(text, lastValue.start).slice(indent.length) || '  ' : '  ';
    const block = added.map((c) => newElement(c, indent, inner, eol)).join(eol);
    const kept = last
      ? doc.elements.filter((_, i) => byOrigin.has(doc.resources[i].name)).at(-1)
      : undefined;
    if (kept) splices.push({ start: kept.end, end: kept.end, text: eol + block });
    else {
      // Before `</root>`, on a line of its own.
      const at = doc.root.closeStart;
      const lineStart = text.lastIndexOf('\n', at - 1) + 1;
      const onOwnLine = /^[ \t]*$/.test(text.slice(lineStart, at));
      splices.push(
        onOwnLine
          ? { start: lineStart, end: lineStart, text: block + eol }
          : { start: at, end: at, text: eol + block + eol },
      );
    }
  }
  return applySplices(text, splices);
}

/**
 * A new `.resx` for a culture, from the neutral one: the same header (schema, `resheader`s,
 * comments), without its resources and `metadata`.
 */
export function emptyResxLike(doc: ResxDocument): string {
  const splices: Splice[] = [];
  for (const element of doc.root.children)
    if (element.name === 'data' || element.name === 'metadata')
      splices.push({ ...lineRange(doc.text, element), text: '' });
  return applySplices(doc.text, splices);
}

/** Culture of a `.resx` file name (`Strings.fr-FR.resx` → `fr-FR`), '' for the neutral one. */
export function cultureOf(fileName: string): string {
  const match = /\.([a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)\.resx$/i.exec(fileName);
  return match && isCultureName(match[1]) ? match[1] : '';
}

/** Neutral file of a culture file (`Strings.fr.resx` → `Strings.resx`). */
export function neutralOf(fileName: string): string {
  const culture = cultureOf(fileName);
  return culture ? fileName.slice(0, -(culture.length + 6)) + '.resx' : fileName;
}

/** A culture name .NET knows (`fr`, `fr-FR`, `sr-Latn`, `sr-Latn-RS`, `zh-Hans`). */
export function isCultureName(name: string): boolean {
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(name)) return false;
  try {
    return Intl.getCanonicalLocales(name).length === 1;
  } catch {
    return false;
  }
}

/** MIME type of base64 image data, from its first bytes; `null` when it is not an image. */
export function imageMime(base64: string): string | null {
  const head = base64.replace(/\s+/g, '').slice(0, 8);
  if (head.startsWith('iVBOR')) return 'image/png';
  if (head.startsWith('R0lG')) return 'image/gif';
  if (head.startsWith('/9j/')) return 'image/jpeg';
  if (head.startsWith('Qk')) return 'image/bmp';
  if (head.startsWith('AAABAA')) return 'image/x-icon';
  return null;
}

/** Image types of a linked file, by extension. */
export const IMAGE_FILE = /\.(png|jpe?g|gif|bmp|ico|svg|webp)$/i;

/** Type of a linked file (`ResXFileRef`) for its extension, as Visual Studio adds it. */
export function fileRefType(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const drawing =
    'System.Drawing, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a';
  if (ext === 'ico') return `System.Drawing.Icon, ${drawing}`;
  if (/^(png|jpe?g|gif|bmp|tiff?)$/.test(ext)) return `System.Drawing.Bitmap, ${drawing}`;
  if (/^(txt|xml|json|csv|html?|sql|md)$/.test(ext))
    return 'System.String, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089;utf-8';
  if (ext === 'wav')
    return 'System.IO.MemoryStream, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089';
  return 'System.Byte[], mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089';
}

/** Value of a linked file pointing at `path` (relative to the `.resx`, `\` as Visual Studio). */
export function fileRefValue(resource: Resource, path: string): string {
  const ext = (p: string) => p.split('.').pop()?.toLowerCase();
  const sameKind = resource.filePath && ext(resource.filePath) === ext(path);
  const type = sameKind ? resource.value.split(';').slice(1).join(';') : fileRefType(path);
  return `${path.replace(/\//g, '\\')};${type || fileRefType(path)}`;
}

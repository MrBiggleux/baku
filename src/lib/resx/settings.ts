// `.settings` files of .NET projects (issue #62, `Properties/Settings.settings`): the settings read
// with their offsets and written back by splicing the text, as resx.ts does. `App.config` /
// `Web.config` and `Settings.Designer.cs` are written by the workspace host after a save
// (`settings/generate`, dotnet/Baku.WorkspaceHost/Settings*.cs). Pure, tested (resx.test.ts).
import {
  applySplices,
  attr,
  child,
  decodeXml,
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

export type SettingScope = 'Application' | 'User';

export interface Setting {
  name: string;
  /** As written: `System.String`, `System.Int32`, `(Connection string)`… */
  type: string;
  scope: SettingScope;
  /** Value of the `(Default)` profile, as text (XML of a `StringCollection`). */
  value: string;
}

export interface SettingsDocument {
  text: string;
  settings: Setting[];
  elements: XmlElement[];
  /** `<Settings>` element (may be self-closing). */
  list: XmlElement | undefined;
  root: XmlElement;
  /** `GeneratedClassNamespace` and `GeneratedClassName` of the file. */
  namespace?: string;
  className?: string;
}

/** Types offered by the editor (any other type name can be typed), as Visual Studio lists them. */
export const SETTING_TYPES = [
  'System.String',
  'System.Boolean',
  'System.Int32',
  'System.Int64',
  'System.Double',
  'System.Decimal',
  'System.DateTime',
  'System.TimeSpan',
  'System.Guid',
  'System.Collections.Specialized.StringCollection',
  '(Connection string)',
  '(Web Service URL)',
  'System.Drawing.Color',
  'System.Drawing.Point',
  'System.Drawing.Size',
  'System.Drawing.Font',
] as const;

export const CONNECTION_STRING = '(Connection string)';
export const WEB_SERVICE_URL = '(Web Service URL)';
export const STRING_COLLECTION = 'System.Collections.Specialized.StringCollection';

/** Reads a `.settings` file; throws when it is not XML or not a `<SettingsFile>`. */
export function parseSettings(text: string): SettingsDocument {
  const root = parseXml(text);
  if (root.name !== 'SettingsFile') throw new Error('not a .settings file');
  const list = child(root, 'Settings');
  const settings: Setting[] = [];
  const elements: XmlElement[] = [];
  for (const element of list?.children ?? []) {
    if (element.name !== 'Setting') continue;
    const value = element.children.find(
      (c) => c.name === 'Value' && (attr(c, 'Profile') ?? '(Default)') === '(Default)',
    );
    settings.push({
      name: attr(element, 'Name') ?? '',
      type: attr(element, 'Type') ?? 'System.String',
      scope: attr(element, 'Scope') === 'User' ? 'User' : 'Application',
      value: value ? textOf(text, value) : '',
    });
    elements.push(element);
  }
  return {
    text,
    settings,
    elements,
    list,
    root,
    namespace: attr(root, 'GeneratedClassNamespace'),
    className: attr(root, 'GeneratedClassName'),
  };
}

/** What a setting should become (`origin`: its name as read; absent for a new one). */
export interface SettingChange extends Setting {
  origin?: string;
}

/** Items of a `StringCollection` value (`<ArrayOfString><string>…</string>…`). */
export function collectionItems(value: string): string[] {
  if (!value.trim()) return [];
  try {
    const root = parseXml(value);
    return root.children.filter((c) => c.name === 'string').map((c) => textOf(value, c));
  } catch {
    return [];
  }
}

/** Value of a `StringCollection`, as Visual Studio serialises it. */
export function collectionValue(items: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="utf-16"?>',
    '<ArrayOfString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
    ...items.map((item) => `  <string>${escapeText(item)}</string>`),
    '</ArrayOfString>',
  ].join('\r\n');
}

/** Provider of a connection string, from its `DesignTimeValue` (`System.Data.SqlClient`). */
function providerOf(text: string, element: XmlElement): string {
  const design = child(element, 'DesignTimeValue');
  const xml = design ? textOf(text, design) : '';
  return /<ProviderName>([^<]*)<\/ProviderName>/.exec(xml)?.[1] ?? 'System.Data.SqlClient';
}

/** `DesignTimeValue` of a connection string, as Visual Studio writes it. */
function connectionDesign(value: string, provider: string): string {
  return escapeText(
    [
      '<?xml version="1.0" encoding="utf-16"?>',
      '<SerializableConnectionString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
      `  <ConnectionString>${escapeText(value)}</ConnectionString>`,
      `  <ProviderName>${escapeText(decodeXml(provider))}</ProviderName>`,
      '</SerializableConnectionString>',
    ].join('\r\n'),
  );
}

function attributeSplice(element: XmlElement, name: string, value: string): Splice | null {
  const attribute = element.attributes.find((a) => a.name === name);
  if (attribute)
    return { start: attribute.valueStart, end: attribute.valueEnd, text: escapeAttribute(value) };
  const at = element.selfClosing ? element.openEnd - 2 : element.openEnd - 1;
  return { start: at, end: at, text: ` ${name}="${escapeAttribute(value)}"` };
}

function newSetting(change: Setting, indent: string, inner: string, eol: string): string {
  const lines = [
    `${indent}<Setting Name="${escapeAttribute(change.name)}" Type="${escapeAttribute(change.type)}" Scope="${change.scope}">`,
  ];
  if (change.type === CONNECTION_STRING)
    lines.push(
      `${indent}${inner}<DesignTimeValue Profile="(Default)">${connectionDesign(change.value, 'System.Data.SqlClient')}</DesignTimeValue>`,
    );
  lines.push(`${indent}${inner}<Value Profile="(Default)">${escapeText(change.value)}</Value>`);
  lines.push(`${indent}</Setting>`);
  return lines.join(eol);
}

/** Writes the settings (in order: removed ones left out, renames by `origin`, new ones last). */
export function writeSettings(doc: SettingsDocument, changes: readonly SettingChange[]): string {
  const { text } = doc;
  const eol = newlineOf(text);
  const byOrigin = new Map(
    changes.filter((c) => c.origin !== undefined).map((c) => [c.origin!, c]),
  );
  const splices: Splice[] = [];
  doc.settings.forEach((setting, index) => {
    const element = doc.elements[index];
    const change = byOrigin.get(setting.name);
    if (!change) {
      splices.push({ ...lineRange(text, element), text: '' });
      return;
    }
    if (change.name !== setting.name) splices.push(attributeSplice(element, 'Name', change.name)!);
    if (change.type !== setting.type) splices.push(attributeSplice(element, 'Type', change.type)!);
    if (change.scope !== setting.scope)
      splices.push(attributeSplice(element, 'Scope', change.scope)!);
    if (change.value !== setting.value || change.type !== setting.type) {
      const value = element.children.find(
        (c) => c.name === 'Value' && (attr(c, 'Profile') ?? '(Default)') === '(Default)',
      );
      if (value && !value.selfClosing)
        splices.push({
          start: value.openEnd,
          end: value.closeStart,
          text: escapeText(change.value),
        });
      else if (value)
        splices.push({
          start: value.start,
          end: value.end,
          text: `<Value Profile="(Default)">${escapeText(change.value)}</Value>`,
        });
      const design = child(element, 'DesignTimeValue');
      if (design && !design.selfClosing && change.type === CONNECTION_STRING)
        splices.push({
          start: design.openEnd,
          end: design.closeStart,
          text: connectionDesign(change.value, providerOf(text, element)),
        });
    }
  });
  const added = changes.filter((c) => c.origin === undefined);
  if (added.length) {
    const last = doc.elements.filter((_, i) => byOrigin.has(doc.settings[i].name)).at(-1);
    const list = doc.list;
    const listIndent = list ? indentAt(text, list.start) : '  ';
    const indent = last ? indentAt(text, last.start) : `${listIndent}  `;
    const firstChild = last?.children[0];
    const inner = firstChild ? indentAt(text, firstChild.start).slice(indent.length) || '  ' : '  ';
    const block = added.map((c) => newSetting(c, indent, inner, eol)).join(eol);
    if (last) splices.push({ start: last.end, end: last.end, text: eol + block });
    else if (list && !list.selfClosing) {
      const at = list.closeStart;
      const lineStart = text.lastIndexOf('\n', at - 1) + 1;
      splices.push(
        /^[ \t]*$/.test(text.slice(lineStart, at))
          ? { start: lineStart, end: lineStart, text: block + eol }
          : { start: at, end: at, text: eol + block + eol + listIndent },
      );
    } else if (list)
      splices.push({
        start: list.start,
        end: list.end,
        text: `<Settings>${eol}${block}${eol}${listIndent}</Settings>`,
      });
    else {
      const at = doc.root.closeStart;
      splices.push({
        start: at,
        end: at,
        text: `  <Settings>${eol}${block}${eol}  </Settings>${eol}`,
      });
    }
  }
  return applySplices(text, splices);
}

/** A value is valid for its type (the common ones are checked, others accepted as typed). */
export function validSettingValue(type: string, value: string): boolean {
  const v = value.trim();
  switch (type) {
    case 'System.Boolean':
      return /^(true|false)$/i.test(v);
    case 'System.Int32':
    case 'System.Int64':
    case 'System.Int16':
    case 'System.Byte':
      return /^[-+]?\d+$/.test(v);
    case 'System.Double':
    case 'System.Single':
    case 'System.Decimal':
      return /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(v);
    case 'System.Guid':
      return (
        v === '' || /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i.test(v)
      );
    case 'System.TimeSpan':
      return v === '' || /^-?(\d+\.)?\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v);
    default:
      return true;
  }
}

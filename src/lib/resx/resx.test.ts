import { describe, expect, it } from 'vitest';
import { DEMO_CONTENTS } from '../backend/demoFiles';
import { DEMO_RESOURCE_CONTENTS, RESX_HEADER, SHOP_ROOT } from '../backend/demoResources';
import { NETFX_ROOT } from '../backend/demoNetfxData';
import { configBase, environmentsOf, flattenConfig, mergeConfig, parseJsonc } from './appsettings';
import {
  addCulture,
  addRow,
  buildTable,
  deleteRows,
  hasMissing,
  isMissing,
  pasteRows,
  renameRow,
  rowFields,
  setComment,
  setValue,
  writeTable,
} from './grid';
import {
  cultureOf,
  fileRefValue,
  imageMime,
  neutralOf,
  parseResx,
  writeResx,
  type ResxDocument,
} from './resx';
import {
  collectionItems,
  collectionValue,
  parseSettings,
  validSettingValue,
  writeSettings,
} from './settings';
import { parseTsv, toTsv } from './tsv';
import { parseXml, XmlError } from './xml';

const SHARED = 'src/Contoso.Shop.Api/Resources/SharedResource';
const shop = DEMO_RESOURCE_CONTENTS[SHOP_ROOT];

/** Every resource as it would be written unchanged. */
const same = (doc: ResxDocument) =>
  doc.resources.map((r) => ({ origin: r.name, name: r.name, value: r.value, comment: r.comment }));

describe('resx files', () => {
  it('reads strings, comments, images and linked files', () => {
    const doc = parseResx(shop[`${SHARED}.resx`]);
    expect(doc.resources.map((r) => [r.name, r.kind])).toEqual([
      ['Logo', 'binary'],
      ['Banner', 'file'],
      ['CheckoutTitle', 'string'],
      ['OrderConfirmed', 'string'],
      ['OrderShipped', 'string'],
      ['OutOfStock', 'string'],
      ['PaymentDeclined', 'string'],
    ]);
    const [logo, banner, , confirmed, shipped] = doc.resources;
    expect(logo.valueType).toBe('System.Drawing.Bitmap');
    expect(logo.comment).toBe('Shown in the order e-mails.');
    expect(imageMime(logo.value)).toBe('image/png');
    expect(banner.filePath).toBe('../wwwroot/banner.svg');
    expect(banner.valueType).toBe('System.Byte[]');
    expect(confirmed.comment).toBe('{0}: order number');
    expect(shipped.value).toBe('Your order has shipped.\nTrack it from your account.');
  });

  it('writes nothing new when nothing changed, and keeps the header byte for byte', () => {
    const text = shop[`${SHARED}.resx`];
    const doc = parseResx(text);
    expect(writeResx(doc, same(doc))).toBe(text);
  });

  it('changes values, comments and names, removes and adds, without touching the rest', () => {
    const text = `${RESX_HEADER}  <!-- kept -->
  <data name="A" xml:space="preserve">
    <value>Alpha</value>
  </data>
  <data name="B" xml:space="preserve">
    <value>Beta</value>
    <comment>old</comment>
  </data>
  <data name="C" xml:space="preserve">
    <value>Gamma</value>
  </data>
  <unknown keep="yes" />
</root>`;
    const doc = parseResx(text);
    const written = writeResx(doc, [
      { origin: 'A', name: 'First', value: 'A & <b>', comment: 'new' },
      { origin: 'B', name: 'B', value: 'Beta' },
      { name: 'D', value: 'Delta\nline 2' },
    ]);
    expect(written.startsWith(RESX_HEADER)).toBe(true);
    expect(written.slice(RESX_HEADER.length)).toBe(`  <!-- kept -->
  <data name="First" xml:space="preserve">
    <value>A &amp; &lt;b&gt;</value>
    <comment>new</comment>
  </data>
  <data name="B" xml:space="preserve">
    <value>Beta</value>
  </data>
  <data name="D" xml:space="preserve">
    <value>Delta
line 2</value>
  </data>
  <unknown keep="yes" />
</root>`);
    expect(parseResx(written).resources.map((r) => [r.name, r.value])).toEqual([
      ['First', 'A & <b>'],
      ['B', 'Beta'],
      ['D', 'Delta\nline 2'],
    ]);
  });

  it('adds to an empty file before </root>, with CRLF kept', () => {
    const text = `${RESX_HEADER}</root>`.replace(/\n/g, '\r\n');
    const written = writeResx(parseResx(text), [{ name: 'Hello', value: 'World' }]);
    expect(
      written.endsWith(
        '  <data name="Hello" xml:space="preserve">\r\n    <value>World</value>\r\n  </data>\r\n</root>',
      ),
    ).toBe(true);
  });

  it('knows cultures and neutral files', () => {
    expect(cultureOf('Strings.resx')).toBe('');
    expect(cultureOf('Strings.fr.resx')).toBe('fr');
    expect(cultureOf('Strings.sr-Latn.resx')).toBe('sr-Latn');
    expect(cultureOf('Strings.zh-Hans-CN.resx')).toBe('zh-Hans-CN');
    expect(cultureOf('Shared.Errors.resx')).toBe('');
    expect(neutralOf('Strings.sr-Latn.resx')).toBe('Strings.resx');
  });

  it('replaces a linked file, its type following the new extension', () => {
    const banner = parseResx(shop[`${SHARED}.resx`]).resources[1];
    expect(fileRefValue(banner, '../wwwroot/banner2.svg')).toBe(
      '..\\wwwroot\\banner2.svg;System.Byte[], mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089',
    );
    expect(fileRefValue(banner, 'logo.png')).toMatch(
      /^logo\.png;System\.Drawing\.Bitmap, System\.Drawing/,
    );
  });

  it('refuses what is not XML', () => {
    expect(() => parseXml('<root><a></root>')).toThrow(XmlError);
    expect(() => parseResx('<other />')).toThrow();
  });
});

describe('resx table', () => {
  const files = () =>
    ['', 'fr', 'sr-Latn'].map((culture) => ({
      culture,
      doc: parseResx(shop[`${SHARED}${culture ? `.${culture}` : ''}.resx`]),
    }));

  it('puts the cultures side by side and finds the missing translation', () => {
    const table = buildTable(files());
    expect(table.cultures).toEqual(['', 'fr', 'sr-Latn']);
    const outOfStock = table.rows.find((r) => r.name === 'OutOfStock')!;
    expect(outOfStock.values).toEqual([
      '{0} is out of stock.',
      '{0} est en rupture de stock.',
      undefined,
    ]);
    expect(isMissing(outOfStock, 2)).toBe(true);
    expect(table.rows.filter((r) => hasMissing(r, 3)).map((r) => r.name)).toEqual(['OutOfStock']);
    // Images and files are not translations to fill.
    expect(isMissing(table.rows[0], 1)).toBe(false);
  });

  it('renames, edits, adds and deletes in every culture, then writes the changed files', () => {
    const states = files();
    let table = buildTable(states);
    const id = (name: string) => table.rows.find((r) => r.name === name)!.id;
    table = renameRow(table, id('CheckoutTitle'), 'CheckoutHeading');
    table = setValue(table, id('OutOfStock'), 2, '{0} nije na stanju.');
    table = setComment(table, id('PaymentDeclined'), 'Shown under the card form.');
    table = deleteRows(table, new Set([id('OrderShipped')]));
    const added = addRow(table, 'Thanks');
    table = setValue(added.table, added.id, 0, 'Thank you!');
    table = setValue(table, added.id, 1, 'Merci !');
    const [neutral, fr, sr] = writeTable(table, states).map((t) => (t ? parseResx(t) : null));
    expect(neutral!.resources.map((r) => r.name)).toEqual([
      'Logo',
      'Banner',
      'CheckoutHeading',
      'OrderConfirmed',
      'OutOfStock',
      'PaymentDeclined',
      'Thanks',
    ]);
    expect(neutral!.resources.find((r) => r.name === 'PaymentDeclined')!.comment).toBe(
      'Shown under the card form.',
    );
    expect(fr!.resources.map((r) => r.name)).toEqual([
      'CheckoutHeading',
      'OrderConfirmed',
      'OutOfStock',
      'PaymentDeclined',
      'Thanks',
    ]);
    expect(sr!.resources.find((r) => r.name === 'OutOfStock')!.value).toBe('{0} nije na stanju.');
    // Clearing a translation removes it from its culture.
    const cleared = setValue(table, table.rows.find((r) => r.name === 'Thanks')!.id, 1, '');
    expect(writeTable(cleared, states)[1]).not.toContain('Thanks');
    // Unchanged table: nothing to write.
    expect(writeTable(buildTable(states), states)).toEqual([null, null, null]);
  });

  it('adds a culture whose file starts from the neutral header', () => {
    const states = files();
    let table = addCulture(buildTable(states), 'de');
    expect(table.cultures).toEqual(['', 'de', 'fr', 'sr-Latn']);
    const id = table.rows.find((r) => r.name === 'CheckoutTitle')!.id;
    table = setValue(table, id, 1, 'Kasse');
    const texts = writeTable(table, [...states, { culture: 'de', doc: null }]);
    const de = parseResx(texts[1]!);
    expect(de.resources.map((r) => [r.name, r.value])).toEqual([['CheckoutTitle', 'Kasse']]);
    expect(texts[1]!.startsWith(RESX_HEADER)).toBe(true);
  });

  it('copies and pastes rows as TSV (Excel), multi-line values included', () => {
    const table = buildTable(files());
    const shipped = table.rows.find((r) => r.name === 'OrderShipped')!;
    const tsv = toTsv([rowFields(table, shipped)]);
    expect(tsv).toBe(
      'OrderShipped\t"Your order has shipped.\nTrack it from your account."\t"Votre commande est expédiée.\nSuivez-la depuis votre compte."\t"Vaša porudžbina je poslata.\nPratite je sa svog naloga."\t',
    );
    expect(parseTsv(`${tsv}\r\n`)).toEqual([rowFields(table, shipped)]);
    const pasted = pasteRows(
      table,
      parseTsv('NewKey\tNew\tNouveau\r\nOutOfStock\t\t\tNema na stanju\n'),
    );
    const out = pasted.table.rows;
    expect(out.find((r) => r.name === 'NewKey')!.values).toEqual(['New', 'Nouveau', undefined]);
    expect(out.find((r) => r.name === 'OutOfStock')!.values).toEqual([
      '',
      undefined,
      'Nema na stanju',
    ]);
    expect(pasted.ids).toHaveLength(2);
    expect(parseTsv('a\t"b ""quoted"""\tc')).toEqual([['a', 'b "quoted"', 'c']]);
  });
});

describe('settings files', () => {
  const ADMIN = 'tools/Tailspin.Intranet.Admin';
  const text = DEMO_RESOURCE_CONTENTS[NETFX_ROOT][`${ADMIN}/Properties/Settings.settings`];

  it('reads the settings and their types', () => {
    const doc = parseSettings(text);
    expect(doc.namespace).toBe('Tailspin.Intranet.Admin.Properties');
    expect(doc.settings.map((s) => [s.name, s.type, s.scope])).toEqual([
      ['ReportsFolder', 'System.String', 'User'],
      ['PageSize', 'System.Int32', 'Application'],
      ['ShowArchived', 'System.Boolean', 'User'],
      ['RecentServers', 'System.Collections.Specialized.StringCollection', 'User'],
      ['IntranetDb', '(Connection string)', 'Application'],
    ]);
    expect(collectionItems(doc.settings[3].value)).toEqual(['intranet-sql01', 'intranet-sql02']);
    expect(collectionItems(collectionValue(['a', 'b <c>']))).toEqual(['a', 'b <c>']);
  });

  it('writes changes in place, the connection string’s design value included', () => {
    const doc = parseSettings(text);
    const changes = doc.settings.map((s) => ({ ...s, origin: s.name }));
    expect(writeSettings(doc, changes)).toBe(text);
    changes[1] = { ...changes[1], value: '100', scope: 'User' };
    changes[4] = { ...changes[4], value: 'Data Source=sql02;Initial Catalog=Intranet' };
    const written = writeSettings(doc, [
      ...changes.filter((c) => c.name !== 'ShowArchived'),
      { name: 'Theme', type: 'System.String', scope: 'User', value: 'Dark' },
    ]);
    const again = parseSettings(written);
    expect(again.settings.map((s) => [s.name, s.scope, s.value.slice(0, 20)])).toEqual([
      ['ReportsFolder', 'User', 'C:\\Reports'],
      ['PageSize', 'User', '100'],
      ['RecentServers', 'User', '<?xml version="1.0" '],
      ['IntranetDb', 'Application', 'Data Source=sql02;In'],
      ['Theme', 'User', 'Dark'],
    ]);
    expect(written).toContain(
      '&lt;ConnectionString&gt;Data Source=sql02;Initial Catalog=Intranet&lt;/ConnectionString&gt;',
    );
    expect(written).toContain(
      '    <Setting Name="Theme" Type="System.String" Scope="User">\n      <Value Profile="(Default)">Dark</Value>\n    </Setting>\n  </Settings>',
    );
  });

  it('checks values of the common types', () => {
    expect(validSettingValue('System.Int32', '42')).toBe(true);
    expect(validSettingValue('System.Int32', '4.2')).toBe(false);
    expect(validSettingValue('System.Boolean', 'True')).toBe(true);
    expect(validSettingValue('System.Boolean', 'yes')).toBe(false);
    expect(validSettingValue('My.Type', 'anything')).toBe(true);
  });
});

describe('appsettings', () => {
  const API = 'src/Contoso.Shop.Api';
  const text = (name: string) =>
    shop[`${API}/${name}`] ?? DEMO_CONTENTS[SHOP_ROOT][`${API}/${name}`];
  const layer = (name: string) => flattenConfig(parseJsonc(text(name)), name);

  it('merges an environment over the base file, with the source of each value', () => {
    const merged = mergeConfig([layer('appsettings.json'), layer('appsettings.Production.json')]);
    const byKey = Object.fromEntries(merged.map((e) => [e.key, e]));
    expect(byKey['AllowedHosts'].value).toEqual({
      source: 'appsettings.Production.json',
      value: 'shop.contoso.example',
      kind: 'string',
    });
    expect(byKey['AllowedHosts'].overridden.map((v) => v.value)).toEqual(['*']);
    expect(byKey['Shop:MaxOrderLines'].value).toMatchObject({ value: '50', kind: 'number' });
    expect(byKey['Shop:Maintenance'].value).toMatchObject({ value: 'false', kind: 'boolean' });
    expect(byKey['Shop:Features:0'].value).toMatchObject({
      value: 'express-delivery',
      source: 'appsettings.Production.json',
    });
    // An array item of the base file stays unless replaced (as Microsoft.Extensions.Configuration).
    expect(byKey['Shop:Features:1'].value.source).toBe('appsettings.json');
    expect(merged.map((e) => e.key).slice(0, 3)).toEqual([
      'AllowedHosts',
      'ConnectionStrings:Shop',
      'Logging:LogLevel:Default',
    ]);
  });

  it('reads comments and trailing commas, keys without case', () => {
    const dev = layer('appsettings.Development.json');
    const merged = mergeConfig([
      layer('appsettings.json'),
      dev,
      flattenConfig({ logging: { loglevel: { default: 'Trace' } } }, 'x.json'),
    ]);
    const level = merged.find((e) => e.key.toLowerCase() === 'logging:loglevel:default')!;
    expect(level.value.value).toBe('Trace');
    expect(level.overridden.map((v) => v.value)).toEqual(['Information', 'Debug']);
  });

  it('finds the environments of the sibling files', () => {
    expect(configBase('appsettings.json')).toBe('appsettings');
    expect(configBase('package.json')).toBeNull();
    expect(
      environmentsOf('appsettings', [
        'appsettings.json',
        'appsettings.Production.json',
        'AppSettings.Development.json',
        'other.Staging.json',
      ]),
    ).toEqual(['Development', 'Production']);
  });
});

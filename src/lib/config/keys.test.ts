import { describe, expect, it } from 'vitest';
import {
  configCompletions,
  effectiveValue,
  environmentOf,
  findConfigUses,
  indexConfig,
  jsonKeys,
  maskValue,
} from './keys';

const PROGRAM = `var builder = WebApplication.CreateBuilder(args);
var currency = builder.Configuration["Shop:Currency"];
var max = builder.Configuration.GetValue<int>("Shop:MaxOrderLines");
var cs = builder.Configuration.GetConnectionString("Shop");
var shop = builder.Configuration.GetSection("Shop");
var free = _config.GetSection("Shop").GetSection("Shipping")["FreeFrom"];
var level = configuration.GetValue<string>(@"Logging:LogLevel:Default", "Information");
var other = dictionary["not a key"];
var also = list.GetValue("x");
var msg = $"{configuration["Shop:Name"]}";
`;

const BASE = `{
  // Comments are allowed.
  "Logging": { "LogLevel": { "Default": "Information" } },
  "ConnectionStrings": { "Shop": "Server=.;Database=Shop;User Id=sa;Password=s3cr3t;" },
  "Shop": {
    "Currency": "EUR",
    "MaxOrderLines": 50,
    "Shipping": { "FreeFrom": 49.9 },
    "Features": ["gift-wrap", "express"],
  },
  "Jwt": { "SigningKey": "abc" }
}`;
const DEV = `{ "Shop": { "Currency": "USD" }, "Debug": true }`;

describe('configuration keys', () => {
  it('finds the keys the code reads', () => {
    expect(findConfigUses(PROGRAM).map((u) => [u.key, u.kind, u.typed])).toEqual([
      ['Shop:Currency', 'value', 'Shop:Currency'],
      ['Shop:MaxOrderLines', 'value', 'Shop:MaxOrderLines'],
      ['ConnectionStrings:Shop', 'connectionString', 'Shop'],
      ['Shop', 'section', 'Shop'],
      // A chain of sections: each one is a key the code reads.
      ['Shop', 'section', 'Shop'],
      ['Shop:Shipping', 'section', 'Shipping'],
      ['Shop:Shipping:FreeFrom', 'value', 'FreeFrom'],
      ['Logging:LogLevel:Default', 'value', 'Logging:LogLevel:Default'],
    ]);
    const use = findConfigUses(PROGRAM)[6];
    expect(use.prefix).toBe('Shop:Shipping');
    expect(PROGRAM.slice(use.contentStart, use.contentEnd)).toBe('FreeFrom');
  });

  it('indexes the files with where each key is', () => {
    const keys = jsonKeys(BASE);
    expect(keys.map((k) => k.key)).toContain('Shop:Features:1');
    const currency = keys.find((k) => k.key === 'Shop:Currency')!;
    expect(BASE.slice(currency.offset, currency.offset + 10)).toBe('"Currency"');
    expect(keys.find((k) => k.key === 'Shop:MaxOrderLines')).toMatchObject({
      value: '50',
      kind: 'number',
    });
    // A file being typed: what was read before the fault.
    expect(jsonKeys('{ "A": 1, "B": ').map((k) => k.key)).toEqual(['A']);
    const index = indexConfig([
      {
        path: 'appsettings.Development.json',
        name: 'appsettings.Development.json',
        environment: 'Development',
        text: DEV,
      },
      { path: 'appsettings.json', name: 'appsettings.json', environment: null, text: BASE },
    ]);
    const entry = index.keys.get('shop:currency')!;
    expect(entry.places.map((p) => [p.file.environment, p.value])).toEqual([
      [null, 'EUR'],
      ['Development', 'USD'],
    ]);
    expect(effectiveValue(entry, 'Development')?.value).toBe('USD');
    expect(effectiveValue(entry, 'Production')?.value).toBe('EUR');
    expect(index.keys.get('shop')!.isSection).toBe(true);
    expect(index.keys.has('debug')).toBe(true);

    expect(configCompletions(index, '', '').map((c) => c.label)).toEqual([
      'ConnectionStrings',
      'Debug',
      'Jwt',
      'Logging',
      'Shop',
    ]);
    const shop = configCompletions(index, '', 'Shop:Cu');
    expect(shop.map((c) => [c.label, c.isSection, c.from])).toEqual([
      ['Currency', false, 5],
      ['Features', true, 5],
      ['MaxOrderLines', false, 5],
      ['Shipping', true, 5],
    ]);
    expect(shop.find((c) => c.label === 'Shipping')!.children).toBe(1);
    expect(configCompletions(index, 'ConnectionStrings', '').map((c) => c.key)).toEqual([
      'ConnectionStrings:Shop',
    ]);
  });

  it('masks secrets and knows the environments', () => {
    expect(maskValue('Jwt:SigningKey', 'abc')).toBe('••••••');
    expect(maskValue('ConnectionStrings:Shop', 'Server=.;User Id=sa;Password=s3cr3t;')).toBe(
      'Server=.;User Id=sa;Password=••••••;',
    );
    expect(maskValue('Shop:Currency', 'EUR')).toBe('EUR');
    expect(environmentOf('appsettings.json')).toBeNull();
    expect(environmentOf('appsettings.Staging.json')).toBe('Staging');
    expect(environmentOf('web.config')).toBeUndefined();
  });
});

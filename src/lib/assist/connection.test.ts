import { describe, expect, it } from 'vitest';
import {
  checkConnectionString,
  connectionCompletionAt,
  guessProvider,
  keyOf,
  looksLikeConnectionString,
  parseConnectionString,
  providerOfCall,
  shownValue,
} from './connection';

describe('connection strings', () => {
  it('parses entries with their offsets, quoted values included', () => {
    const text = 'Server=(localdb)\\MSSQLLocalDB; Database=Shop;Password="a;b""c";Encrypt';
    const entries = parseConnectionString(text);
    expect(entries.map((e) => [e.key, e.value])).toEqual([
      ['Server', '(localdb)\\MSSQLLocalDB'],
      ['Database', 'Shop'],
      ['Password', 'a;b""c'],
      ['Encrypt', ''],
    ]);
    const db = entries[1];
    expect(text.slice(db.keyStart, db.keyEnd)).toBe('Database');
    expect(text.slice(db.valueStart, db.valueEnd)).toBe('Shop');
  });

  it('recognises connection strings and their provider', () => {
    expect(looksLikeConnectionString('Server=.;Database=Shop;Trusted_Connection=True')).toBe(true);
    expect(looksLikeConnectionString('Data Source=app.db')).toBe(true);
    expect(looksLikeConnectionString('a=b')).toBe(false);
    expect(looksLikeConnectionString('Hello world')).toBe(false);
    const guess = (s: string) => guessProvider(parseConnectionString(s));
    expect(guess('Server=(localdb)\\MSSQLLocalDB;Database=Shop')).toBe('sqlserver');
    expect(guess('Host=localhost;Database=shop;Username=app')).toBe('postgres');
    expect(guess('Server=db;Port=3306;Database=shop;Uid=app')).toBe('mysql');
    expect(guess('Data Source=shop.db;Cache=Shared')).toBe('sqlite');
    expect(guess('Data Source=db:1521/ORCL;User Id=app')).toBe('oracle');
    expect(providerOfCall('options.UseNpgsql')).toBe('postgres');
    expect(providerOfCall('new SqlConnection')).toBe('sqlserver');
    expect(providerOfCall('Console.WriteLine')).toBeNull();
  });

  it('checks keys and values against the provider', () => {
    const entries = parseConnectionString(
      'Server=.;Databse=Shop;Encrypt=maybe;Connect Timeout=abc;TrustServerCertificate=True;server=x',
    );
    const problems = checkConnectionString(entries, 'sqlserver').map((p) => [p.code, p.entry.key]);
    expect(problems).toEqual([
      ['unknown-key', 'Databse'],
      ['bad-value', 'Encrypt'],
      ['bad-value', 'Connect Timeout'],
      ['duplicate', 'server'],
    ]);
    expect(keyOf('sqlserver', 'initial catalog')?.name).toBe('Database');
    expect(keyOf('postgres', 'Initial Catalog')).toBeNull();
    expect(shownValue('postgres', parseConnectionString('Password=secret')[0])).toBe('••••••');
  });

  it('tells what to complete', () => {
    const text = 'Server=.;Enc';
    expect(connectionCompletionAt(text, text.length)).toMatchObject({
      part: 'key',
      from: 9,
      to: 12,
      present: ['server'],
    });
    const value = 'Server=.;Encrypt=Tr;Database=Shop';
    expect(connectionCompletionAt(value, 19)).toMatchObject({
      part: 'value',
      from: 17,
      to: 19,
      key: 'Encrypt',
    });
  });
});

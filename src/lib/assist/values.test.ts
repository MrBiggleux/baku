import { describe, expect, it } from 'vitest';
import { describeValue, valueAt } from './values';

const at = (line: string, needle: string) => valueAt(line, line.indexOf(needle) + 1);

describe('values', () => {
  it('finds dates in numbers', () => {
    const line = 'const expires = 1767225600; // and 1767225600000 and 638000000000000000L';
    expect(at(line, '1767225600;')).toMatchObject({ kind: 'timestamp', text: '1767225600' });
    const info = describeValue(at(line, '1767225600;')!);
    expect(info).toMatchObject({ kind: 'timestamp', unit: 'unix-seconds' });
    expect(info?.kind === 'timestamp' && info.date.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(describeValue(at(line, '1767225600000')!)).toMatchObject({ unit: 'unix-ms' });
    expect(describeValue(at(line, '638000000000000000L')!)).toMatchObject({ unit: 'ticks' });
    expect(valueAt('port = 1234567890123456', 10)).toBeNull();
    expect(valueAt('var n = 4294967295;', 10)).toBeNull();
  });

  it('reads integers, GUIDs, JWTs and Base64', () => {
    expect(describeValue(at('mask = 0xFF_FF;', '0x')!)).toMatchObject({
      kind: 'integer',
      decimal: '65 535',
      binary: '1111 1111 1111 1111',
    });
    const v7 = '"019a6a2e-7c40-7000-8000-000000000000"';
    expect(describeValue(at(v7, '019a')!)).toMatchObject({ kind: 'guid', version: 7 });
    const jwt =
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIiwiZXhwIjoxNzY3MjI1NjAwfQ.c2ln';
    const info = describeValue(at(jwt, 'eyJ')!);
    expect(info).toMatchObject({ kind: 'jwt', payload: { sub: '1', exp: 1767225600 } });
    expect(describeValue(at('"key": "SGVsbG8sIEJha3UgdXNlciE="', 'SGV')!)).toEqual({
      kind: 'base64',
      text: 'Hello, Baku user!',
    });
    expect(at('"name": "ThisIsJustAWordSet"', 'This')).toBeNull();
  });
});

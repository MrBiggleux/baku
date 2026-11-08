import { describe, expect, it } from 'vitest';
import { crc32, hashText, hmac, matchingAlgorithm, md5, normaliseChecksum, toHex } from './hash';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('hash tool', () => {
  it('computes MD5 and CRC-32 (reference vectors)', () => {
    expect(toHex(md5(bytes('')))).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(toHex(md5(bytes('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(toHex(md5(bytes('The quick brown fox jumps over the lazy dog')))).toBe(
      '9e107d9d372bb6826bd81d3542a419d6',
    );
    expect(toHex(md5(bytes('a'.repeat(1000))))).toBe('cabe45dcc9ae5b66ba86600cca6b8ba8');
    expect(toHex(crc32(bytes('123456789')))).toBe('cbf43926');
  });

  it('hashes text and compares checksums', async () => {
    const hashes = await hashText('abc');
    expect(hashes['SHA-256']).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashes['SHA-1']).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(hashes.MD5).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(normaliseChecksum(' SHA256:BA78 16BF ')).toBe('ba7816bf');
    expect(matchingAlgorithm('A9993E364706816ABA3E25717850C26C9CD0D89D', hashes)).toBe('SHA-1');
    // SRI form: `sha256-<base64>`.
    expect(matchingAlgorithm('sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=', hashes)).toBe(
      'SHA-256',
    );
    expect(matchingAlgorithm('00', hashes)).toBeNull();
    expect((await hmac('SHA-256', 'key', 'The quick brown fox jumps over the lazy dog')).hex).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });
});

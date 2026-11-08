// Hashes of the developer toolbox, for a text (its UTF-8 bytes) or a file (the engine's
// `tools_hash_file`, which streams it): SHA-1 / SHA-2 through WebCrypto, MD5 and CRC-32 here
// (WebCrypto has neither), HMAC with SHA-2. Also the comparison with an expected checksum.
// Pure, tested.

export const HASH_ALGORITHMS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'CRC32'] as const;
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number];

export const HMAC_ALGORITHMS = ['SHA-256', 'SHA-384', 'SHA-512', 'SHA-1'] as const;
export type HmacAlgorithm = (typeof HMAC_ALGORITHMS)[number];

const utf8 = (text: string) => new TextEncoder().encode(text);

export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/* MD5 (RFC 1321). */
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
  10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const K = Array.from(
  { length: 64 },
  (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0,
);

export function md5(data: Uint8Array): Uint8Array {
  const length = data.length;
  const padded = new Uint8Array((((length + 8) >> 6) + 1) << 6);
  padded.set(data);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(length / 0x20000000), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let j = 0; j < 16; j++) m[j] = view.getUint32(offset + j * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + f + K[i] + m[g]) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << S[i]) | (sum >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((word, i) => outView.setUint32(i * 4, word, true));
  return out;
}

/* CRC-32 (IEEE 802.3, as zip and PNG). */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): Uint8Array {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** The digest of bytes. */
export async function digest(algorithm: HashAlgorithm, data: Uint8Array): Promise<Uint8Array> {
  if (algorithm === 'MD5') return md5(data);
  if (algorithm === 'CRC32') return crc32(data);
  return new Uint8Array(await crypto.subtle.digest(algorithm, data as BufferSource));
}

/** Every digest of a text (UTF-8), in hexadecimal. */
export async function hashText(text: string): Promise<Record<HashAlgorithm, string>> {
  const bytes = utf8(text);
  const entries = await Promise.all(
    HASH_ALGORITHMS.map(async (a) => [a, toHex(await digest(a, bytes))] as const),
  );
  return Object.fromEntries(entries) as Record<HashAlgorithm, string>;
}

/** HMAC of a message with a key (both UTF-8), in hexadecimal and Base64 (webhook signatures). */
export async function hmac(
  algorithm: HmacAlgorithm,
  key: string,
  message: string,
): Promise<{ hex: string; base64: string }> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    utf8(key) as BufferSource,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', cryptoKey, utf8(message) as BufferSource),
  );
  return { hex: toHex(signature), base64: toBase64(signature) };
}

/** A checksum pasted to compare: hex of any case, spaces and `sha256:` prefixes ignored. */
export const normaliseChecksum = (value: string) =>
  value
    .trim()
    .replace(/^[a-z0-9-]+:/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();

/** The algorithm a checksum matches, among computed hashes (`null`: none). */
export function matchingAlgorithm(
  expected: string,
  hashes: Partial<Record<HashAlgorithm, string>>,
): HashAlgorithm | null {
  const wanted = normaliseChecksum(expected);
  if (!wanted) return null;
  return (
    HASH_ALGORITHMS.find((a) => hashes[a]?.toLowerCase() === wanted) ??
    // A Base64 digest (SRI hashes, NuGet `.nupkg.sha512`).
    HASH_ALGORITHMS.find((a) => {
      const hex = hashes[a];
      if (!hex) return false;
      const bytes = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
      return toBase64(bytes) === expected.trim().replace(/^[a-z0-9-]+-/i, '');
    }) ??
    null
  );
}

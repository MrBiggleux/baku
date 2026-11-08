// GUID generator of the developer toolbox and of the editor's completion: random (v4) or
// time-ordered (v7, RFC 9562: sorted by creation, good for database keys), in the formats of
// .NET's `Guid.ToString` and of Visual Studio's "Create GUID". Pure, tested.

export type GuidVersion = 4 | 7;

export const GUID_FORMATS = [
  'D',
  'N',
  'B',
  'P',
  'X',
  'csharp',
  'attribute',
  'registry',
  'define',
  'struct',
] as const;
export type GuidFormat = (typeof GUID_FORMATS)[number];

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** The 16 bytes of a new GUID, in RFC order. */
export function newGuidBytes(version: GuidVersion = 4, now = Date.now()): Uint8Array {
  const bytes = random(16);
  if (version === 7) {
    // 48-bit Unix time in milliseconds, then random bits.
    let time = now;
    for (let i = 5; i >= 0; i--) {
      bytes[i] = time % 256;
      time = Math.floor(time / 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | (version << 4);
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
  return bytes;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** `xxxxxxxx-xxxx-…` of the bytes. */
export function guidText(bytes: Uint8Array): string {
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const newGuid = (version: GuidVersion = 4) => guidText(newGuidBytes(version));

/** A GUID (`D` form) written in a format; `upper`: hexadecimal digits in capitals. */
export function formatGuid(guid: string, format: GuidFormat, upper = false): string {
  const d = upper ? guid.toUpperCase() : guid.toLowerCase();
  const n = d.replace(/-/g, '');
  const p = (s: string, a: number, b: number) => s.slice(a, b);
  const x = (prefix = '0x') =>
    `${prefix}${p(n, 0, 8)}, ${prefix}${p(n, 8, 12)}, ${prefix}${p(n, 12, 16)}`;
  const bytes = Array.from({ length: 8 }, (_, i) => `0x${p(n, 16 + i * 2, 18 + i * 2)}`).join(', ');
  switch (format) {
    case 'D':
      return d;
    case 'N':
      return n;
    case 'B':
      return `{${d}}`;
    case 'P':
      return `(${d})`;
    case 'X':
      return `{${x()},{${bytes}}}`;
    case 'csharp':
      return `new Guid("${d}")`;
    case 'attribute':
      return `[Guid("${d}")]`;
    case 'registry':
      return `{${d.toUpperCase()}}`;
    case 'define':
      return `// {${d.toUpperCase()}}\nDEFINE_GUID(<<name>>,\n${x()}, ${bytes});`;
    case 'struct':
      return `// {${d.toUpperCase()}}\nstatic const GUID <<name>> =\n{ ${x()}, { ${bytes} } };`;
  }
}

/** What a pasted GUID is: its version, and the creation time of a v7 (or v1). */
export function describeGuid(text: string): {
  guid: string;
  version: number;
  variant: 'rfc' | 'microsoft' | 'ncs' | 'future';
  time?: Date;
} | null {
  const n = text
    .trim()
    .replace(/^[{(]|[})]$/g, '')
    .replace(/-/g, '')
    .toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(n)) return null;
  const guid = `${n.slice(0, 8)}-${n.slice(8, 12)}-${n.slice(12, 16)}-${n.slice(16, 20)}-${n.slice(20)}`;
  const version = parseInt(n[12], 16);
  const v = parseInt(n[16], 16);
  const variant = v < 8 ? 'ncs' : v < 12 ? 'rfc' : v < 14 ? 'microsoft' : 'future';
  let time: Date | undefined;
  if (variant === 'rfc' && version === 7) time = new Date(parseInt(n.slice(0, 12), 16));
  if (variant === 'rfc' && version === 1) {
    // 100 ns intervals since 1582-10-15.
    const ticks = BigInt(`0x${n.slice(13, 16)}${n.slice(8, 12)}${n.slice(0, 8)}`);
    time = new Date(Number(ticks / 10000n) - 12219292800000);
  }
  return { guid, version, variant, ...(time ? { time } : {}) };
}

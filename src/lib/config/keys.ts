// Configuration keys of ASP.NET Core / Microsoft.Extensions.Configuration in the C# code, and
// the `appsettings*.json` files they come from:
// - the keys the code reads: `configuration["Shop:Currency"]`, `GetValue<T>("…")`,
//   `GetSection("…")` (chains of sections included), `GetConnectionString("…")`;
// - every key of the files (sections too) with where it is written, for each environment
//   (`appsettings.Development.json`…);
// - completion level by level, and the value shown with secrets masked.
// Keys ignore case, as the configuration does. Pure, tested.
import { csharpLiterals } from '../regex/locate';

export interface ConfigUse {
  /** The literal, quotes included, and its content. */
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  /** As written in the literal (`Currency`). */
  typed: string;
  /** The sections before it (`Shop`, `ConnectionStrings`), `:`-joined; `''` at the root. */
  prefix: string;
  /** The whole key (`Shop:Currency`). */
  key: string;
  kind: 'value' | 'section' | 'connectionString';
}

const RECEIVER = /(?:configuration|config|cfg|settings)$/i;
const SECTION_CALL = /\.\s*Get(?:Required)?Section\s*\(\s*@?"((?:[^"\\]|\\.)*)"\s*\)\s*$/;
const METHOD =
  /(?:^|[.\s])(GetValue|GetSection|GetRequiredSection|GetConnectionString)\s*(?:<[^<>()]*(?:<[^<>()]*>[^<>()]*)*>)?\s*\(\s*$/;

/** The sections a receiver chain ends with: `config.GetSection("A").GetSection("B")` → `A:B`. */
function sectionsBefore(text: string): { prefix: string; receiver: string } {
  const sections: string[] = [];
  let rest = text;
  for (let m = SECTION_CALL.exec(rest); m; m = SECTION_CALL.exec(rest)) {
    sections.unshift(m[1]);
    rest = rest.slice(0, m.index);
  }
  const receiver = /([\w.]+)\s*$/.exec(rest)?.[1] ?? '';
  return { prefix: sections.join(':'), receiver };
}

const join = (prefix: string, key: string) => (prefix && key ? `${prefix}:${key}` : prefix || key);

/** The configuration keys a C# file reads (literals only: a key in a variable is left out). */
export function findConfigUses(text: string): ConfigUse[] {
  const out: ConfigUse[] = [];
  for (const lit of csharpLiterals(text)) {
    if (lit.interpolated || lit.encoding === 'cs-raw') continue;
    const before = text.slice(Math.max(0, lit.start - 300), lit.start);
    const typed = text.slice(lit.contentStart, lit.contentEnd).replace(/""/g, '"');
    const base = {
      start: lit.start,
      end: lit.end,
      contentStart: lit.contentStart,
      contentEnd: lit.contentEnd,
      typed,
    };
    // An indexer: `configuration["A:B"]`, `config.GetSection("A")["B"]`.
    const indexer = /\[\s*$/.exec(before);
    if (indexer) {
      const { prefix, receiver } = sectionsBefore(before.slice(0, indexer.index));
      const last = receiver.split('.').pop() ?? '';
      if (prefix || RECEIVER.test(last))
        out.push({ ...base, prefix, key: join(prefix, typed), kind: 'value' });
      continue;
    }
    const method = METHOD.exec(before);
    if (!method) continue;
    const { prefix, receiver } = sectionsBefore(
      before.slice(0, method.index + (method[0].startsWith('.') ? 0 : 1)),
    );
    const name = method[1];
    if (name === 'GetConnectionString') {
      out.push({
        ...base,
        prefix: join(prefix, 'ConnectionStrings'),
        key: join(join(prefix, 'ConnectionStrings'), typed),
        kind: 'connectionString',
      });
      continue;
    }
    // `GetValue` and `GetSection` exist elsewhere: a configuration receiver or a section chain.
    const last = receiver.split('.').pop() ?? '';
    if (!prefix && !RECEIVER.test(last) && !/Configuration$/.test(receiver)) continue;
    out.push({
      ...base,
      prefix,
      key: join(prefix, typed),
      kind: name === 'GetValue' ? 'value' : 'section',
    });
  }
  return out;
}

/* The files. */

export interface ConfigFileKey {
  /** As written (`Shop:Currency`); array items are numbered (`Features:0`). */
  key: string;
  /** Offset of the key's name in the file (of the value for an array item). */
  offset: number;
  /** A leaf's value as text (`EUR`, `50`, `true`); `null` for a section or an array. */
  value: string | null;
  kind: 'section' | 'array' | 'string' | 'number' | 'boolean' | 'null';
}

/**
 * The keys of a JSON file with where they are written; comments and trailing commas accepted.
 * A file being typed (not valid yet) gives the keys read up to the fault.
 */
export function jsonKeys(text: string): ConfigFileKey[] {
  const out: ConfigFileKey[] = [];
  let i = 0;
  const skip = () => {
    for (;;) {
      while (/\s/.test(text[i] ?? '')) i++;
      if (text.startsWith('//', i)) {
        const eol = text.indexOf('\n', i);
        i = eol < 0 ? text.length : eol;
      } else if (text.startsWith('/*', i)) {
        const end = text.indexOf('*/', i + 2);
        i = end < 0 ? text.length : end + 2;
      } else return;
    }
  };
  const string = (): string | null => {
    if (text[i] !== '"') return null;
    let j = i + 1;
    for (; j < text.length && text[j] !== '"' && text[j] !== '\n'; j++) if (text[j] === '\\') j++;
    const raw = text.slice(i, j + 1);
    i = j + 1;
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  };
  const value = (key: string, offset: number): boolean => {
    skip();
    const c = text[i];
    if (c === '{') {
      if (key) out.push({ key, offset, value: null, kind: 'section' });
      i++;
      for (;;) {
        skip();
        if (text[i] === '}') {
          i++;
          return true;
        }
        if (text[i] === ',') {
          i++;
          continue;
        }
        const at = i;
        const name = string();
        if (name === null) return false;
        skip();
        if (text[i] !== ':') return false;
        i++;
        if (!value(key ? `${key}:${name}` : name, at)) return false;
      }
    }
    if (c === '[') {
      if (key) out.push({ key, offset, value: null, kind: 'array' });
      i++;
      for (let n = 0; ; n++) {
        skip();
        if (text[i] === ']') {
          i++;
          return true;
        }
        if (text[i] === ',') {
          i++;
          n--;
          continue;
        }
        if (!value(`${key}:${n}`, i)) return false;
      }
    }
    if (c === '"') {
      const s = string();
      out.push({ key, offset, value: s ?? '', kind: 'string' });
      return true;
    }
    const literal = /^(-?\d[\d.eE+-]*|true|false|null)/.exec(text.slice(i, i + 40));
    if (!literal) return false;
    i += literal[0].length;
    const kind = literal[0] === 'null' ? 'null' : /^[tf]/.test(literal[0]) ? 'boolean' : 'number';
    out.push({ key, offset, value: literal[0], kind });
    return true;
  };
  value('', 0);
  return out;
}

export interface ConfigFile {
  /** Relative to the workspace root. */
  path: string;
  name: string;
  /** `Development` for `appsettings.Development.json`; `null` for the base file. */
  environment: string | null;
  text: string;
}

export interface ConfigKey {
  /** As written in the first file that has it. */
  key: string;
  isSection: boolean;
  /** Where it is written, base file first. */
  places: { file: ConfigFile; offset: number; value: string | null; kind: ConfigFileKey['kind'] }[];
}

export interface ConfigIndex {
  files: ConfigFile[];
  /** By key in lower case. */
  keys: Map<string, ConfigKey>;
}

/** Base file first, then the environments in name order. */
export function indexConfig(files: readonly ConfigFile[]): ConfigIndex {
  const sorted = [...files].sort((a, b) =>
    a.environment === null
      ? -1
      : b.environment === null
        ? 1
        : a.environment.localeCompare(b.environment),
  );
  const keys = new Map<string, ConfigKey>();
  for (const file of sorted)
    for (const k of jsonKeys(file.text)) {
      const lower = k.key.toLowerCase();
      let entry = keys.get(lower);
      if (!entry) keys.set(lower, (entry = { key: k.key, isSection: false, places: [] }));
      if (k.kind === 'section' || k.kind === 'array') entry.isSection = true;
      entry.places.push({ file, offset: k.offset, value: k.value, kind: k.kind });
    }
  return { files: sorted, keys };
}

/** The value of a key in an environment: its file's, else the base file's. */
export function effectiveValue(entry: ConfigKey, environment: string | null) {
  return (
    entry.places.find((p) => p.file.environment !== null && p.file.environment === environment) ??
    entry.places.find((p) => p.file.environment === null)
  );
}

const SECRET = /(password|pwd|secret|token|apikey|api_key|clientsecret|privatekey|signingkey)/i;

/** A value as shown: secrets masked, passwords of connection strings too. */
export function maskValue(key: string, value: string): string {
  if (SECRET.test(key.split(':').pop() ?? '')) return value ? '••••••' : value;
  return value.replace(/((?:^|;)\s*(?:password|pwd)\s*=)[^;]*/gi, '$1••••••');
}

export interface ConfigCompletion {
  /** The segment proposed (`Currency`). */
  label: string;
  /** The whole key (`Shop:Currency`). */
  key: string;
  isSection: boolean;
  /** Children of a section, or the base file's value of a leaf. */
  children: number;
  value: string | null;
  /** Offset in the typed text where the replaced segment starts. */
  from: number;
}

/** The keys at the level being typed (`Shop:Cu` → the keys of `Shop`). */
export function configCompletions(
  index: ConfigIndex,
  prefix: string,
  typed: string,
): ConfigCompletion[] {
  const colon = typed.lastIndexOf(':');
  const parent = join(prefix, typed.slice(0, Math.max(colon, 0))).toLowerCase();
  const depth = parent ? parent.split(':').length : 0;
  const out: ConfigCompletion[] = [];
  for (const [lower, entry] of index.keys) {
    const parts = lower.split(':');
    if (parts.length !== depth + 1 || (parent && !lower.startsWith(`${parent}:`))) continue;
    const children = [...index.keys.keys()].filter(
      (k) => k.startsWith(`${lower}:`) && k.split(':').length === depth + 2,
    ).length;
    out.push({
      label: entry.key.split(':').pop()!,
      key: entry.key,
      isSection: entry.isSection,
      children,
      value: effectiveValue(entry, null)?.value ?? entry.places[0]?.value ?? null,
      from: colon + 1,
    });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Environment of an `appsettings.<Env>.json` name; `null` for the base, `undefined` otherwise. */
export function environmentOf(name: string): string | null | undefined {
  if (/^appsettings\.json$/i.test(name)) return null;
  return /^appsettings\.([^.]+)\.json$/i.exec(name)?.[1];
}

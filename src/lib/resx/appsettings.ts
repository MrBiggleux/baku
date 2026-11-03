// Effective configuration of `appsettings.json` (issue #62): the base file merged with
// `appsettings.<Environment>.json`, as Microsoft.Extensions.Configuration reads them (keys
// joined by `:`, array items by their index, keys without case), with the file each value comes
// from and the values it replaces. Read-only. Pure, tested (resx.test.ts).
import { stripJsonComments } from '../nesting/rules';

/** A value of the configuration, as written in its file (`"text"` without quotes). */
export interface ConfigValue {
  /** File it comes from (name). */
  source: string;
  /** Text of the value: a string as is, other JSON values as written (`true`, `42`, `null`). */
  value: string;
  kind: 'string' | 'number' | 'boolean' | 'null';
}

export interface ConfigEntry {
  /** Key with the case of the file that defines it last (`Logging:LogLevel:Default`). */
  key: string;
  value: ConfigValue;
  /** Values of the earlier files that this one replaces, the first file first. */
  overridden: ConfigValue[];
}

/** JSON with comments and trailing commas (appsettings files often have them); throws. */
export function parseJsonc(text: string): unknown {
  return JSON.parse(stripJsonComments(text.replace(/^\uFEFF/, '')));
}

/** Leaves of a JSON value as configuration keys. */
export function flattenConfig(value: unknown, source: string): Map<string, ConfigEntry> {
  const out = new Map<string, ConfigEntry>();
  const visit = (node: unknown, key: string) => {
    if (node !== null && typeof node === 'object') {
      const entries = Array.isArray(node)
        ? node.map((v, i) => [String(i), v] as const)
        : Object.entries(node as Record<string, unknown>);
      for (const [name, child] of entries) visit(child, key ? `${key}:${name}` : name);
      return;
    }
    if (!key) return;
    const kind =
      node === null
        ? 'null'
        : typeof node === 'number'
          ? 'number'
          : typeof node === 'boolean'
            ? 'boolean'
            : 'string';
    out.set(key.toLowerCase(), {
      key,
      value: { source, value: kind === 'string' ? String(node) : JSON.stringify(node), kind },
      overridden: [],
    });
  };
  visit(value, '');
  return out;
}

/** Merges the files in order (base first): a later file replaces a key, case ignored. */
export function mergeConfig(layers: readonly Map<string, ConfigEntry>[]): ConfigEntry[] {
  const merged = new Map<string, ConfigEntry>();
  for (const layer of layers)
    for (const [lower, entry] of layer) {
      const previous = merged.get(lower);
      merged.set(
        lower,
        previous
          ? {
              key: entry.key,
              value: entry.value,
              overridden: [...previous.overridden, previous.value],
            }
          : entry,
      );
    }
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  return [...merged.values()].sort((a, b) => {
    const x = a.key.split(':');
    const y = b.key.split(':');
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const c = collator.compare(x[i], y[i]);
      if (c) return c;
    }
    return x.length - y.length;
  });
}

/** Base name of a configuration file (`appsettings`), when `name` is one (`appsettings.json`). */
export function configBase(name: string): string | null {
  const match = /^([^.]+)\.json$/i.exec(name);
  return match && /^appsettings$/i.test(match[1]) ? match[1] : null;
}

/** Environments of the sibling files `appsettings.<Env>.json` (`Development`, `Production`…). */
export function environmentsOf(base: string, siblings: readonly string[]): string[] {
  const pattern = new RegExp(
    `^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.([^.]+)\\.json$`,
    'i',
  );
  const envs = siblings.map((s) => pattern.exec(s)?.[1]).filter((e): e is string => !!e);
  return [...new Set(envs)].sort((a, b) => a.localeCompare(b, 'en'));
}

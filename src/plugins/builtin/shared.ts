// Helpers of the built-in connector plugins (Jira, Confluence, GitHub, webhooks; issue #56).
// Each plugin is bundled into one worker module (`npm run plugins:build`,
// scripts/build-plugins.mjs): this file is copied into each bundle, so it stays small and
// depends on nothing but the plugin API's types.
import type { Baku, Tone } from '@baku/plugin-api';

/** A coded error of a service or of the host (`{ code, subject?, detail? }`). */
export interface CodedError {
  code: string;
  subject?: string;
  detail?: string;
}

export const codeOf = (error: unknown): CodedError | null =>
  error && typeof error === 'object' && typeof (error as CodedError).code === 'string'
    ? (error as CodedError)
    : null;

/** A typed call of a core service. */
export const service =
  (baku: Baku, name: string) =>
  <T>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
    baku.services.call(name, method, params) as Promise<T>;

/** Locale of `Intl` for the UI language (`sr`: Serbian in the Latin alphabet). */
export const locale = (language: string) => (language === 'sr' ? 'sr-Latn' : language);

/** Relative date ("3 h ago") in the UI language, from seconds; `now` passed in for tests. */
export function ago(seconds: number, language: string, now = Date.now() / 1000): string {
  const delta = Math.max(0, now - seconds);
  const format = new Intl.RelativeTimeFormat(locale(language), {
    numeric: 'auto',
    style: 'short',
  });
  if (delta < 3600) return format.format(-Math.max(1, Math.round(delta / 60)), 'minute');
  if (delta < 86_400) return format.format(-Math.round(delta / 3600), 'hour');
  return format.format(-Math.round(delta / 86_400), 'day');
}

/** Seconds of an ISO date (Jira, Confluence; `+0200` offsets accepted), `null` if unreadable. */
export function isoSeconds(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(time) ? null : time / 1000;
}

/** A date and time in the UI language. */
export const dateText = (seconds: number | null, language: string) =>
  seconds === null
    ? ''
    : new Date(seconds * 1000).toLocaleString(locale(language), {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

/** Text put in Markdown as is (no emphasis, link or heading made of it). */
export const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]<>#|])/g, '\\$1');

/** A Markdown table of label → value (empty values left out). */
export function fieldsTable(fields: [string, string][]): string {
  const rows = fields.filter(([, value]) => value);
  if (!rows.length) return '';
  const cell = (text: string) => escapeMarkdown(text).replace(/\n/g, ' ');
  return [
    `| ${rows.map(([label]) => cell(label)).join(' | ')} |`,
    `|${rows.map(() => ' --- ').join('|')}|`,
    `| ${rows.map(([, value]) => cell(value)).join(' | ')} |`,
  ].join('\n');
}

/** Tone of a CI or check state. */
export function checkTone(state: string | null | undefined): Tone {
  switch (state) {
    case 'success':
      return 'success';
    case 'failure':
    case 'cancelled':
    case 'timed_out':
      return 'danger';
    case 'pending':
    case 'in_progress':
    case 'queued':
      return 'warning';
    default:
      return 'neutral';
  }
}

export interface Lookup<T> {
  (keys: readonly string[]): Promise<Map<string, T | null>>;
  clear(): void;
}

/**
 * Batched, cached lookup (editor hovers and links): the keys asked within `delay` ms go in one
 * request, results kept `ttl` ms, missing keys too (never asked again for each hover).
 */
export function createLookup<T>(
  fetch: (keys: string[]) => Promise<T[]>,
  keyOf: (value: T) => string,
  { delay = 120, ttl = 5 * 60_000, now = () => Date.now() } = {},
): Lookup<T> {
  const cache = new Map<string, { at: number; value: T | null }>();
  let pending: { keys: Set<string>; done: Promise<void> } | null = null;

  const batch = (keys: string[]) => {
    if (!pending) {
      const current = { keys: new Set<string>(), done: Promise.resolve() };
      current.done = new Promise<void>((resolve) => setTimeout(resolve, delay)).then(async () => {
        pending = null;
        const asked = [...current.keys];
        try {
          const found = await fetch(asked);
          const at = now();
          for (const key of asked) cache.set(key, { at, value: null });
          for (const value of found) cache.set(keyOf(value), { at, value });
        } catch {
          // Offline, token refused: nothing cached, asked again later.
        }
      });
      pending = current;
    }
    for (const key of keys) pending.keys.add(key);
    return pending.done;
  };

  const lookup = (async (keys) => {
    const fresh = (key: string) => {
      const hit = cache.get(key);
      return hit && now() - hit.at < ttl ? hit : null;
    };
    const missing = [...new Set(keys)].filter((key) => !fresh(key));
    if (missing.length) await batch(missing);
    const out = new Map<string, T | null>();
    for (const key of keys) {
      const hit = fresh(key);
      if (hit) out.set(key, hit.value);
    }
    return out;
  }) as Lookup<T>;
  lookup.clear = () => cache.clear();
  return lookup;
}

/** Items of a `list` setting. */
export function listSetting<T>(baku: Baku, key: string): (T & { id: string })[] {
  const value = baku.settings.get<unknown>(key);
  return Array.isArray(value) ? (value as (T & { id: string })[]) : [];
}

/**
 * Binding of a workspace to Jira projects and Confluence spaces (issue #74): its
 * `.baku/integrations.json`, written by the team and committed. `site`: the id, name or address
 * of a site of the plugin's `sites` setting (the first one when absent).
 */
export interface Binding {
  jira: { site?: string; projects: string[] };
  confluence: { site?: string; spaces: string[] };
}

export const BINDING_FILE = '.baku/integrations.json';

const names = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((v): v is string => typeof v === 'string' && !!v.trim())
            .map((v) => v.trim()),
        ),
      ]
    : [];

/** `.baku/integrations.json` read leniently: an unreadable file binds nothing. */
export function parseBinding(text: string | null): Binding {
  let json: Record<string, Record<string, unknown> | undefined> = {};
  try {
    const value: unknown = text ? JSON.parse(text) : {};
    if (value && typeof value === 'object' && !Array.isArray(value)) json = value as typeof json;
  } catch {
    // Invalid JSON: no binding.
  }
  const site = (part: Record<string, unknown> | undefined) =>
    typeof part?.site === 'string' && part.site.trim() ? part.site.trim() : undefined;
  return {
    jira: {
      site: site(json.jira),
      projects: names(json.jira?.projects).map((p) => p.toUpperCase()),
    },
    confluence: { site: site(json.confluence), spaces: names(json.confluence?.spaces) },
  };
}

/** The workspace's binding (read at each call: a small file, written by hand). */
export async function readBinding(baku: Baku): Promise<Binding> {
  const text = await baku.workspace.readFile(BINDING_FILE).catch(() => null);
  return parseBinding(text);
}

const hostOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).host.toLowerCase() : '';
  } catch {
    return '';
  }
};

/** Id of the bound site among the configured ones (id, name, address or host). */
export function boundSite(
  sites: readonly { id: string; name?: string; baseUrl?: string }[],
  wanted: string | undefined,
): string | undefined {
  if (!wanted) return undefined;
  const lower = wanted.toLowerCase();
  const host = hostOf(wanted) || lower;
  return sites.find(
    (s) => s.id === wanted || s.name?.toLowerCase() === lower || hostOf(s.baseUrl) === host,
  )?.id;
}

/** A file size in the UI language (`2.4 MB`). */
export function sizeText(bytes: number, language: string): string {
  const units = ['B', 'kB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toLocaleString(locale(language), { maximumFractionDigits: digits })} ${units[unit]}`;
}

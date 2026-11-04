// Documents of the plugins for the AI panel (`contributes.aiContext`, API 1.2, issue #64): the
// providers of the enabled plugins (Confluence pages, Jira issues…), their searches, the
// document the user picked (fetched only then), and a comment posted on it after the user
// confirmed it. The host checks that the provider is declared by an active plugin; what the
// plugin reads goes through its own permissions (its core services). The manager is loaded on
// first use only (never at start-up). Pure helpers tested in aiContext.test.ts.
import {
  ICON_NAMES,
  type AiContextComment,
  type AiContextDocument,
  type AiContextItem,
  type IconName,
} from '@baku/plugin-api';
import { manifestText, pluginName } from './model';
import { usePlugins } from './store';
import type { PluginInfo } from './types';

/** A provider of an enabled plugin, as the AI panel lists it. */
export interface AiContextSource {
  pluginId: string;
  provider: string;
  /** `Confluence page`, in the UI language. */
  title: string;
  plugin: string;
  icon?: IconName;
  placeholder?: string;
  comment: boolean;
}

/** Results of a search shown at most. */
export const MAX_ITEMS = 50;
/** Characters of a document kept at most (a plugin may send more; the budget cuts it again). */
export const MAX_DOCUMENT = 400_000;

const isIcon = (value: unknown): value is IconName =>
  typeof value === 'string' && (ICON_NAMES as readonly string[]).includes(value);

/** The providers of the active plugins. */
export function aiContextSources(plugins: readonly PluginInfo[], language: string) {
  return plugins
    .filter((p) => p.active)
    .flatMap((info) =>
      (info.manifest.contributes?.aiContext ?? []).map((c): AiContextSource => ({
        pluginId: info.manifest.id,
        provider: c.id,
        title: manifestText(info, c.title, language),
        plugin: pluginName(info, language),
        ...(isIcon(c.icon) ? { icon: c.icon } : {}),
        ...(c.placeholder ? { placeholder: manifestText(info, c.placeholder, language) } : {}),
        comment: !!c.comment,
      })),
    );
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';

/** Items of a search as the plugin answered them, checked (strings only, 50 at most). */
export function sanitizeItems(raw: unknown): AiContextItem[] {
  if (!Array.isArray(raw)) return [];
  const out: AiContextItem[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const item = (value ?? {}) as Record<string, unknown>;
    const id = text(item.id, 500);
    const title = text(item.title, 500).trim();
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const url = text(item.url, 2000);
    out.push({
      id,
      title,
      ...(text(item.description, 500) ? { description: text(item.description, 500) } : {}),
      ...(isIcon(item.icon) ? { icon: item.icon } : {}),
      ...(/^https?:\/\//.test(url) ? { url } : {}),
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** A fetched document, checked: a title and Markdown (cut at `MAX_DOCUMENT`), its size. */
export function sanitizeDocument(raw: unknown): AiContextDocument & { size: number } {
  const doc = (raw ?? {}) as Record<string, unknown>;
  if (typeof doc.markdown !== 'string' || typeof doc.title !== 'string')
    throw { code: 'plugin-invalid', subject: 'aiContext.fetch' };
  const markdown = doc.markdown.slice(0, MAX_DOCUMENT);
  const url = text(doc.url, 2000);
  const declared = typeof doc.size === 'number' && Number.isFinite(doc.size) ? doc.size : 0;
  return {
    title: doc.title.slice(0, 500),
    markdown,
    ...(/^https?:\/\//.test(url) ? { url } : {}),
    size: Math.max(declared, doc.markdown.length),
  };
}

/** The provider is declared by an active plugin (else a coded refusal). */
function check(pluginId: string, provider: string, comment = false) {
  const info = usePlugins.getState().list.plugins.find((p) => p.manifest.id === pluginId);
  const declared = info?.manifest.contributes?.aiContext?.find((c) => c.id === provider);
  if (!info?.active) throw { code: 'plugin-disabled', subject: pluginId };
  if (!declared || (comment && !declared.comment))
    throw { code: 'plugin-denied', subject: `${pluginId}/${provider}`, detail: 'aiContext' };
}

const ask = async <T>(
  pluginId: string,
  provider: string,
  request: (r: import('./runtime').PluginRuntime) => Promise<T>,
) => {
  const manager = await import('./manager');
  const result = await manager.pluginRequest(pluginId, `aiContext:${provider}`, request);
  if (result === null) throw { code: 'plugin-disabled', subject: pluginId };
  return result;
};

/** Documents of a provider for the user's search (`''`: recent or suggested ones). */
export async function searchAiContext(
  pluginId: string,
  provider: string,
  query: string,
  signal?: AbortSignal,
): Promise<AiContextItem[]> {
  check(pluginId, provider);
  const raw = await ask(pluginId, provider, (r) =>
    r.request('aiContext.search', { provider, query }, { timeoutMs: 20_000, signal }),
  );
  return sanitizeItems(raw);
}

/** The document the user picked. */
export async function fetchAiContext(
  pluginId: string,
  provider: string,
  item: string,
  signal?: AbortSignal,
) {
  check(pluginId, provider);
  const raw = await ask(pluginId, provider, (r) =>
    r.request('aiContext.fetch', { provider, item }, { timeoutMs: 60_000, signal }),
  );
  return sanitizeDocument(raw);
}

/** Posts a Markdown comment on a document (the caller asked the user first). */
export async function commentAiContext(
  pluginId: string,
  provider: string,
  item: string,
  markdown: string,
): Promise<AiContextComment | null> {
  check(pluginId, provider, true);
  const raw = await ask(pluginId, provider, (r) =>
    r.request('aiContext.comment', { provider, item, markdown }, { timeoutMs: 60_000 }),
  );
  const url = text((raw as AiContextComment | null)?.url, 2000);
  return { url: /^https?:\/\//.test(url) ? url : null };
}

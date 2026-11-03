// The plugins' link patterns outside the editor (issue #74): the Output panel, the logs and the
// Markdown preview link what an enabled plugin's `editorPatterns` with `link` match (Jira issue
// keys, GitHub `#12` references, Confluence pages), as the editor does (src/editor/plugins.ts).
// A pattern with `verify` is confirmed by its plugin first: one batched request per pattern for
// the matches not known yet, answers kept five minutes. Light: the plugin host is only loaded
// when a match has to be verified or a link is opened.
import type { TextLink } from '@bestiaire/log-render';
import { useMemo } from 'react';
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { activePlugins, usePlugins } from './store';

interface LinkPattern {
  pluginId: string;
  id: string;
  regex: RegExp;
  verify: boolean;
}

let patterns: LinkPattern[] = [];
let signature = '';

function syncPatterns() {
  const next: LinkPattern[] = [];
  for (const info of activePlugins()) {
    if (!info.approved?.decorations) continue;
    for (const p of info.manifest.contributes?.editorPatterns ?? []) {
      if (!p.link) continue;
      try {
        next.push({
          pluginId: info.manifest.id,
          id: p.id,
          regex: new RegExp(p.regex, 'gu'),
          verify: !!p.verify,
        });
      } catch {
        // An invalid expression links nothing, as in the editor.
      }
    }
  }
  const sig = next.map((p) => `${p.pluginId}/${p.id}/${p.regex.source}`).join('|');
  if (sig === signature) return;
  signature = sig;
  patterns = next;
  known.clear();
  useTextLinks.setState((s) => ({ revision: s.revision + 1 }));
}

/**
 * Revision of the links: it changes when patterns change or matches are confirmed. React tip:
 * a component reading it (a narrow selector) draws its links again only then.
 */
export const useTextLinks = create<{ revision: number }>()(() => ({ revision: 0 }));

usePlugins.subscribe((state, previous) => {
  if (state.list !== previous.list) syncPatterns();
});

const TTL = 5 * 60_000;
/** Matches asked at most per request, as the editor does (`MAX_VERIFIED`). */
const MAX_ASKED = 200;
/** Matches of a line at most, and characters of a text read. */
const MAX_MATCHES = 50;
const MAX_TEXT = 20_000;

/** Answers of `verify`, by `<plugin>\n<pattern>\n<match>`. */
const known = new Map<string, { ok: boolean; at: number }>();
const queued = new Map<LinkPattern, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> = Promise.resolve();

const keyOf = (pattern: LinkPattern, match: string) =>
  `${pattern.pluginId}\n${pattern.id}\n${match}`;

function answer(pattern: LinkPattern, match: string): boolean | null {
  const hit = known.get(keyOf(pattern, match));
  return hit && Date.now() - hit.at < TTL ? hit.ok : null;
}

async function flush() {
  timer = null;
  const batches = [...queued];
  queued.clear();
  if (!batches.length) return;
  const manager = await import('./manager');
  await Promise.all(
    batches.map(async ([pattern, matches]) => {
      const asked = [...matches].slice(0, MAX_ASKED);
      const real = await manager
        .pluginRequest(pattern.pluginId, 'editorPattern', (r) =>
          r.request(
            'editor.verify',
            { pattern: pattern.id, matches: asked },
            { timeoutMs: 10_000 },
          ),
        )
        .catch(() => null);
      // Unreachable plugin (offline, refused token): nothing kept, asked again later.
      if (!Array.isArray(real)) return;
      const ok = new Set(real);
      const at = Date.now();
      for (const match of asked) known.set(keyOf(pattern, match), { ok: ok.has(match), at });
    }),
  );
  useTextLinks.setState((s) => ({ revision: s.revision + 1 }));
}

function queue(pattern: LinkPattern, match: string) {
  let set = queued.get(pattern);
  if (!set) queued.set(pattern, (set = new Set()));
  set.add(match);
  timer ??= setTimeout(() => {
    flushing = flush();
  }, 300);
}

/** Target of a link: its plugin, pattern and match (opaque for the kit's components). */
const targetOf = (pattern: LinkPattern, match: string) =>
  JSON.stringify([pattern.pluginId, pattern.id, match]);

/**
 * Links of a text (UTF-16 ranges): matches of the patterns without `verify`, and those their
 * plugin confirmed; the others are asked (the revision changes once answered).
 */
export function findTextLinks(text: string): TextLink[] {
  if (!patterns.length || !text) return [];
  const head = text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
  const links: TextLink[] = [];
  for (const pattern of patterns) {
    pattern.regex.lastIndex = 0;
    let count = 0;
    for (const m of head.matchAll(pattern.regex)) {
      if (++count > MAX_MATCHES) break;
      if (pattern.verify) {
        const ok = answer(pattern, m[0]);
        if (ok === null) queue(pattern, m[0]);
        if (!ok) continue;
      }
      links.push({ start: m.index, end: m.index + m[0].length, target: targetOf(pattern, m[0]) });
    }
  }
  return links.sort((a, b) => a.start - b.start);
}

/** Asks the plugins about the matches of these texts, then resolves (the Markdown preview). */
export async function verifyTexts(texts: readonly string[]): Promise<void> {
  if (!patterns.some((p) => p.verify)) return;
  for (const text of texts) findTextLinks(text);
  if (timer) {
    clearTimeout(timer);
    flushing = flush();
  }
  await flushing;
}

/** Opens a link of `findTextLinks`: its plugin gives an address or runs a command. */
export async function openTextLink(target: string): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(target);
  } catch {
    return;
  }
  if (!Array.isArray(parsed) || parsed.length !== 3) return;
  const [pluginId, pattern, match] = parsed as [string, string, string];
  const manager = await import('./manager');
  const link = (await manager
    .pluginRequest(pluginId, 'editorPattern', (r) =>
      r.request('editor.link', { pattern, match }, { timeoutMs: 5000 }),
    )
    .catch(() => null)) as { url?: string; command?: string; args?: unknown } | null;
  if (link?.url && /^https?:\/\//.test(link.url)) await backend.openUrl(link.url);
  else if (link?.command) await manager.runPluginCommand(pluginId, link.command, link.args);
}

/**
 * Links of a text for a component (`<SyntaxText links>`): found again only when the text or the
 * revision changes; `undefined` without any.
 */
export function useTextLinkList(text: string): readonly TextLink[] | undefined {
  const revision = useTextLinks((s) => s.revision);
  return useMemo(() => {
    void revision;
    const links = findTextLinks(text);
    return links.length ? links : undefined;
  }, [text, revision]);
}

/** Click on a link of `findTextLinks` (a stable function for memoised rows). */
export const onTextLinkClick = (link: TextLink) => void openTextLink(link.target);

/** For the tests: the patterns read again, the answers forgotten. */
export function resetTextLinks() {
  signature = '';
  known.clear();
  queued.clear();
  syncPatterns();
}

syncPatterns();

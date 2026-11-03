// Jira logic of Baku (issue #49), pure: no React, no engine call. Keys of a branch and of a text
// (editor links and hovers), the batched lookup of the issues they name, list and detail views.
import { parseJiraKey } from '@bestiaire/connectors';
import type { JiraIssue } from '@bestiaire/connectors';
import type { Translate } from '../../i18n';
import type { JiraIssueDetail } from './types';
import { ago, isoSeconds, type Badge, type DetailView, type ListItem, type Tone } from './views';

/** Colour of a status category (`new`, `indeterminate`, `done`). */
export function statusTone(category: string | undefined): Tone {
  if (category === 'done') return 'success';
  if (category === 'indeterminate') return 'info';
  return 'neutral';
}

const priorityTone = (name: string | undefined): Tone =>
  name && /highest|blocker|critical/i.test(name)
    ? 'danger'
    : name && /high|major/i.test(name)
      ? 'warning'
      : 'neutral';

/**
 * Issue key of a branch name: `feature/SHOP-142-order-paging`, `shop-142_paging`, `SHOP-142` →
 * `SHOP-142` (the first part of a segment that looks like a key).
 */
export function branchIssueKey(branch: string | null | undefined): string | null {
  if (!branch) return null;
  for (const segment of branch.split('/')) {
    const match = /^([A-Za-z][A-Za-z0-9_]*-\d+)(?=$|[-_.])/.exec(segment);
    const key = match && parseJiraKey(match[1]);
    if (key) return key;
  }
  return null;
}

/** A key found in a line of text: UTF-16 columns, 0-based, `end` excluded. */
export interface KeyRange {
  key: string;
  start: number;
  end: number;
}

/**
 * Issue keys of a line (comments, strings, commit messages): uppercase project, dash, number,
 * not inside a word or a path (`file-1.txt`). Whether the issue exists is checked by the lookup.
 */
export function findKeyRanges(line: string): KeyRange[] {
  const out: KeyRange[] = [];
  for (const match of line.matchAll(/(?<![\w-])([A-Z][A-Z0-9_]+-\d+)(?![\w-]|\.\w)/g))
    out.push({ key: match[1], start: match.index, end: match.index + match[1].length });
  return out;
}

/** Issues by key: an issue, or `null` when it does not exist (cached as such). */
export type IssueLookup = (keys: readonly string[]) => Promise<Map<string, JiraIssue | null>>;

/**
 * Lookup of the issues named in the editor: the keys asked within `delay` ms go in one request
 * (`key in (…)` of the kit, by 100), results kept `ttl` ms (missing keys too: never asked again
 * for each hover). `fetch` is the engine call, passed in.
 */
export function createIssueLookup(
  fetch: (keys: string[]) => Promise<JiraIssue[]>,
  { delay = 120, ttl = 5 * 60_000, now = () => Date.now() } = {},
): IssueLookup {
  const cache = new Map<string, { at: number; issue: JiraIssue | null }>();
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
          for (const key of asked) cache.set(key, { at, issue: null });
          for (const issue of found) cache.set(issue.key, { at, issue });
        } catch {
          // Offline, token refused: nothing cached, asked again later.
        }
      });
      pending = current;
    }
    for (const key of keys) pending.keys.add(key);
    return pending.done;
  };

  return async (keys) => {
    const fresh = (key: string) => {
      const hit = cache.get(key);
      return hit && now() - hit.at < ttl ? hit : null;
    };
    const missing = [...new Set(keys)].filter((key) => !fresh(key));
    if (missing.length) await batch(missing);
    const out = new Map<string, JiraIssue | null>();
    for (const key of keys) {
      const hit = fresh(key);
      if (hit) out.set(key, hit.issue);
    }
    return out;
  };
}

/** Markdown of the hover of a key in the editor. */
export function issueHover(issue: JiraIssue, t: Translate): string {
  const parts = [`**[${issue.key}](${issue.url})** ${escapeMarkdown(issue.summary)}`];
  const facts = [
    issue.status?.name,
    issue.issueType?.name,
    issue.priority?.name,
    issue.assignee
      ? t('connectors.jira.assignedTo', { name: issue.assignee.name })
      : t('connectors.jira.unassigned'),
  ].filter(Boolean);
  parts.push(facts.join(' · '));
  if (issue.description) parts.push(escapeMarkdown(issue.description));
  return parts.join('\n\n');
}

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]<>#])/g, '\\$1');

export function issueItem(issue: JiraIssue, locale: string): ListItem {
  const badges: Badge[] = [];
  if (issue.status)
    badges.push({ text: issue.status.name, tone: statusTone(issue.status.category) });
  if (issue.priority && priorityTone(issue.priority.name) !== 'neutral')
    badges.push({ text: issue.priority.name, tone: priorityTone(issue.priority.name) });
  const updated = isoSeconds(issue.updated);
  return {
    id: issue.key,
    ref: issue.key,
    title: issue.summary,
    subtitle: [issue.issueType?.name, issue.assignee?.name].filter(Boolean).join(' · '),
    badges,
    meta: updated === null ? undefined : ago(updated, locale),
  };
}

/** Detail view: the issue, its whole description (when the kit gives it) and its comments. */
export function issueDetail(
  issue: JiraIssue,
  detail: JiraIssueDetail | null,
  t: Translate,
  locale: string,
): DetailView {
  const date = (value: string | null) => {
    const seconds = isoSeconds(value);
    return seconds === null ? '' : new Date(seconds * 1000).toLocaleString(locale);
  };
  const description = detail?.description ?? issue.description;
  return {
    ref: issue.key,
    title: issue.summary,
    url: issue.url,
    badges: issueItem(issue, locale).badges,
    fields: [
      { label: t('connectors.jira.fields.type'), value: issue.issueType?.name ?? '' },
      { label: t('connectors.jira.fields.priority'), value: issue.priority?.name ?? '' },
      {
        label: t('connectors.jira.fields.assignee'),
        value: issue.assignee?.name ?? t('connectors.jira.unassigned'),
      },
      { label: t('connectors.jira.fields.reporter'), value: issue.reporter?.name ?? '' },
      { label: t('connectors.jira.fields.labels'), value: issue.labels.join(', ') },
      { label: t('connectors.jira.fields.updated'), value: date(issue.updated) },
    ].filter((f) => f.value),
    sections: [
      {
        id: 'description',
        title: t('connectors.jira.description'),
        markdown: description ?? `_${t('connectors.jira.noDescription')}_`,
      },
      ...(detail?.comments ?? []).map((c) => ({
        id: c.id,
        caption: `${c.author} · ${date(c.created)}`,
        markdown: c.body,
      })),
    ],
  };
}

/** Name of a branch for an issue (copied, then created in Gitsune: ADR 0005). */
export function branchName(issue: Pick<JiraIssue, 'key' | 'summary' | 'issueType'>): string {
  const kind = /bug/i.test(issue.issueType?.name ?? '') ? 'fix' : 'feature';
  const slug = issue.summary
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-');
  return `${kind}/${issue.key}${slug ? `-${slug}` : ''}`;
}

/** Ready-made queries of the panel. */
export const JQL_PRESETS = {
  mine: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
  reported: 'reporter = currentUser() AND statusCategory != Done ORDER BY updated DESC',
  recent: 'issue in issueHistory() ORDER BY lastViewed DESC',
} as const;

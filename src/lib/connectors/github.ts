// GitHub logic of Baku (issue #49, ADR 0005), pure: the repository of a workspace from its
// remotes, list and detail views of issues, PRs (checks) and Actions runs, review threads placed
// on the workspace's files for the editor.
import { parseRepoRef } from '@bestiaire/connectors';
import type {
  CheckState,
  GitHubAccount,
  Issue,
  IssueDetail,
  PrThread,
  PullRequest,
  ReviewState,
  WorkflowJob,
  WorkflowRun,
} from '@bestiaire/connectors';
import type { Translate } from '../../i18n';
import type { RepoInfo } from './types';
import { ago, type Badge, type DetailView, type ListItem, type Tone } from './views';

export interface GitHubRepo {
  host: string;
  /** `owner/name`. */
  fullName: string;
}

/**
 * Host and `owner/name` of a remote address: `https://github.com/o/r(.git)`,
 * `git@github.com:o/r.git`, `ssh://git@host[:port]/o/r.git`; `null` for anything else.
 */
export function parseRemote(url: string): GitHubRepo | null {
  const text = url.trim();
  let host: string;
  let path: string;
  const scp = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(text);
  if (scp) {
    host = scp[1];
    path = scp[2];
  } else {
    try {
      const parsed = new URL(text);
      if (!['https:', 'http:', 'ssh:', 'git:'].includes(parsed.protocol)) return null;
      host = parsed.hostname;
      path = parsed.pathname.replace(/^\//, '');
    } catch {
      return null;
    }
  }
  const repo = parseRepoRef(path.replace(/\/$/, ''));
  return repo ? { host: host.toLowerCase(), fullName: `${repo.owner}/${repo.name}` } : null;
}

/** GitHub repository of a workspace: the first remote (`origin` first) on a configured host. */
export function workspaceRepo(
  info: RepoInfo | null,
  accounts: readonly Pick<GitHubAccount, 'host'>[],
): GitHubRepo | null {
  const hosts = new Set(accounts.map((a) => a.host.replace(/^https?:\/\//, '').toLowerCase()));
  hosts.add('github.com');
  for (const remote of info?.remotes ?? []) {
    const repo = parseRemote(remote.url);
    if (repo && hosts.has(repo.host)) return repo;
  }
  return null;
}

export function checkTone(state: CheckState | string | null | undefined): Tone {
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

const reviewTone = (state: ReviewState): Tone =>
  state === 'approved' ? 'success' : state === 'changes-requested' ? 'danger' : 'neutral';

export function issueItem(issue: Issue, locale: string): ListItem {
  const badges: Badge[] = issue.labels.slice(0, 3).map((l) => ({ text: l.name, tone: 'neutral' }));
  if (issue.state === 'closed') badges.unshift({ text: issue.state, tone: 'accent' });
  return {
    id: String(issue.number),
    ref: `#${issue.number}`,
    title: issue.title,
    subtitle: [issue.author?.login, issue.milestone].filter(Boolean).join(' · '),
    badges,
    meta: ago(issue.updatedAt, locale),
  };
}

export function issueDetail(detail: IssueDetail, t: Translate, locale: string): DetailView {
  const { issue } = detail;
  const date = (s: number) => new Date(s * 1000).toLocaleString(locale);
  return {
    ref: `#${issue.number}`,
    title: issue.title,
    url: issue.url,
    badges: issueItem(issue, locale).badges,
    fields: [
      { label: t('connectors.github.fields.author'), value: issue.author?.login ?? '' },
      {
        label: t('connectors.github.fields.assignees'),
        value: issue.assignees.map((a) => a.login).join(', '),
      },
      { label: t('connectors.github.fields.milestone'), value: issue.milestone ?? '' },
      {
        label: t('connectors.github.fields.linked'),
        value: detail.linkedPullRequests.map((p) => `#${p.number}`).join(', '),
      },
    ].filter((f) => f.value),
    sections: [
      { id: 'body', markdown: detail.body || `_${t('connectors.github.noBody')}_` },
      ...detail.comments.map((c) => ({
        id: c.id,
        caption: `${c.author?.login ?? ''} · ${date(c.createdAt)}`,
        markdown: c.body,
      })),
    ],
  };
}

export function pullItem(pr: PullRequest, t: Translate, locale: string): ListItem {
  const badges: Badge[] = [];
  if (pr.draft) badges.push({ text: t('connectors.github.draft'), tone: 'neutral' });
  if (pr.checks !== 'none')
    badges.push({
      text: t(`connectors.github.checks.${pr.checks}`),
      tone: checkTone(pr.checks),
      label: t('connectors.github.checksLabel', {
        state: t(`connectors.github.checks.${pr.checks}`),
      }),
    });
  if (pr.review !== 'none' && pr.review !== 'commented')
    badges.push({ text: t(`connectors.github.review.${pr.review}`), tone: reviewTone(pr.review) });
  return {
    id: String(pr.number),
    ref: `#${pr.number}`,
    title: pr.title,
    subtitle: `${pr.author} · ${pr.sourceBranch} → ${pr.targetBranch}`,
    badges,
    meta: ago(pr.updatedAt, locale),
  };
}

export function runItem(run: WorkflowRun, t: Translate, locale: string): ListItem {
  const state = run.conclusion ?? run.status;
  return {
    id: String(run.id),
    ref: `${run.name} #${run.runNumber}`,
    title: run.displayTitle,
    subtitle: [run.branch, run.event, run.actor].filter(Boolean).join(' · '),
    badges: [{ text: t(`connectors.github.run.${runState(state)}`), tone: checkTone(state) }],
    meta: ago(run.createdAt, locale),
  };
}

export function jobItem(job: WorkflowJob, t: Translate): ListItem {
  const state = job.conclusion ?? job.status;
  const seconds = job.startedAt && job.completedAt ? job.completedAt - job.startedAt : null;
  return {
    id: String(job.id),
    title: job.name,
    subtitle: job.labels.join(', '),
    badges: [{ text: t(`connectors.github.run.${runState(state)}`), tone: checkTone(state) }],
    meta:
      seconds === null
        ? undefined
        : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
  };
}

/** States of runs and jobs with a translation; others are `other`. */
const RUN_STATES = ['success', 'failure', 'cancelled', 'skipped', 'in_progress', 'queued'] as const;
export type RunState = (typeof RUN_STATES)[number] | 'other';
export const runState = (state: string): RunState =>
  (RUN_STATES as readonly string[]).includes(state) ? (state as RunState) : 'other';

/** Review threads of a PR by workspace file (`prefix`: the workspace in the repository). */
export function threadsByFile(
  threads: readonly PrThread[],
  prefix: string,
): Map<string, PrThread[]> {
  const out = new Map<string, PrThread[]>();
  const base = prefix ? `${prefix.replace(/\/$/, '')}/` : '';
  for (const thread of threads) {
    if (thread.outdated || thread.side !== 'right' || !thread.line) continue;
    if (base && !thread.path.startsWith(base)) continue;
    const path = thread.path.slice(base.length);
    out.set(path, [...(out.get(path) ?? []), thread]);
  }
  return out;
}

/** Markdown of a review thread, for the hover of its line in the editor. */
export function threadMarkdown(thread: PrThread, t: Translate, locale: string): string {
  const head = thread.resolved ? `_${t('connectors.github.resolved')}_\n\n` : '';
  return (
    head +
    thread.comments
      .map(
        (c) =>
          `**${c.author}** · ${new Date(c.createdAt * 1000).toLocaleString(locale)}\n\n${c.body}`,
      )
      .join('\n\n---\n\n')
  );
}

/** One line after the code of a thread: the first comment, shortened. */
export function threadSummary(thread: PrThread): string {
  const first = thread.comments[0];
  if (!first) return '';
  const text = first.body.replace(/\s+/g, ' ').trim();
  const short = text.length > 80 ? `${text.slice(0, 79)}…` : text;
  const more = thread.comments.length > 1 ? ` (+${thread.comments.length - 1})` : '';
  return `${first.author}: ${short}${more}`;
}

/**
 * Workspace path of a location printed by a CI job (`src/Api/X.cs`, or the runner's checkout
 * `/home/runner/work/shop/shop/src/Api/X.cs`), `null` when it is outside the workspace.
 */
export function ciPathToWorkspace(path: string, prefix: string): string | null {
  let relative = path.replace(/\\/g, '/');
  const checkout = /^(?:[A-Za-z]:)?\/.*?\/work\/[^/]+\/[^/]+\/(.+)$/.exec(relative);
  if (checkout) relative = checkout[1];
  else if (relative.startsWith('/') || /^[A-Za-z]:\//.test(relative)) return null;
  if (!prefix) return relative;
  const base = `${prefix.replace(/\/$/, '')}/`;
  return relative.startsWith(base) ? relative.slice(base.length) : null;
}

// Built-in plugin `baku.github` (issue #56, ADR 0005, first built as an integration in #49): the
// GitHub view of the workspace's repository (found from its remotes, or the `repository`
// setting): pull requests with their checks and reviews, issues (search, state), Actions runs
// and their jobs; the review threads of a pull request in the editor (comment threads: reply,
// resolve), a job's log in the plugin's output channel as decoded lines (levels, build
// locations made relative to the workspace). Everything goes through the private `github`
// service of the core (the kit's connector, accounts of the `accounts` setting with their
// tokens in the plugin's keychain). Bundled by `npm run plugins:build`.
import { definePlugin } from '@baku/plugin-api';
import type {
  Baku,
  CommentThread,
  ItemDetail,
  OutputLine,
  ViewData,
  ViewItem,
  ViewQuery,
} from '@baku/plugin-api';
import { parseGitHubReference, parseGitRemote } from '@bestiaire/connectors';
import type {
  Issue,
  IssueDetail,
  IssueList,
  IssueTitle,
  PrDetail,
  PrThread,
  PullRequest,
  RunList,
  WorkflowJob,
  WorkflowRun,
} from '@bestiaire/connectors';
import {
  ago,
  checkTone,
  createLookup,
  dateText,
  escapeMarkdown,
  fieldsTable,
  listSetting,
  service,
} from '../shared';

type T = Baku['l10n']['t'];

interface Account {
  id: string;
  name?: string;
  server?: string;
}

/** `owner/name` of the workspace: the setting, else the first remote on a configured host. */
export function workspaceRepo(
  setting: string | undefined,
  remotes: readonly { name: string; url: string }[],
  accounts: readonly Account[],
): string | null {
  if (setting && /^[\w.-]+\/[\w.-]+$/.test(setting.trim())) return setting.trim();
  const hosts = new Set(['github.com']);
  for (const account of accounts)
    if (account.server)
      try {
        hosts.add(new URL(account.server).host.toLowerCase());
      } catch {
        // Not an address: ignored.
      }
  const sorted = [...remotes].sort(
    (a, b) => Number(b.name === 'origin') - Number(a.name === 'origin'),
  );
  for (const remote of sorted) {
    const parsed = parseGitRemote(remote.url);
    if (parsed && hosts.has(parsed.host)) return `${parsed.owner}/${parsed.name}`;
  }
  return null;
}

/** States of runs and jobs with a translation; others are `other`. */
const RUN_STATES = ['success', 'failure', 'cancelled', 'skipped', 'in_progress', 'queued'];
const runState = (state: string) => (RUN_STATES.includes(state) ? state : 'other');

export function pullItem(pr: PullRequest, t: T, language: string): ViewItem {
  const review = pr.review !== 'none' && pr.review !== 'commented' ? t(`review.${pr.review}`) : '';
  return {
    id: `pr:${pr.number}`,
    label: `#${pr.number}  ${pr.title}`,
    description: [
      pr.draft ? t('draft') : '',
      review,
      `${pr.author} · ${pr.sourceBranch} → ${pr.targetBranch}`,
      ago(pr.updatedAt, language),
    ]
      .filter(Boolean)
      .join(' · '),
    icon: 'git-pull-request',
    badge:
      pr.checks !== 'none'
        ? { text: t(`checks.${pr.checks}`), tone: checkTone(pr.checks) }
        : undefined,
    url: pr.url,
    detail: true,
  };
}

export function issueItem(issue: Issue, language: string): ViewItem {
  return {
    id: `issue:${issue.number}`,
    label: `#${issue.number}  ${issue.title}`,
    description: [
      issue.labels.map((l) => l.name).join(', '),
      issue.author?.login,
      ago(issue.updatedAt, language),
    ]
      .filter(Boolean)
      .join(' · '),
    icon: 'issue',
    badge: issue.state === 'closed' ? { text: issue.state, tone: 'neutral' } : undefined,
    url: issue.url,
    detail: true,
  };
}

export function runItem(run: WorkflowRun, t: T, language: string): ViewItem {
  const state = run.conclusion ?? run.status;
  return {
    id: `run:${run.id}`,
    label: `${run.name} #${run.runNumber}  ${run.displayTitle}`,
    description: [run.branch, run.event, run.actor, ago(run.createdAt, language)]
      .filter(Boolean)
      .join(' · '),
    icon: 'play',
    badge: { text: t(`run.${runState(state)}`), tone: checkTone(state) },
    url: run.url,
    children: true,
  };
}

export function jobItem(job: WorkflowJob, t: T): ViewItem {
  const state = job.conclusion ?? job.status;
  const seconds = job.startedAt && job.completedAt ? job.completedAt - job.startedAt : null;
  return {
    id: `job:${job.runId}:${job.id}`,
    label: job.name,
    description: [
      job.labels.join(', '),
      seconds === null
        ? ''
        : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    ]
      .filter(Boolean)
      .join(' · '),
    icon: 'file',
    badge: { text: t(`run.${runState(state)}`), tone: checkTone(state) },
    url: job.url,
    detail: true,
    actions: [{ id: 'log', title: t('showLog'), icon: 'file' }],
  };
}

/** Review threads of a PR on the workspace's files (`prefix`: the workspace in the repository). */
export function editorThreads(threads: readonly PrThread[], prefix: string): CommentThread[] {
  const base = prefix ? `${prefix.replace(/\/$/, '')}/` : '';
  const out: CommentThread[] = [];
  for (const thread of threads) {
    if (thread.outdated || thread.side !== 'right' || !thread.line) continue;
    if (base && !thread.path.startsWith(base)) continue;
    out.push({
      id: thread.id,
      path: thread.path.slice(base.length),
      line: thread.startLine ?? thread.line,
      endLine: thread.line,
      resolved: thread.resolved,
      canReply: thread.canReply,
      canResolve: thread.canResolve,
      comments: thread.comments.map((c) => ({
        id: c.id,
        author: c.author,
        bodyMarkdown: c.body,
        date: new Date(c.createdAt * 1000).toISOString(),
      })),
    });
  }
  return out;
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

/** Lines of a decoded job log for the output channel (locations made workspace-relative). */
export function logLines(entries: OutputLine[], prefix: string): OutputLine[] {
  return entries.map((entry) => {
    const { file, ...rest } = entry;
    if (!file) return rest;
    const path = ciPathToWorkspace(file, prefix);
    return path ? { ...rest, file: path } : rest;
  });
}

function pullMarkdown(pr: PrDetail, list: PullRequest | undefined, t: T, language: string) {
  const checks = list?.checkRuns ?? [];
  const parts = [
    `### [#${pr.number}](${pr.url}) ${escapeMarkdown(pr.title)}`,
    [
      pr.draft ? t('draft') : '',
      list && list.checks !== 'none' ? t(`checks.${list.checks}`) : '',
      pr.review !== 'none' ? t(`review.${pr.review}`) : '',
    ]
      .filter(Boolean)
      .map((s) => `**${s}**`)
      .join(' · '),
    fieldsTable([
      [t('field.author'), pr.author],
      [t('field.branch'), `${pr.sourceBranch} → ${pr.targetBranch}`],
      [
        t('field.changes'),
        list?.additions !== null && list?.additions !== undefined
          ? `+${list.additions} −${list.deletions ?? 0}`
          : '',
      ],
    ]),
    pr.body || `_${t('noBody')}_`,
  ];
  if (checks.length) {
    parts.push(`#### ${t('checksTitle')}`);
    parts.push(
      checks
        .map(
          (c) =>
            `- **${t(`checks.${c.state === 'none' ? 'neutral' : c.state}`)}** ${escapeMarkdown(c.name)}`,
        )
        .join('\n'),
    );
  }
  const events = pr.events.filter((e) => e.body.trim());
  if (events.length) {
    parts.push(`#### ${t('conversation')}`);
    parts.push(
      events
        .map(
          (e) =>
            `**${escapeMarkdown(e.author)}** · ${dateText(e.createdAt, language)}\n\n${e.body}`,
        )
        .join('\n\n---\n\n'),
    );
  }
  return parts.filter(Boolean).join('\n\n');
}

function issueMarkdown(detail: IssueDetail, t: T, language: string) {
  const { issue } = detail;
  const parts = [
    `### [#${issue.number}](${issue.url}) ${escapeMarkdown(issue.title)}`,
    fieldsTable([
      [t('field.author'), issue.author?.login ?? ''],
      [t('field.assignees'), issue.assignees.map((a) => a.login).join(', ')],
      [t('field.milestone'), issue.milestone ?? ''],
      [t('field.linked'), detail.linkedPullRequests.map((p) => `#${p.number}`).join(', ')],
    ]),
    detail.body || `_${t('noBody')}_`,
  ];
  if (detail.comments.length) {
    parts.push(`#### ${t('comments', { count: detail.comments.length })}`);
    parts.push(
      detail.comments
        .map(
          (c) =>
            `**${escapeMarkdown(c.author?.login ?? '?')}** · ${dateText(c.createdAt, language)}\n\n${c.body}`,
        )
        .join('\n\n---\n\n'),
    );
  }
  return parts.filter(Boolean).join('\n\n');
}

/**
 * Repository and number of a reference typed in a text (`#12`, `owner/repo#12`, issue #74);
 * `null` when it is not one. `repo`: the workspace's when the reference names none.
 */
export function referenceOf(
  match: string,
  current: string | null,
): { repo: string; number: number } | null {
  const ref = parseGitHubReference(match);
  if (!ref || (ref.kind !== 'issue' && ref.kind !== 'pullRequest')) return null;
  const repo = ref.repo ? `${ref.repo.owner}/${ref.repo.name}` : current;
  return repo ? { repo, number: ref.number } : null;
}

/** Hover of a reference: title, issue or pull request, and its state. */
export function referenceHover(title: IssueTitle, repo: string, t: T): string {
  const kind = title.pullRequest ? t('ref.pull') : t('ref.issue');
  return `**[${escapeMarkdown(repo)}#${title.number}](${title.url})** ${escapeMarkdown(title.title)}\n\n${kind} · ${t(`ref.${title.state}`)}`;
}

export function activate(baku: Baku) {
  const { t } = baku.l10n;
  const language = baku.l10n.language;
  const github = service(baku, 'github');
  const accounts = () => listSetting<Account>(baku, 'accounts');
  let pulls: PullRequest[] = [];
  const urls = new Map<string, string>();
  /** The PR whose review threads are shown in the editor. */
  let shown: { number: number; repo: string; prefix: string } | null = null;

  async function context() {
    const workspace = await baku.workspace.current().catch(() => null);
    const repository = workspace?.repository;
    const repo = workspaceRepo(
      baku.settings.get<string>('repository'),
      repository?.remotes ?? [],
      accounts(),
    );
    return { repo, prefix: repository?.prefix ?? '' };
  }

  baku.settings.onChange(() => baku.views.refresh('github'));

  async function view(query: ViewQuery): Promise<ViewData> {
    if (!accounts().length) return { kind: 'tree', items: [], message: t('noAccount') };
    const { repo } = await context();
    if (!repo) return { kind: 'tree', items: [], message: t('noRepo') };
    const tab = query.choices.tab ?? 'pulls';
    const choices = [
      {
        id: 'tab',
        title: t('tab'),
        value: tab,
        options: [
          { value: 'pulls', title: t('tabs.pulls') },
          { value: 'issues', title: t('tabs.issues') },
          { value: 'actions', title: t('tabs.actions') },
        ],
      },
    ];
    let items: ViewItem[];
    let search: { placeholder: string } | undefined;
    if (tab === 'issues') {
      const state = query.choices.state ?? 'open';
      choices.push({
        id: 'state',
        title: t('state'),
        value: state,
        options: ['open', 'closed', 'all'].map((s) => ({ value: s, title: t(`states.${s}`) })),
      });
      search = { placeholder: t('searchIssues') };
      const list = await github<IssueList>('issues', {
        repo,
        state,
        search: query.search.trim() || undefined,
      });
      items = list.items.map((issue) => issueItem(issue, language));
      for (const issue of list.items) urls.set(`issue:${issue.number}`, issue.url);
    } else if (tab === 'actions') {
      const runs = await github<RunList>('workflow_runs', { repo, limit: 30 });
      items = runs.items.map((run) => runItem(run, t, language));
    } else {
      pulls = await github<PullRequest[]>('pull_requests', { repo });
      items = pulls.map((pr) => pullItem(pr, t, language));
      for (const pr of pulls) urls.set(`pr:${pr.number}`, pr.url);
    }
    return {
      kind: 'tree',
      items,
      toolbar: { choices, search },
      message: items.length ? undefined : t('none', { repo }),
    };
  }

  async function children(parent: string): Promise<ViewData> {
    const { repo } = await context();
    const runId = Number(parent.slice(4));
    const jobs = repo ? await github<WorkflowJob[]>('run_jobs', { repo, runId }) : [];
    for (const job of jobs) urls.set(`job:${job.runId}:${job.id}`, job.url);
    return { kind: 'tree', items: jobs.map((job) => jobItem(job, t)) };
  }

  async function detail(item: string): Promise<ItemDetail | null> {
    const { repo } = await context();
    if (!repo) return null;
    const [kind, first, second] = item.split(':');
    if (kind === 'pr') {
      const number = Number(first);
      const pr = await github<PrDetail>('pull_request', { repo, number });
      const count = editorThreads(pr.threads, (await context()).prefix).length;
      const showing = shown?.number === number;
      return {
        markdown: pullMarkdown(
          pr,
          pulls.find((p) => p.number === number),
          t,
          language,
        ),
        actions: [
          ...(count || showing
            ? [
                showing
                  ? { id: 'hideThreads', title: t('hideThreads'), icon: 'comment' as const }
                  : {
                      id: 'showThreads',
                      title: t(count === 1 ? 'showThreads.one' : 'showThreads.other', { count }),
                      icon: 'comment' as const,
                    },
              ]
            : []),
          { id: 'comment', title: t('comment'), icon: 'comment' as const },
          { id: 'open', title: t('openOnGitHub'), icon: 'link' as const },
        ],
      };
    }
    if (kind === 'issue') {
      const d = await github<IssueDetail>('issue', { repo, number: Number(first) });
      return {
        markdown: issueMarkdown(d, t, language),
        actions: [
          { id: 'comment', title: t('comment'), icon: 'comment' },
          { id: 'open', title: t('openOnGitHub'), icon: 'link' },
        ],
      };
    }
    if (kind === 'job') {
      const jobs = await github<WorkflowJob[]>('run_jobs', { repo, runId: Number(first) });
      const job = jobs.find((j) => j.id === Number(second));
      if (!job) return null;
      const steps = job.steps
        .map(
          (s) =>
            `${s.number}. ${escapeMarkdown(s.name)} · **${t(`run.${runState(s.conclusion ?? s.status)}`)}**`,
        )
        .join('\n');
      return {
        markdown: `### ${escapeMarkdown(job.name)}\n\n${steps}`,
        actions: [
          { id: 'log', title: t('showLog'), icon: 'file' },
          { id: 'open', title: t('openOnGitHub'), icon: 'link' },
        ],
      };
    }
    return null;
  }

  async function showThreads(number: number) {
    const { repo, prefix } = await context();
    if (!repo) return;
    const pr = await github<PrDetail>('pull_request', { repo, number });
    shown = { number, repo, prefix };
    baku.editor.setCommentThreads(editorThreads(pr.threads, prefix));
  }

  async function showLog(runId: number, jobId: number) {
    const { repo, prefix } = await context();
    if (!repo) return;
    const log = await github<{ entries: OutputLine[]; truncated: boolean }>('job_entries', {
      repo,
      jobId,
      runId,
    });
    baku.output.clear('actions');
    if (log.truncated) baku.output.append(t('logTruncated'), 'actions');
    baku.output.append(logLines(log.entries, prefix), 'actions');
    baku.output.show('actions');
  }

  async function comment(item: string) {
    const { repo } = await context();
    const [kind, number] = item.split(':');
    if (!repo) return;
    const body = await baku.window.input({
      title: t('commentTitle', { number }),
      placeholder: t('commentHint'),
      multiline: true,
      confirmLabel: t('send'),
    });
    if (!body?.trim()) return;
    await github(kind === 'pr' ? 'comment_pull_request' : 'comment_issue', {
      repo,
      number: Number(number),
      body,
    });
    baku.views.refresh('github');
  }

  baku.views.register('github', {
    data: (parent, _token, query) => (parent ? children(parent) : view(query)),
    detail: (item) => detail(item),
    async action(item, action) {
      const [kind, first, second] = item.split(':');
      switch (action) {
        case 'showThreads':
          await showThreads(Number(first));
          return baku.views.refresh('github');
        case 'hideThreads':
          shown = null;
          baku.editor.setCommentThreads([]);
          return baku.views.refresh('github');
        case 'comment':
          return comment(item);
        case 'log':
          if (kind === 'job') return showLog(Number(first), Number(second));
          return;
        case 'open': {
          const url = urls.get(item);
          if (url) await baku.window.openUrl(url);
          return;
        }
      }
    },
  });

  // Review threads in the editor: a reply or a resolution is sent, then the threads read again.
  baku.editor.onReply(async (thread, text) => {
    await github('reply_thread', { threadId: thread, body: text });
    if (shown) await showThreads(shown.number);
  });
  baku.editor.onResolve(async (thread, resolved) => {
    await github('resolve_thread', { threadId: thread, resolved });
    if (shown) await showThreads(shown.number);
  });

  // References `#12` and `owner/repo#12` in the editor, the Output and the preview (issue #74):
  // their titles in one request per repository (`issue_titles`), cached; only those that exist
  // are links, opened on GitHub.
  const titles = createLookup<IssueTitle & { ref: string }>(
    async (refs) => {
      const byRepo = new Map<string, number[]>();
      for (const ref of refs) {
        const [repo, number] = ref.split('#');
        byRepo.set(repo, [...(byRepo.get(repo) ?? []), Number(number)]);
      }
      const found = await Promise.all(
        [...byRepo].map(([repo, numbers]) =>
          github<IssueTitle[]>('issue_titles', { repo, numbers })
            .then((list) => list.map((title) => ({ ...title, ref: `${repo}#${title.number}` })))
            .catch(() => []),
        ),
      );
      return found.flat();
    },
    (title) => title.ref,
  );
  const refKey = async (match: string) => {
    if (!accounts().length) return null;
    const found = referenceOf(match, (await context()).repo);
    return found ? `${found.repo}#${found.number}` : null;
  };
  baku.editor.onVerify('issueRef', async (matches) => {
    const keys = new Map<string, string>();
    for (const match of matches) {
      const key = await refKey(match);
      if (key) keys.set(match, key);
    }
    if (!keys.size) return [];
    const found = await titles([...new Set(keys.values())]);
    return matches.filter((m) => keys.has(m) && found.get(keys.get(m)!));
  });
  baku.editor.onHover('issueRef', async (match) => {
    const key = await refKey(match);
    const title = key ? (await titles([key])).get(key) : null;
    return title ? referenceHover(title, key!.split('#')[0], t) : null;
  });
  baku.editor.onLink('issueRef', async (match) => {
    const key = await refKey(match);
    const title = key ? (await titles([key])).get(key) : null;
    return title ? { url: title.url } : null;
  });

  baku.commands.register('hideThreads', () => {
    shown = null;
    baku.editor.setCommentThreads([]);
  });
  baku.commands.register('newIssue', async () => {
    const { repo } = await context();
    if (!repo) return baku.window.showMessage('warning', t('noRepo'));
    const title = await baku.window.input({
      title: t('newIssueTitle', { repo }),
      prompt: t('issueTitle'),
    });
    if (!title?.trim()) return;
    const body = await baku.window.input({
      title: t('newIssueTitle', { repo }),
      prompt: t('issueBody'),
      multiline: true,
      confirmLabel: t('create'),
    });
    if (body === null) return;
    const created = await github<Issue>('create_issue', { repo, title: title.trim(), body });
    await baku.window.showMessage('success', t('created', { number: created.number }));
    baku.views.reveal('github', `issue:${created.number}`);
    baku.views.refresh('github');
  });
  baku.commands.register('test', async () => {
    const check = await github<{ login: string; missingScopes?: string[] }>('test');
    await baku.window.showMessage(
      'success',
      t('signedInAs', { user: check.login }),
      check.missingScopes?.length
        ? t('missingScopes', { scopes: check.missingScopes.join(', ') })
        : undefined,
    );
  });
}

export default definePlugin({ activate });

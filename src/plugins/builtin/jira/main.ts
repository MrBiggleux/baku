// Built-in plugin `baku.jira` (issue #56, first built as an integration in #49): the Issues view
// (my open issues, a search, a JQL query, the saved filters; the issue of the branch first), the
// detail of an issue with its description and comments, and its writes (change the status,
// comment, assign); issue keys of the editor linked and hovered (`editorPatterns`, one batched
// and cached lookup). Everything goes through the private `jira` service of the core (the kit's
// connector, with the sites of the `sites` setting and their tokens in the plugin's keychain).
// The AI panel gets issues as context (`aiContext`, issue #64) and can post a review on one.
// Bundled by `npm run plugins:build` into src-tauri/resources/plugins/jira/main.js.
import { definePlugin } from '@baku/plugin-api';
import type {
  AiContextItem,
  Baku,
  ItemDetail,
  Tone,
  ViewData,
  ViewItem,
  ViewQuery,
} from '@baku/plugin-api';
import { branchJiraKey, MY_ISSUES_JQL } from '@bestiaire/connectors';
import type {
  JiraComment,
  JiraFilter,
  JiraIssue,
  JiraIssueDetail,
  JiraIssueList,
  JiraTestResult,
  JiraUser,
} from '@bestiaire/connectors';
import {
  ago,
  codeOf,
  createLookup,
  dateText,
  escapeMarkdown,
  fieldsTable,
  isoSeconds,
  listSetting,
  service,
} from '../shared';

type T = Baku['l10n']['t'];

/** Colour of a status category (`new`, `indeterminate`, `done`). */
export function statusTone(category: string | undefined): Tone {
  if (category === 'done') return 'success';
  if (category === 'indeterminate') return 'info';
  return 'neutral';
}

/** Name of a branch for an issue (created in Gitsune, or copied without it: ADR 0005). */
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

/** Item of the Issues view (id: the key; the branch's issue: `branch:<key>`). */
export function issueItem(issue: JiraIssue, language: string, id = issue.key): ViewItem {
  const updated = isoSeconds(issue.updated);
  return {
    id,
    label: `${issue.key}  ${issue.summary}`,
    description: [
      issue.issueType?.name,
      issue.priority?.name,
      issue.assignee?.name,
      updated === null ? '' : ago(updated, language),
    ]
      .filter(Boolean)
      .join(' · '),
    tooltip: issue.summary,
    icon: 'issue',
    badge: issue.status
      ? { text: issue.status.name, tone: statusTone(issue.status.category) }
      : undefined,
    url: issue.url,
    detail: true,
  };
}

/** Markdown of the hover of a key in the editor. */
export function issueHover(issue: JiraIssue, t: T): string {
  const facts = [
    issue.status?.name,
    issue.issueType?.name,
    issue.priority?.name,
    issue.assignee ? t('assignedTo', { name: issue.assignee.name }) : t('unassigned'),
  ].filter(Boolean);
  const parts = [
    `**[${issue.key}](${issue.url})** ${escapeMarkdown(issue.summary)}`,
    facts.join(' · '),
  ];
  if (issue.description) parts.push(escapeMarkdown(issue.description));
  return parts.join('\n\n');
}

const commentMarkdown = (c: JiraComment, language: string) =>
  `**${escapeMarkdown(c.author?.name ?? '?')}** · ${dateText(isoSeconds(c.created), language)}\n\n${c.body}`;

/** Detail of an issue: fields, whole description, comments (newest last). */
export function detailMarkdown(detail: JiraIssueDetail, t: T, language: string): string {
  const { issue } = detail;
  const status = issue.status ? `**${escapeMarkdown(issue.status.name)}**` : '';
  const parts = [
    `### [${issue.key}](${issue.url}) ${escapeMarkdown(issue.summary)}`,
    [status, issue.issueType?.name, issue.priority?.name].filter(Boolean).join(' · '),
    fieldsTable([
      [t('field.assignee'), issue.assignee?.name ?? t('unassigned')],
      [t('field.reporter'), issue.reporter?.name ?? ''],
      [t('field.labels'), issue.labels.join(', ')],
      [t('field.updated'), dateText(isoSeconds(issue.updated), language)],
    ]),
    `#### ${t('description')}`,
    detail.description ?? issue.description ?? `_${t('noDescription')}_`,
  ];
  const page = detail.comments;
  if (page.comments.length) {
    parts.push(`#### ${t('comments', { count: page.total })}`);
    parts.push(page.comments.map((c) => commentMarkdown(c, language)).join('\n\n---\n\n'));
    if (page.total > page.comments.length)
      parts.push(`_${t('moreComments', { count: page.total - page.comments.length })}_`);
  }
  return parts.filter(Boolean).join('\n\n');
}

/** An issue key typed in a search (`SHOP-142`, any case). */
const ISSUE_KEY = /^[a-z][a-z0-9_]*-\d+$/i;

/** An issue offered to the AI panel (its id: the key). */
export function contextIssue(issue: JiraIssue): AiContextItem {
  return {
    id: issue.key,
    title: `${issue.key} ${issue.summary}`,
    description: [issue.status?.name, issue.issueType?.name, issue.assignee?.name]
      .filter(Boolean)
      .join(' · '),
    icon: 'issue',
    url: issue.url,
  };
}

interface Site {
  id: string;
  name?: string;
  baseUrl?: string;
}

const keyOf = (item: string) => item.replace(/^branch:/, '');

export function activate(baku: Baku) {
  const { t } = baku.l10n;
  const language = baku.l10n.language;
  const jira = service(baku, 'jira');
  const sites = () => listSetting<Site>(baku, 'sites').filter((s) => s.baseUrl);
  let filters: JiraFilter[] | null = null;
  /** Issues seen last (the list, the details): used by the actions. */
  const known = new Map<string, JiraIssue>();
  const remember = (issues: JiraIssue[]) => {
    for (const issue of issues) known.set(issue.key, issue);
    return issues;
  };
  const lookup = createLookup<JiraIssue>(
    (keys) => jira<JiraIssue[]>('get_issues', { keys }).then(remember),
    (issue) => issue.key,
  );

  baku.settings.onChange(() => {
    filters = null;
    lookup.clear();
    baku.views.refresh('issues');
  });

  const siteOf = (query: ViewQuery) => query.choices.site || undefined;

  async function list(query: ViewQuery): Promise<{ issues: JiraIssue[]; truncated: boolean }> {
    const siteId = siteOf(query);
    const mode = query.choices.mode ?? 'mine';
    const text = query.search.trim();
    if (mode === 'search' && text) {
      const issues = await jira<JiraIssue[]>('search', { query: text, limit: 50, siteId });
      return { issues, truncated: false };
    }
    if (mode === 'jql' && text) return jira<JiraIssueList>('query', { jql: text, siteId });
    if (mode.startsWith('filter:'))
      return jira<JiraIssueList>('query', { filterId: mode.slice(7), siteId });
    return jira<JiraIssueList>('my_issues', { siteId });
  }

  async function issuesView(query: ViewQuery): Promise<ViewData> {
    const configured = sites();
    if (!configured.length) return { kind: 'tree', items: [], message: t('noSite') };
    filters ??= await jira<JiraFilter[]>('filters', { siteId: siteOf(query) }).catch(() => []);
    const mode = query.choices.mode ?? 'mine';
    const choices = [
      {
        id: 'mode',
        title: t('mode'),
        value: mode,
        options: [
          { value: 'mine', title: t('modes.mine') },
          { value: 'search', title: t('modes.search') },
          { value: 'jql', title: t('modes.jql') },
          ...filters.map((f) => ({
            value: `filter:${f.id}`,
            title: t('modes.filter', { name: f.name }),
          })),
        ],
      },
    ];
    if (configured.length > 1)
      choices.push({
        id: 'site',
        title: t('site'),
        value: query.choices.site ?? configured[0].id,
        options: configured.map((s) => ({ value: s.id, title: s.name || s.baseUrl || s.id })),
      });
    const toolbar = {
      choices,
      search:
        mode === 'search'
          ? { placeholder: t('searchHint') }
          : mode === 'jql'
            ? { placeholder: t('jqlHint'), value: MY_ISSUES_JQL }
            : undefined,
    };
    const items: ViewItem[] = [];
    // The issue of the branch first (`feature/SHOP-142-…`), when it exists.
    const workspace = await baku.workspace.current().catch(() => null);
    const branch = workspace?.repository?.branch ?? null;
    const branchKey = branchJiraKey(branch);
    const { issues, truncated } = await list(query);
    remember(issues);
    if (branchKey) {
      const issue = known.get(branchKey) ?? (await lookup([branchKey])).get(branchKey);
      if (issue)
        items.push({
          ...issueItem(issue, language, `branch:${issue.key}`),
          label: t('branch', { branch: branch ?? '', key: issue.key }),
          description: undefined,
          badge: undefined,
          icon: 'git-branch',
        });
    }
    items.push(...issues.map((issue) => issueItem(issue, language)));
    return {
      kind: 'tree',
      items,
      toolbar,
      message: truncated ? t('truncated') : issues.length ? undefined : t('none'),
    };
  }

  async function detail(item: string): Promise<ItemDetail> {
    const key = keyOf(item);
    const d = await jira<JiraIssueDetail>('issue_detail', { key, limit: 20 });
    known.set(key, d.issue);
    transitions.set(key, d.transitions);
    const actions = [
      ...(d.transitions.length
        ? [{ id: 'transition', title: t('transition'), icon: 'refresh' as const }]
        : []),
      { id: 'assign', title: t('assign'), icon: 'user' as const },
      { id: 'comment', title: t('comment'), icon: 'comment' as const },
      // Created in Gitsune when it is installed (API 1.3, issue #75), else the name copied.
      {
        id: 'branch',
        title: t((await baku.git.gitsune()) ? 'createBranch' : 'copyBranch'),
        icon: 'git-branch' as const,
      },
      { id: 'open', title: t('openInJira'), icon: 'link' as const },
    ];
    return { markdown: detailMarkdown(d, t, language), actions };
  }

  const transitions = new Map<string, JiraIssueDetail['transitions']>();

  /** Opens the issue in Jira (the browser), after asking. */
  async function offerJira(key: string, message: string) {
    const issue = known.get(key);
    if (!issue) return;
    if (await baku.window.confirm(t('fieldsTitle', { key }), message, t('openInJira')))
      await baku.window.openUrl(issue.url);
  }

  async function transition(key: string) {
    const offered =
      transitions.get(key) ?? (await jira<JiraIssueDetail['transitions']>('transitions', { key }));
    const chosen = await baku.window.pick(
      offered.map((tr) => ({
        id: tr.id,
        label: tr.name,
        description: tr.to ? `→ ${tr.to.name}` : undefined,
      })),
      { title: t('transitionTitle', { key }) },
    );
    const picked = offered.find((tr) => tr.id === chosen);
    if (!picked) return;
    // Fields the kit does not fill: the screen of Jira is needed.
    if (picked.requiredFields.length) {
      const names = picked.requiredFields.map((f) => f.name).join(', ');
      return offerJira(key, t('fieldsMessage', { fields: names }));
    }
    try {
      await jira('transition', { key, transitionId: picked.id });
    } catch (e) {
      const error = codeOf(e);
      if (error?.code === 'invalidInput' && error.subject === 'fields')
        return offerJira(key, t('fieldsMessage', { fields: error.detail ?? '' }));
      throw e;
    }
    await baku.window.showMessage(
      'success',
      t('moved', { key, status: picked.to?.name ?? picked.name }),
    );
    lookup.clear();
    baku.views.refresh('issues');
  }

  async function assign(key: string) {
    const users = await jira<JiraUser[]>('assignable_users', { key, query: '', limit: 50 });
    const chosen = await baku.window.pick(
      [
        { id: '\u0000', label: t('unassigned') },
        ...users.map((u) => ({ id: u.accountId, label: u.name })),
      ],
      { title: t('assignTitle', { key }), placeholder: t('assignHint') },
    );
    if (chosen === null) return;
    await jira('assign', { key, accountId: chosen === '\u0000' ? null : chosen });
    lookup.clear();
    baku.views.refresh('issues');
  }

  async function comment(key: string) {
    const body = await baku.window.input({
      title: t('commentTitle', { key }),
      placeholder: t('commentHint'),
      multiline: true,
      confirmLabel: t('send'),
    });
    if (!body?.trim()) return;
    await jira('comment', { key, body });
    baku.views.refresh('issues');
  }

  baku.views.register('issues', {
    data: (_parent, _token, query) => issuesView(query),
    detail: (item) => detail(item),
    async action(item, action) {
      const key = keyOf(item);
      switch (action) {
        case 'transition':
          return transition(key);
        case 'assign':
          return assign(key);
        case 'comment':
          return comment(key);
        case 'branch': {
          const issue = known.get(key);
          // Gitsune confirms the creation; without it, Baku copies the name and says so.
          if (issue) await baku.git.createBranch(branchName(issue));
          return;
        }
        case 'open': {
          const issue = known.get(key);
          if (issue) await baku.window.openUrl(issue.url);
          return;
        }
      }
    },
  });

  // Issue keys of the editor: only those that exist are links (one batched lookup per
  // document), their hover a card; a click shows the issue in the Issues view.
  baku.editor.onVerify('issueKey', async (matches) => {
    if (!sites().length) return [];
    const found = await lookup(matches);
    return matches.filter((key) => found.get(key));
  });
  baku.editor.onHover('issueKey', async (match) => {
    const issue = (await lookup([match])).get(match);
    return issue ? issueHover(issue, t) : null;
  });
  baku.editor.onLink('issueKey', (match) => ({ command: 'openIssue', args: match }));

  // Issues for the AI panel (API 1.2, issue #64): the branch's issue and mine when the search
  // is empty, a key, a JQL query (`jql: …`) or a text search; the detail of the picked issue in
  // Markdown, and a comment on it (a spec coverage review), through the `jira` service.
  baku.aiContext.register('issues', {
    async search(query) {
      if (!sites().length) return [];
      const text = query.trim();
      let issues: JiraIssue[];
      if (!text) {
        const workspace = await baku.workspace.current().catch(() => null);
        const branchKey = branchJiraKey(workspace?.repository?.branch ?? null);
        const mine = (await jira<JiraIssueList>('my_issues', {})).issues;
        const branch = branchKey
          ? (known.get(branchKey) ?? (await lookup([branchKey])).get(branchKey))
          : null;
        issues = branch ? [branch, ...mine.filter((i) => i.key !== branch.key)] : mine;
      } else if (ISSUE_KEY.test(text)) {
        const found = (await lookup([text.toUpperCase()])).get(text.toUpperCase());
        issues = found ? [found] : [];
      } else if (/^jql:/i.test(text)) {
        issues = (await jira<JiraIssueList>('query', { jql: text.slice(4).trim() })).issues;
      } else issues = await jira<JiraIssue[]>('search', { query: text, limit: 25 });
      return remember(issues).slice(0, 25).map(contextIssue);
    },
    async fetch(key) {
      const d = await jira<JiraIssueDetail>('issue_detail', { key, limit: 20 });
      known.set(key, d.issue);
      return {
        title: `${d.issue.key} ${d.issue.summary}`,
        markdown: detailMarkdown(d, t, language),
        url: d.issue.url,
      };
    },
    async comment(key, markdown) {
      const done = await jira<JiraComment>('comment', { key, body: markdown });
      baku.views.refresh('issues');
      return { url: done.url };
    },
  });

  baku.commands.register('openIssue', async (args) => {
    const key =
      typeof args === 'string'
        ? args
        : await baku.window.input({ title: t('openIssueTitle'), placeholder: 'SHOP-142' });
    if (key?.trim()) baku.views.reveal('issues', key.trim().toUpperCase());
  });
  baku.commands.register('test', async () => {
    const result = await jira<JiraTestResult>('test');
    await baku.window.showMessage(
      'success',
      t('reachable', { server: result.serverTitle ?? '' }),
      result.user ? t('signedInAs', { user: result.user }) : undefined,
    );
  });
}

export default definePlugin({ activate });

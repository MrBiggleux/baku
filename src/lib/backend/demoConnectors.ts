/*
 * Demo engine: the core services of the built-in connector plugins (issue #56, first built as
 * integrations in #49), `jira`, `confluence`, `github` and `webhooks`, answering the kit's actions
 * as the engine does: a Jira Cloud site (project SHOP of Contoso.Shop, with its writes), a
 * Confluence space with page bodies, the `contoso/shop` repository on GitHub (issues, PRs with
 * checks, review threads on files of the demo workspace, Actions runs and a job log), and
 * webhooks that "answer" 200. Issue #74: the active sprint of the SHOP board, issues and
 * sub-tasks created, work logged, the relations of SHOP-142, the page tree of the spaces and the
 * pages viewed lately, the titles of `#12` references. The plugins' settings and secrets are
 * those of demoPlugins.ts.
 * Types only: an engine never imports the UI's modules (vite.config.ts, check-bundle.mjs).
 */
import type {
  ConfluencePage,
  ConfluencePageBody,
  ConfluenceSpace,
  Issue,
  IssueTitle,
  JiraBoard,
  JiraComment,
  JiraCommentPage,
  JiraIssue,
  JiraIssueDetail,
  JiraTransition,
  PrDetail,
  PrThread,
  PullRequest,
  WorkflowJob,
  WorkflowRun,
} from '@bestiaire/connectors';
import type { OutputEntry } from '../types';
import { ORDERS_PAGING_SPEC } from './demoSpecReview';

const sleep = (ms = 180) => new Promise((resolve) => setTimeout(resolve, ms));
const clone = <T>(value: T): T => structuredClone(value);
const fail = (code: string, subject?: string) => Promise.reject({ code, subject });

const JIRA_BASE = 'https://contoso.atlassian.net';
const SITE = { siteId: 'contoso', siteName: 'Contoso' };
const NOW = Math.floor(Date.UTC(2026, 10, 3, 9, 30) / 1000);
const HOUR = 3600;
const iso = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString();

/** Settings of the built-in plugins in the demo (the user's own sites and accounts). */
export const DEMO_CONNECTOR_SETTINGS: Record<string, Record<string, unknown>> = {
  'baku.jira': {
    sites: [
      {
        id: 'contoso',
        name: 'Contoso',
        baseUrl: JIRA_BASE,
        deployment: 'cloud',
        auth: 'basic',
        username: 'ana.martin@contoso.test',
        defaultProject: 'SHOP',
      },
    ],
  },
  'baku.confluence': {
    sites: [
      {
        id: 'contoso-wiki',
        name: 'Contoso wiki',
        baseUrl: `${JIRA_BASE}/wiki`,
        deployment: 'cloud',
        auth: 'basic',
        username: 'ana.martin@contoso.test',
      },
    ],
  },
  'baku.github': { accounts: [{ id: 'github-com-ana', name: 'ana-martin', server: '' }] },
  'baku.webhooks': {
    hooks: [
      {
        id: 'team',
        name: 'Team channel',
        service: 'teams',
        build: true,
        tests: true,
        debug: false,
        tasks: true,
        failuresOnly: true,
        enabled: true,
        workspace: '/demo/contoso-shop',
      },
    ],
  },
};

/** Their tokens and addresses, as if in the keychain. */
export const DEMO_CONNECTOR_SECRETS = [
  'plugin:baku.jira:sites.contoso.token',
  'plugin:baku.confluence:sites.contoso-wiki.token',
  'plugin:baku.github:accounts.github-com-ana.token',
  'plugin:baku.webhooks:hooks.team.url',
];

/* ── Jira ─────────────────────────────────────────────────────────────── */

const ana = { name: 'Ana Martin', avatarUrl: null };
const marko = { name: 'Marko Petrović', avatarUrl: null };
const lea = { name: 'Léa Dubois', avatarUrl: null };

const STATUS = {
  todo: { name: 'To Do', category: 'new' },
  progress: { name: 'In Progress', category: 'indeterminate' },
  review: { name: 'In Review', category: 'indeterminate' },
  done: { name: 'Done', category: 'done' },
} as const;

function issue(
  number: number,
  summary: string,
  status: keyof typeof STATUS,
  type: string,
  priority: string,
  assignee: typeof ana | null,
  hoursAgo: number,
  labels: string[] = [],
): JiraIssue {
  const key = `SHOP-${number}`;
  return {
    key,
    ...SITE,
    url: `${JIRA_BASE}/browse/${key}`,
    summary,
    status: { ...STATUS[status] },
    issueType: { name: type, iconUrl: null },
    priority: { name: priority, iconUrl: null },
    assignee,
    reporter: lea,
    project: 'Contoso Shop',
    created: iso(hoursAgo * HOUR + 30 * 24 * HOUR),
    updated: iso(hoursAgo * HOUR),
    dueDate: null,
    resolution: status === 'done' ? 'Done' : null,
    labels,
    description: null,
  };
}

const ISSUES: JiraIssue[] = [
  issue(142, 'Paginate the orders API', 'progress', 'Story', 'High', ana, 2, ['api']),
  issue(147, 'Order totals ignore discounts on bundles', 'todo', 'Bug', 'Highest', ana, 5, [
    'billing',
  ]),
  issue(139, 'Show the delivery date on the order page', 'review', 'Story', 'Medium', ana, 20, [
    'web',
  ]),
  issue(151, 'Cancel an order from the customer area', 'todo', 'Story', 'Medium', ana, 30),
  issue(133, 'Retry the payment webhook on 503', 'progress', 'Task', 'High', marko, 8, ['billing']),
  issue(128, 'Upgrade EF Core to 9.0', 'done', 'Task', 'Low', marko, 70),
  issue(120, 'Products search is slow beyond 10 000 items', 'done', 'Bug', 'High', lea, 160),
];

const DESCRIPTIONS: Record<string, string> = {
  'SHOP-142': `The orders list returns every order at once: the shop page takes seconds for the largest customers.

## Acceptance criteria

- \`GET /api/orders?page=1&pageSize=20\`, \`pageSize\` between 1 and 100;
- a \`400\` with a clear message outside these bounds;
- the Angular list loads the next page when scrolling.

> [!NOTE]
> The mobile app already sends \`pageSize\`: keep the parameter names.

See [Orders API](https://contoso.atlassian.net/wiki/spaces/ENG/pages/9001) in Confluence.`,
  'SHOP-147': `A bundle with a 10 % discount is charged at the full price.

\`\`\`csharp
var total = order.Lines.Sum(l => l.Quantity * l.UnitPrice); // discount ignored
\`\`\`

Steps: add the *Starter kit* bundle, check out, compare the invoice.`,
};

const comment = (id: string, key: string, author: string, body: string, secondsAgo: number) =>
  ({
    id,
    author: { name: author, avatarUrl: null },
    body,
    created: iso(secondsAgo),
    updated: null,
    url: `${JIRA_BASE}/browse/${key}?focusedCommentId=${id}`,
  }) satisfies JiraComment;

const comments: Record<string, JiraComment[]> = {
  'SHOP-142': [
    comment(
      'c1',
      'SHOP-142',
      'Léa Dubois',
      'The mobile team asks for `pageSize` up to **100**.',
      26 * HOUR,
    ),
    comment(
      'c2',
      'SHOP-142',
      'Marko Petrović',
      'Pagination of the repository is ready in `IOrderRepository.ListAsync`.',
      4 * HOUR,
    ),
  ],
};

const commentPage = (key: string): JiraCommentPage => {
  const list = comments[key] ?? [];
  return { comments: list, startAt: 0, total: list.length, nextStartAt: null };
};

function transition(
  id: string,
  name: string,
  to: { name: string; category: string },
  requiredFields: JiraTransition['requiredFields'] = [],
): JiraTransition {
  return { id, name, to: { ...to }, hasScreen: requiredFields.length > 0, requiredFields };
}

const TRANSITIONS: Record<string, JiraTransition> = {
  start: transition('21', 'Start progress', STATUS.progress),
  review: transition('31', 'Ready for review', STATUS.review),
  // Jira's screen asks for a resolution: the kit does not fill it (`requiredFields`).
  done: transition('41', 'Done', STATUS.done, [
    { id: 'resolution', name: 'Resolution', kind: 'resolution' },
  ]),
  reopen: transition('11', 'Back to To Do', STATUS.todo),
};

function transitionsOf(issue: JiraIssue): JiraTransition[] {
  switch (issue.status?.name) {
    case 'To Do':
      return [TRANSITIONS.start, TRANSITIONS.done];
    case 'In Progress':
      return [TRANSITIONS.review, TRANSITIONS.done, TRANSITIONS.reopen];
    case 'In Review':
      return [TRANSITIONS.done, TRANSITIONS.start];
    default:
      return [TRANSITIONS.reopen];
  }
}

const FILTERS = [
  {
    id: '10001',
    name: 'Sprint 42 — open',
    jql: 'project = SHOP AND sprint in openSprints()',
    favourite: true,
    owner: 'Léa Dubois',
  },
  {
    id: '10002',
    name: 'Bugs of the shop',
    jql: 'project = SHOP AND type = Bug',
    favourite: true,
    owner: 'Ana Martin',
  },
];

const USERS = [
  { accountId: 'ana', name: 'Ana Martin' },
  { accountId: 'marko', name: 'Marko Petrović' },
  { accountId: 'lea', name: 'Léa Dubois' },
];

const findIssue = (key: string) =>
  [...ISSUES, ...Object.values(SUBTASKS).flat()].find((i) => i.key === key.trim().toUpperCase());

/** Sub-tasks by parent (issue #74); created ones are added. */
const SUBTASKS: Record<string, JiraIssue[]> = {
  'SHOP-142': [
    issue(152, 'Clamp pageSize to 100 in the API', 'done', 'Sub-task', 'High', ana, 3),
    issue(
      153,
      'Load the next page when scrolling (Angular)',
      'progress',
      'Sub-task',
      'High',
      ana,
      1,
    ),
  ],
};

/** Relations shown in the detail of an issue (issue #74). */
const RELATIONS: Record<string, Pick<JiraIssueDetail, 'links' | 'attachments'>> = {
  'SHOP-142': {
    links: [
      { id: '1', relation: 'blocks', issue: ISSUES[2] },
      { id: '2', relation: 'relates to', issue: ISSUES[4] },
    ],
    attachments: [
      {
        id: '10400',
        filename: 'orders-page2.har',
        size: 48_213,
        mimeType: 'application/json',
        created: iso(26 * HOUR),
        author: lea,
        url: `${JIRA_BASE}/secure/attachment/10400/orders-page2.har`,
      },
      {
        id: '10401',
        filename: 'mobile-scroll.png',
        size: 312_640,
        mimeType: 'image/png',
        created: iso(20 * HOUR),
        author: { name: 'Marko Petrović', avatarUrl: null },
        url: `${JIRA_BASE}/secure/attachment/10401/mobile-scroll.png`,
      },
    ],
  },
};

/** Work logged in the demo (issue #74), by issue key. */
export const worklogs: Record<string, { timeSpent: string; comment: string }[]> = {};

/** Seconds of a duration in Jira's format (`1h 30m`; 8 h a day, 5 days a week). */
const seconds = (text: string) =>
  [...text.matchAll(/(\d+(?:\.\d+)?)([wdhm])/g)].reduce(
    (total, [, n, unit]) =>
      total +
      Number(n) * { w: 5 * 8 * HOUR, d: 8 * HOUR, h: HOUR, m: 60 }[unit as 'w' | 'd' | 'h' | 'm'],
    0,
  );

function withDescription(issue: JiraIssue): JiraIssue {
  const text = DESCRIPTIONS[issue.key];
  return { ...issue, description: text ? text.replace(/[#>*`[\]]/g, '').slice(0, 280) : null };
}

/** A small JQL subset: `assignee = currentUser()`, `status = "…"`, `project = X`, `text ~ "…"`. */
function jql(query: string): JiraIssue[] {
  let found = ISSUES;
  const q = query.toLowerCase();
  if (q.includes('assignee = currentuser()')) found = found.filter((i) => i.assignee === ana);
  if (q.includes('statuscategory != done'))
    found = found.filter((i) => i.status?.category !== 'done');
  const status = /status\s*=\s*"?([\w ]+?)"?(\s|$|\sand)/i.exec(query);
  if (status) found = found.filter((i) => i.status?.name.toLowerCase() === status[1].toLowerCase());
  const text = /text\s*~\s*"([^"]+)"/i.exec(query);
  if (text) found = found.filter((i) => i.summary.toLowerCase().includes(text[1].toLowerCase()));
  const type = /type\s*=\s*"?(\w+)"?/i.exec(query);
  if (type) found = found.filter((i) => i.issueType?.name.toLowerCase() === type[1].toLowerCase());
  return found;
}

/* ── Confluence ───────────────────────────────────────────────────────── */

function page(id: string, title: string, space: string, author: string, hoursAgo: number) {
  return {
    id,
    siteId: 'contoso-wiki',
    siteName: 'Contoso wiki',
    url: `${JIRA_BASE}/wiki/spaces/${space}/pages/${id}`,
    title,
    kind: 'page',
    space: { key: space, name: space === 'ENG' ? 'Engineering' : 'Operations' },
    author,
    modified: iso(hoursAgo * HOUR),
    version: 4,
  } satisfies ConfluencePage;
}

const PAGES: ConfluencePage[] = [
  page('9001', 'Orders API', 'ENG', 'Marko Petrović', 6),
  page('9002', 'Release checklist', 'ENG', 'Léa Dubois', 30),
  page('9003', 'Coding conventions (.NET and Angular)', 'ENG', 'Ana Martin', 90),
  page('9004', 'On-call runbook', 'OPS', 'Marko Petrović', 200),
  page('9005', 'Architecture decision: outbox for payments', 'ENG', 'Léa Dubois', 400),
  // The spec of the branch's feature, for the spec coverage review (issue #64).
  page('9006', 'Orders paging (SHOP-142)', 'ENG', 'Marko Petrović', 3),
];

/** Parent of each page of the tree (issue #74); the others are at the root of their space. */
const PARENTS: Record<string, string> = { '9006': '9001', '9005': '9001', '9002': '9003' };

const BODIES: Record<string, string> = {
  '9006': ORDERS_PAGING_SPEC,
  '9001': `# Orders API

The orders API of Contoso.Shop (\`Contoso.Shop.Api\`), version 2.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| \`GET\` | \`/api/orders\` | Orders of the customer, by pages |
| \`GET\` | \`/api/orders/{id}\` | One order with its lines |
| \`POST\` | \`/api/orders\` | Creates an order |

## Pagination

\`page\` starts at 1; \`pageSize\` is between **1 and 100** (20 by default). Beyond, the API answers \`400 Bad Request\`.

\`\`\`http
GET /api/orders?page=2&pageSize=50
\`\`\`

> [!WARNING]
> The mobile app 3.x sends \`pageSize=200\`: it is clamped until SHOP-142 ships.

## Related

- [Release checklist](https://contoso.atlassian.net/wiki/spaces/ENG/pages/9002)
- Jira: SHOP-142, SHOP-147`,
  '9002': `# Release checklist

1. Every PR of the milestone merged, CI green.
2. \`dotnet test\` and \`ng test\` pass locally.
3. Database migrations reviewed (\`Migrations/\`).
4. Release notes written in the changelog.

- [ ] Tag \`vX.Y.Z\`
- [ ] Deploy to staging, smoke tests
- [ ] Deploy to production`,
  '9003': `# Coding conventions

- C#: file-scoped namespaces, \`sealed\` by default, primary constructors for services.
- Angular: standalone components, signals for local state.

\`\`\`csharp
public sealed class OrdersController(IOrderRepository orders) : ControllerBase { }
\`\`\``,
};

/* ── GitHub ───────────────────────────────────────────────────────────── */

const REPO = 'contoso/shop';
const GH = 'https://github.com/contoso/shop';
const user = (login: string) => ({ login, avatarUrl: null });

function ghIssue(
  number: number,
  title: string,
  labels: [string, string][],
  author: string,
  hoursAgo: number,
  comments = 0,
  state: 'open' | 'closed' = 'open',
): Issue {
  return {
    id: `I_${number}`,
    number,
    title,
    state,
    stateReason: state === 'closed' ? 'completed' : null,
    author: user(author),
    labels: labels.map(([name, color]) => ({ name, color, description: null })),
    assignees: author === 'ana-martin' ? [user('ana-martin')] : [],
    comments,
    milestone: 'v2.4',
    url: `${GH}/issues/${number}`,
    createdAt: NOW - hoursAgo * HOUR - 5 * 24 * HOUR,
    updatedAt: NOW - hoursAgo * HOUR,
    closedAt: state === 'closed' ? NOW - hoursAgo * HOUR : null,
  };
}

const GH_ISSUES: Issue[] = [
  ghIssue(
    61,
    'Orders page: infinite scroll loads the same page twice',
    [['bug', 'd73a4a']],
    'lea-dubois',
    3,
    2,
  ),
  ghIssue(
    58,
    'Document the pageSize bounds in the OpenAPI spec',
    [['documentation', '0075ca']],
    'ana-martin',
    9,
  ),
  ghIssue(
    55,
    'Flaky test: OrderTests.Total_sums_the_lines on Windows',
    [
      ['tests', 'fbca04'],
      ['ci', '5319e7'],
    ],
    'marko-petrovic',
    27,
    4,
  ),
  ghIssue(52, 'Dark mode for the shop front-end', [['enhancement', 'a2eeef']], 'lea-dubois', 80),
  ghIssue(
    47,
    'Upgrade to Angular 20',
    [['dependencies', '0366d6']],
    'marko-petrovic',
    300,
    1,
    'closed',
  ),
];

const ghComments: Record<number, { author: string; body: string; hoursAgo: number }[]> = {
  61: [
    {
      author: 'marko-petrovic',
      body: 'Reproduced: `loadMore()` fires twice on fast scrolls.',
      hoursAgo: 2,
    },
    { author: 'ana-martin', body: 'Fixed by the pagination of #57, I think.', hoursAgo: 1 },
  ],
};

function pr(
  number: number,
  title: string,
  author: string,
  branch: string,
  checks: PullRequest['checks'],
  review: PullRequest['review'],
  hoursAgo: number,
  draft = false,
): PullRequest {
  const runs: PullRequest['checkRuns'] = [
    {
      name: 'ui (lint, typecheck, tests)',
      state: checks === 'failure' ? 'success' : checks,
      url: null,
    },
    { name: 'dotnet (build, tests)', state: checks, url: null },
    { name: 'windows', state: checks === 'pending' ? 'pending' : 'success', url: null },
  ];
  return {
    id: `PR_${number}`,
    number,
    title,
    author,
    authorAvatar: null,
    sourceBranch: branch,
    targetBranch: 'main',
    url: `${GH}/pull/${number}`,
    draft,
    state: 'open',
    review,
    reviewers: [{ name: 'lea-dubois', avatarUrl: null, state: review }],
    checks,
    checkRuns: runs,
    comments: 3,
    additions: 184,
    deletions: 37,
    createdAt: NOW - hoursAgo * HOUR - 2 * 24 * HOUR,
    updatedAt: NOW - hoursAgo * HOUR,
  };
}

const PULLS: PullRequest[] = [
  pr(
    57,
    'SHOP-142: paginate the orders API',
    'ana-martin',
    'feature/SHOP-142-order-paging',
    'failure',
    'changes-requested',
    1,
  ),
  pr(
    56,
    'Retry the payment webhook on 503 (SHOP-133)',
    'marko-petrovic',
    'fix/payment-retry',
    'success',
    'approved',
    6,
  ),
  pr(
    54,
    'Delivery date on the order page',
    'lea-dubois',
    'feature/SHOP-139',
    'pending',
    'review-required',
    12,
  ),
  pr(
    50,
    'Try the new Angular control flow',
    'marko-petrovic',
    'spike/control-flow',
    'none',
    'none',
    90,
    true,
  ),
];

const ORDERS = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';

const threads: PrThread[] = [
  {
    id: 'T1',
    path: ORDERS,
    line: 15,
    startLine: null,
    originalLine: 15,
    side: 'right',
    outdated: false,
    resolved: false,
    canResolve: true,
    canReply: true,
    comments: [
      {
        id: 'C1',
        author: 'lea-dubois',
        authorAvatar: null,
        body: 'Could the bounds come from the options (`OrdersOptions.MaxPageSize`) instead of a constant? Ops want to tune it.',
        createdAt: NOW - 3 * HOUR,
        url: `${GH}/pull/57#discussion_r1`,
      },
      {
        id: 'C2',
        author: 'ana-martin',
        authorAvatar: null,
        body: 'Good idea, I will read it from `IOptions<OrdersOptions>`.',
        createdAt: NOW - 2 * HOUR,
        url: `${GH}/pull/57#discussion_r2`,
      },
    ],
  },
  {
    id: 'T2',
    path: ORDERS,
    line: 27,
    startLine: null,
    originalLine: 27,
    side: 'right',
    outdated: false,
    resolved: false,
    canResolve: true,
    canReply: true,
    comments: [
      {
        id: 'C3',
        author: 'marko-petrovic',
        authorAvatar: null,
        body: 'The total count is missing: the front-end needs it for "page 2 of 7". Add an `X-Total-Count` header?',
        createdAt: NOW - HOUR,
        url: `${GH}/pull/57#discussion_r3`,
      },
    ],
  },
  {
    id: 'T3',
    path: 'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs',
    line: 8,
    startLine: null,
    originalLine: 8,
    side: 'right',
    outdated: false,
    resolved: true,
    canResolve: true,
    canReply: true,
    comments: [
      {
        id: 'C4',
        author: 'lea-dubois',
        authorAvatar: null,
        body: 'Nit: `skip`/`take` would read better than `page`/`pageSize` here.',
        createdAt: NOW - 20 * HOUR,
        url: null,
      },
    ],
  },
];

function prDetail(number: number): PrDetail | null {
  const found = PULLS.find((p) => p.number === number);
  if (!found) return null;
  return {
    id: found.id,
    number,
    title: found.title,
    body: 'Pages of 1 to 100 orders, `400` beyond (SHOP-142).\n\n- [x] API\n- [x] repository\n- [ ] Angular infinite scroll',
    url: found.url,
    author: found.author,
    authorAvatar: null,
    state: 'open',
    draft: found.draft,
    sourceBranch: found.sourceBranch,
    targetBranch: 'main',
    headSha: '9f1c2ab7d4e5f60718293a4b5c6d7e8f90a1b2c3',
    baseSha: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d',
    viewer: 'ana-martin',
    viewerIsAuthor: found.author === 'ana-martin',
    review: found.review,
    reviewers: found.reviewers,
    files: [],
    truncated: false,
    events: [],
    threads: number === 57 ? clone(threads) : [],
    features: {
      lineComments: true,
      approve: true,
      requestChanges: true,
      resolveThreads: true,
      viewedSync: true,
    },
  };
}

function run(
  id: number,
  name: string,
  title: string,
  branch: string,
  conclusion: string | null,
  hoursAgo: number,
): WorkflowRun {
  return {
    id,
    name,
    displayTitle: title,
    workflowId: name === 'CI' ? 1 : 2,
    runNumber: id - 9000,
    runAttempt: 1,
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    event: 'pull_request',
    branch,
    headSha: '9f1c2ab7d4e5f60718293a4b5c6d7e8f90a1b2c3',
    actor: 'ana-martin',
    url: `${GH}/actions/runs/${id}`,
    createdAt: NOW - hoursAgo * HOUR,
    updatedAt: NOW - hoursAgo * HOUR + 420,
    startedAt: NOW - hoursAgo * HOUR,
  };
}

const RUNS: WorkflowRun[] = [
  run(
    9412,
    'CI',
    'SHOP-142: paginate the orders API',
    'feature/SHOP-142-order-paging',
    'failure',
    1,
  ),
  run(9408, 'CI', 'Retry the payment webhook on 503 (SHOP-133)', 'fix/payment-retry', 'success', 6),
  run(9405, 'CI', 'Delivery date on the order page', 'feature/SHOP-139', null, 0.2),
  run(9399, 'Release', 'v2.3.1', 'main', 'success', 50),
];

function job(id: number, runId: number, name: string, conclusion: string | null): WorkflowJob {
  const started = NOW - HOUR;
  return {
    id,
    runId,
    name,
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    startedAt: started,
    completedAt: conclusion ? started + 300 : null,
    url: `${GH}/actions/runs/${runId}/job/${id}`,
    runnerName: 'GitHub Actions 12',
    labels: ['ubuntu-latest'],
    steps: [
      {
        number: 1,
        name: 'Set up job',
        status: 'completed',
        conclusion: 'success',
        startedAt: started,
        completedAt: started + 2,
      },
      {
        number: 2,
        name: 'Build',
        status: 'completed',
        conclusion,
        startedAt: started + 2,
        completedAt: started + 280,
      },
    ],
  };
}

/** Log of the failed .NET job, as the engine decodes it (timestamps and `##[…]` removed). */
function failedLog(): OutputEntry[] {
  const lines: OutputEntry[] = [
    { text: 'Run actions/setup-dotnet@v4' },
    { text: 'Installed .NET SDK 9.0.306' },
    { text: 'Run dotnet build Contoso.Shop.sln -c Release' },
    { text: '  Determining projects to restore...' },
    {
      text: '  Restored /home/runner/work/shop/shop/src/Contoso.Shop.Api/Contoso.Shop.Api.csproj (in 1.2 s).',
      ansi: [{ start: 2, end: 10, fg: 2 }],
    },
    {
      text: '  Contoso.Shop.Domain -> /home/runner/work/shop/shop/src/Contoso.Shop.Domain/bin/Release/net9.0/Contoso.Shop.Domain.dll',
    },
    {
      text: `${ORDERS}(27,62): error CS1503: Argument 2: cannot convert from 'int?' to 'int' [src/Contoso.Shop.Api/Contoso.Shop.Api.csproj]`,
      level: 'ERROR',
      file: ORDERS,
      line: 27,
      column: 62,
      code: 'CS1503',
      message: "Argument 2: cannot convert from 'int?' to 'int'",
    },
    {
      text: `${ORDERS}(20,9): warning CS8618: Non-nullable property 'Page' must contain a non-null value [src/Contoso.Shop.Api/Contoso.Shop.Api.csproj]`,
      level: 'WARN',
      file: ORDERS,
      line: 20,
      column: 9,
      code: 'CS8618',
      message: "Non-nullable property 'Page' must contain a non-null value",
    },
    { text: '' },
    { text: 'Build FAILED.', level: 'ERROR' },
    { text: '    1 Warning(s)' },
    { text: '    1 Error(s)' },
    { text: 'Time Elapsed 00:00:41.27' },
    { text: 'Process completed with exit code 1.', level: 'ERROR' },
  ];
  return lines;
}

/* ── Engine ───────────────────────────────────────────────────────────── */

type Params = Record<string, unknown>;
const str = (p: Params, key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '');
const num = (p: Params, key: string) => Number(p[key]);

const JIRA: Record<string, (p: Params) => Promise<unknown>> = {
  test: async () => {
    await sleep(500);
    return {
      serverTitle: 'Contoso',
      version: '1001.0.0',
      deploymentType: 'Cloud',
      user: 'Ana Martin',
    };
  },
  my_issues: async () => {
    await sleep();
    return {
      issues: clone(jql('assignee = currentUser() AND statusCategory != Done')),
      truncated: false,
    };
  },
  query: async (p) => {
    await sleep();
    if (p.filterId) {
      const filter = FILTERS.find((f) => f.id === p.filterId);
      return { issues: clone(jql(filter?.jql ?? '')), truncated: false };
    }
    return { issues: clone(jql(str(p, 'jql'))), truncated: false };
  },
  search: async (p) => {
    await sleep(120);
    const q = str(p, 'query').trim().toLowerCase();
    return clone(
      ISSUES.filter((i) => !q || i.key.toLowerCase() === q || i.summary.toLowerCase().includes(q)),
    );
  },
  get_issue: async (p) => {
    await sleep(120);
    const found = findIssue(str(p, 'key'));
    return found ? withDescription(clone(found)) : fail('issueNotFound', str(p, 'key'));
  },
  get_issues: async (p) => {
    await sleep(150);
    const keys = Array.isArray(p.keys) ? (p.keys as string[]) : [];
    return clone(
      keys
        .map(findIssue)
        .filter((i): i is JiraIssue => !!i)
        .map(withDescription),
    );
  },
  filters: async () => clone(FILTERS),
  issue_detail: async (p) => {
    await sleep(200);
    const found = findIssue(str(p, 'key'));
    if (!found) return fail('issueNotFound', str(p, 'key'));
    const parent = Object.entries(SUBTASKS).find(([, list]) => list.includes(found))?.[0];
    const detail: JiraIssueDetail = {
      issue: withDescription(found),
      description: DESCRIPTIONS[found.key] ?? null,
      comments: commentPage(found.key),
      transitions: transitionsOf(found),
      parent: parent ? (findIssue(parent) ?? null) : null,
      subtasks: SUBTASKS[found.key] ?? [],
      links: RELATIONS[found.key]?.links ?? [],
      attachments: RELATIONS[found.key]?.attachments ?? [],
    };
    return clone(detail);
  },
  // Issue #74: projects, issue types, creation, work logged, the active sprint.
  projects: async () => [
    { id: '10000', key: 'OPS', name: 'Operations' },
    { id: '10001', key: 'SHOP', name: 'Contoso Shop' },
  ],
  issue_types: async (p) =>
    str(p, 'project').toUpperCase() === 'SHOP' || str(p, 'project').toUpperCase() === 'OPS'
      ? [
          { id: '10001', name: 'Story', subtask: false },
          { id: '10002', name: 'Task', subtask: false },
          { id: '10004', name: 'Bug', subtask: false },
          { id: '10003', name: 'Sub-task', subtask: true },
        ]
      : fail('projectNotFound', str(p, 'project')),
  create_issue: async (p) => {
    await sleep(300);
    const summary = str(p, 'summary').trim();
    if (!summary) return fail('invalidInput', 'summary');
    const all = [...ISSUES, ...Object.values(SUBTASKS).flat()];
    const number = Math.max(...all.map((i) => Number(i.key.split('-')[1]))) + 1;
    const type = { '10001': 'Story', '10002': 'Task', '10004': 'Bug', '10003': 'Sub-task' }[
      str(p, 'issueTypeId') as '10001'
    ];
    const created = issue(number, summary, 'todo', type ?? 'Task', 'Medium', ana, 0);
    const parent = str(p, 'parent').toUpperCase();
    if (parent) (SUBTASKS[parent] ??= []).push(created);
    else ISSUES.unshift(created);
    if (str(p, 'description')) DESCRIPTIONS[created.key] = str(p, 'description');
    return clone(created);
  },
  log_work: async (p) => {
    await sleep(250);
    const key = str(p, 'key').toUpperCase();
    if (!findIssue(key)) return fail('issueNotFound', key);
    const timeSpent = str(p, 'timeSpent');
    (worklogs[key] ??= []).push({ timeSpent, comment: str(p, 'comment') });
    return {
      id: String(10_000 + Object.values(worklogs).flat().length),
      timeSpentSeconds: seconds(timeSpent),
      timeSpent,
      started: iso(0),
      author: ana,
    };
  },
  boards: async () => [
    { id: 7, name: 'SHOP board', kind: 'scrum', project: 'SHOP' },
    { id: 9, name: 'SHOP support', kind: 'kanban', project: 'SHOP' },
  ],
  board: async (p) => {
    await sleep(220);
    if (num(p, 'boardId') !== 7) return fail('notFound', String(p.boardId));
    const columns = ['To Do', 'In Progress', 'In Review', 'Done'].map((name) => ({
      name,
      issues: ISSUES.filter((i) => i.status?.name === name && Number(i.key.slice(5)) >= 128),
    }));
    const board: JiraBoard = {
      id: 7,
      name: 'SHOP board',
      kind: 'scrum',
      sprint: { id: 31, name: 'Sprint 31 · Orders', endDate: iso(-4 * 24 * HOUR) },
      columns,
      truncated: false,
    };
    return clone(board);
  },
  comments: async (p) => clone(commentPage(str(p, 'key').toUpperCase())),
  transitions: async (p) => {
    const found = findIssue(str(p, 'key'));
    return found ? clone(transitionsOf(found)) : fail('issueNotFound', str(p, 'key'));
  },
  transition: async (p) => {
    await sleep(250);
    const found = findIssue(str(p, 'key'));
    const to = Object.values(TRANSITIONS).find((t) => t.id === String(p.transitionId));
    if (!found || !to) return fail('invalidInput', 'transitionId');
    if (to.requiredFields.length)
      return Promise.reject({ code: 'invalidInput', subject: 'fields', detail: 'resolution' });
    found.status = { name: to.to!.name, category: to.to!.category };
    found.updated = iso(0);
    return null;
  },
  comment: async (p) => {
    await sleep(250);
    const key = str(p, 'key').toUpperCase();
    const created = comment(`c${Date.now()}`, key, 'Ana Martin', str(p, 'body'), 0);
    (comments[key] ??= []).push(created);
    return clone(created);
  },
  assignable_users: async (p) =>
    USERS.filter((u) => u.name.toLowerCase().includes(str(p, 'query').trim().toLowerCase())).map(
      (u) => ({ ...u, avatarUrl: null }),
    ),
  assign: async (p) => {
    await sleep(200);
    const found = findIssue(str(p, 'key'));
    if (!found) return fail('issueNotFound', str(p, 'key'));
    const user = USERS.find((u) => u.accountId === p.accountId);
    found.assignee = user ? { name: user.name, avatarUrl: null } : null;
    return null;
  },
};

/** Comments posted on the demo pages (by page id). */
export const pageComments: Record<string, string[]> = {};

const CONFLUENCE: Record<string, (p: Params) => Promise<unknown>> = {
  test: async () => {
    await sleep(400);
    return {
      serverTitle: 'Contoso wiki',
      version: null,
      deploymentType: 'Cloud',
      user: 'Ana Martin',
    };
  },
  search: async (p) => {
    await sleep();
    const q = str(p, 'query').trim().toLowerCase();
    const pages = PAGES.filter(
      (page) =>
        !q ||
        page.title.toLowerCase().includes(q) ||
        (BODIES[page.id] ?? '').toLowerCase().includes(q),
    ).map((page) => ({ ...page, excerpt: excerptOf(page.id, q) }));
    return { pages: clone(pages), truncated: false, next: null };
  },
  favourites: async () => ({ pages: clone(PAGES.slice(0, 3)), truncated: false }),
  // Issue #74: the pages viewed lately, the spaces and their page tree.
  recent: async () => ({
    pages: clone(['9006', '9001', '9002'].map((id) => PAGES.find((page) => page.id === id)!)),
    truncated: false,
  }),
  spaces: async () =>
    clone(
      [
        { key: 'ENG', name: 'Engineering' },
        { key: 'OPS', name: 'Operations' },
      ].map((s): ConfluenceSpace => ({
        ...s,
        kind: 'global',
        url: `${JIRA_BASE}/wiki/spaces/${s.key}`,
      })),
    ),
  page_tree: async (p) => {
    await sleep(150);
    const parent = p.parentId === undefined ? null : String(p.parentId);
    const space = str(p, 'space').toUpperCase();
    const pages = PAGES.filter((page) =>
      parent ? PARENTS[page.id] === parent : !PARENTS[page.id] && page.space?.key === space,
    ).map((page) => ({
      ...page,
      hasChildren: PAGES.some((child) => PARENTS[child.id] === page.id),
    }));
    return { pages: clone(pages), truncated: false };
  },
  resolve: async (p) => {
    const found = PAGES.find((page) => str(p, 'reference').includes(page.id));
    return found ? clone(found) : fail('pageNotFound', str(p, 'reference'));
  },
  page_body: async (p) => {
    await sleep(220);
    const id = String(p.id ?? '');
    const found = PAGES.find((page) => page.id === id);
    if (!found) return fail('pageNotFound', id);
    const body: ConfluencePageBody = {
      id,
      siteId: found.siteId,
      title: found.title,
      kind: found.kind,
      url: found.url,
      version: found.version,
      spaceKey: found.space?.key ?? null,
      markdown: BODIES[id] ?? '_This page has no content yet._',
    };
    return clone(body);
  },
  // A comment on a page (a spec coverage review, issue #64): kept in memory.
  comment: async (p) => {
    await sleep(250);
    const id = String(p.id ?? '');
    const found = PAGES.find((page) => page.id === id);
    if (!found) return fail('pageNotFound', id);
    if (!str(p, 'body').trim()) return fail('invalidInput', 'body');
    const comment = `c${Date.now().toString(36)}`;
    (pageComments[id] ??= []).push(str(p, 'body'));
    return { id: comment, pageId: id, url: `${found.url}?focusedCommentId=${comment}` };
  },
};

/** The text around a search in a body, as the excerpts of Confluence Cloud. */
function excerptOf(id: string, query: string): string | undefined {
  const text = (BODIES[id] ?? '').replace(/[#>*`|[\]()-]/g, ' ').replace(/\s+/g, ' ');
  if (!query) return text.slice(0, 120).trim() || undefined;
  const at = text.toLowerCase().indexOf(query);
  return at < 0 ? undefined : `…${text.slice(Math.max(0, at - 40), at + 80).trim()}…`;
}

const repoOf = (p: Params) => (str(p, 'repo') === REPO ? null : fail('notFound', str(p, 'repo')));

const GITHUB: Record<string, (p: Params) => Promise<unknown>> = {
  test: async () => {
    await sleep(500);
    return {
      login: 'ana-martin',
      name: 'Ana Martin',
      avatarUrl: null,
      email: null,
      tokenKind: 'fineGrained',
      scopes: null,
      missingScopes: [],
    };
  },
  issues: async (p) => {
    await repoOf(p);
    await sleep();
    const state = str(p, 'state') || 'open';
    const q = str(p, 'search').trim().toLowerCase();
    const items = GH_ISSUES.filter(
      (i) =>
        (state === 'all' || i.state === state) &&
        (!p.assignedToMe || i.assignees.some((a) => a.login === 'ana-martin')) &&
        (!q || i.title.toLowerCase().includes(q) || `#${i.number}` === q),
    );
    return { items: clone(items), total: items.length, viewer: 'ana-martin' };
  },
  issue: async (p) => {
    await repoOf(p);
    await sleep();
    const number = num(p, 'number');
    const found = GH_ISSUES.find((i) => i.number === number);
    if (!found) return fail('issueNotFound', `${REPO}#${number}`);
    return clone({
      issue: found,
      body:
        number === 61
          ? 'On the **Orders** page, scrolling fast to the bottom shows page 2 twice.\n\n1. Open `/orders` with 60 orders\n2. Scroll to the bottom quickly\n\nExpected: orders 21 to 40 once.'
          : `${found.title}.`,
      comments: (ghComments[number] ?? []).map((c, i) => ({
        id: `IC_${number}_${i}`,
        author: user(c.author),
        body: c.body,
        url: `${found.url}#issuecomment-${i}`,
        createdAt: NOW - c.hoursAgo * HOUR,
      })),
      linkedPullRequests:
        number === 61
          ? [{ number: 57, title: PULLS[0].title, url: PULLS[0].url, state: 'open' as const }]
          : [],
      projects: [],
      projectsError: null,
    });
  },
  // Titles of `#12` references (issue #74): issues and pull requests of the repository.
  issue_titles: async (p) => {
    await repoOf(p);
    await sleep(120);
    const numbers = Array.isArray(p.numbers) ? (p.numbers as number[]) : [];
    const titles: IssueTitle[] = [
      ...GH_ISSUES.map((i) => ({
        number: i.number,
        title: i.title,
        state: i.state,
        pullRequest: false,
        url: i.url,
      })),
      ...PULLS.map((pr) => ({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        pullRequest: true,
        url: pr.url,
      })),
    ];
    return clone(titles.filter((t) => numbers.includes(t.number)));
  },
  create_issue: async (p) => {
    await repoOf(p);
    await sleep(300);
    const created: Issue = ghIssue(62, str(p, 'title'), [], 'ana-martin', 0);
    GH_ISSUES.unshift(created);
    return clone(created);
  },
  comment_issue: async (p) => {
    await sleep(250);
    (ghComments[num(p, 'number')] ??= []).push({
      author: 'ana-martin',
      body: str(p, 'body'),
      hoursAgo: 0,
    });
    return {
      id: `IC_${Date.now()}`,
      author: user('ana-martin'),
      body: str(p, 'body'),
      url: '',
      createdAt: NOW,
    };
  },
  comment_pull_request: async (p) => GITHUB.comment_issue(p),
  pull_requests: async (p) => {
    await repoOf(p);
    await sleep();
    return clone(PULLS);
  },
  pull_request: async (p) => {
    await repoOf(p);
    await sleep(350);
    return prDetail(num(p, 'number')) ?? fail('pullRequestNotFound', `${REPO}#${num(p, 'number')}`);
  },
  reply_thread: async (p) => {
    await sleep(250);
    const created = {
      id: `C${Date.now()}`,
      author: 'ana-martin',
      authorAvatar: null,
      body: str(p, 'body'),
      createdAt: NOW,
      url: null,
    };
    threads.find((t) => t.id === p.threadId)?.comments.push(created);
    return clone(created);
  },
  resolve_thread: async (p) => {
    await sleep(200);
    const thread = threads.find((t) => t.id === p.threadId);
    if (thread) thread.resolved = !!p.resolved;
    return { resolved: !!p.resolved };
  },
  workflow_runs: async (p) => {
    await repoOf(p);
    await sleep();
    return { items: clone(RUNS), total: RUNS.length, truncated: false };
  },
  run_jobs: async (p) => {
    await sleep();
    const runId = num(p, 'runId');
    const found = RUNS.find((r) => r.id === runId);
    if (!found) return [];
    const failed = found.conclusion === 'failure';
    return [
      job(
        runId * 10 + 1,
        runId,
        'ui (lint, typecheck, tests)',
        found.conclusion ? 'success' : null,
      ),
      job(runId * 10 + 2, runId, 'dotnet (build, tests)', failed ? 'failure' : found.conclusion),
    ];
  },
  job_entries: async (p) => {
    await sleep(300);
    const jobId = num(p, 'jobId');
    const entries =
      jobId % 10 === 2 && Math.floor(jobId / 10) === 9412
        ? failedLog()
        : [
            { text: 'Run npm ci' },
            { text: 'added 912 packages in 21s' },
            { text: 'Run npm test' },
            { text: ' Test Files  38 passed (38)' },
          ];
    return { jobId, entries, truncated: false };
  },
};

const SERVICES: Record<string, Record<string, (p: Params) => Promise<unknown>>> = {
  jira: JIRA,
  confluence: CONFLUENCE,
  github: GITHUB,
  // The webhook "answers" 200 (nothing leaves the browser).
  webhooks: {
    send: async () => {
      await sleep(200);
      return { status: 200 };
    },
  },
};

/** The service is one of the connectors' and knows that method (else: another service's). */
export const hasDemoConnectorMethod = (service: string, method: string) =>
  !!SERVICES[service]?.[method];

/** A core service of the connector plugins (`services.call` of a built-in plugin). */
export async function demoConnectorService(
  service: string,
  method: string,
  params: unknown,
): Promise<unknown> {
  const handler = SERVICES[service]?.[method];
  if (!handler) return fail('not-found', `${service}.${method}`);
  return handler((params ?? {}) as Params);
}

/** Branch and remotes of the demo repositories (`workspace.current().repository`). */
export async function demoRepository(root: string) {
  if (root !== '/demo/contoso-shop') return { branch: null, remotes: [], prefix: '' };
  return {
    branch: 'feature/SHOP-142-order-paging',
    remotes: [{ name: 'origin', url: 'git@github.com:contoso/shop.git' }],
    prefix: '',
  };
}

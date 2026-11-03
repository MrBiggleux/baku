/*
 * Demo engine: simulated integrations (issue #49). A Jira Cloud site (project SHOP of
 * Contoso.Shop, with writes the kit does not have yet), a Confluence space with page bodies, a
 * GitHub account with the `contoso/shop` repository (issues, PRs with checks, review threads on
 * files of the demo workspace, Actions runs and a job log), and webhooks that "answer" 200.
 * Settings and their tokens stay in memory (the UI only sees `hasToken`, as with the engine).
 * Types only: an engine never imports the UI's modules (vite.config.ts, check-bundle.mjs).
 */
import type {
  ConfluencePage,
  GitHubAccount,
  Issue,
  JiraIssue,
  PrDetail,
  PrThread,
  PullRequest,
  WorkflowJob,
  WorkflowRun,
} from '@bestiaire/connectors';
import type {
  ConnectorConfigs,
  ConnectorId,
  ConnectorsBackend,
  JiraComment,
  JiraIssueDetail,
  JiraTransition,
  WebhookInput,
  WebhookView,
} from '../connectors/types';
import type { OutputEntry } from '../types';

const sleep = (ms = 180) => new Promise((resolve) => setTimeout(resolve, ms));
const clone = <T>(value: T): T => structuredClone(value);
const fail = (code: string, subject?: string) => Promise.reject({ code, subject });

const JIRA_BASE = 'https://contoso.atlassian.net';
const SITE = { siteId: 'contoso', siteName: 'Contoso' };
const NOW = Math.floor(Date.UTC(2026, 10, 3, 9, 30) / 1000);
const HOUR = 3600;
const iso = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString();

/* ── Settings ──────────────────────────────────────────────────────────── */

const configs: ConnectorConfigs = {
  jira: {
    sites: [
      {
        id: 'contoso',
        name: 'Contoso',
        baseUrl: JIRA_BASE,
        deployment: 'cloud',
        auth: { type: 'basic', username: 'ana.martin@contoso.test', token: '', hasToken: true },
        defaultProject: 'SHOP',
      },
    ],
  },
  confluence: {
    sites: [
      {
        id: 'contoso-wiki',
        name: 'Contoso wiki',
        baseUrl: JIRA_BASE,
        deployment: 'cloud',
        auth: { type: 'basic', username: 'ana.martin@contoso.test', token: '', hasToken: true },
      },
    ],
  },
  github: {
    accounts: [
      {
        id: 'github.com-ana-martin',
        name: 'GitHub',
        host: 'github.com',
        auth: { type: 'pat', token: '', hasToken: true },
        login: 'ana-martin',
      } satisfies GitHubAccount,
    ],
  },
};

/** What the engine returns: tokens never, `hasToken` instead. */
function redact<K extends ConnectorId>(config: ConnectorConfigs[K]): ConnectorConfigs[K] {
  const copy = clone(config) as { sites?: { auth: unknown }[]; accounts?: { auth: unknown }[] };
  for (const item of [...(copy.sites ?? []), ...(copy.accounts ?? [])]) {
    const auth = item.auth as { token?: string; hasToken?: boolean };
    if ('token' in auth) {
      auth.hasToken = Boolean(auth.token) || Boolean(auth.hasToken);
      auth.token = '';
    }
  }
  return copy as ConnectorConfigs[K];
}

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

const comments: Record<string, JiraComment[]> = {
  'SHOP-142': [
    {
      id: 'c1',
      author: 'Léa Dubois',
      body: 'The mobile team asks for `pageSize` up to **100**.',
      created: iso(26 * HOUR),
    },
    {
      id: 'c2',
      author: 'Marko Petrović',
      body: 'Pagination of the repository is ready in `IOrderRepository.ListAsync`.',
      created: iso(4 * HOUR),
    },
  ],
};

const TRANSITIONS: Record<string, JiraTransition> = {
  start: { id: '21', name: 'Start progress', to: { ...STATUS.progress } },
  review: { id: '31', name: 'Ready for review', to: { ...STATUS.review } },
  done: { id: '41', name: 'Done', to: { ...STATUS.done } },
  reopen: { id: '11', name: 'Back to To Do', to: { ...STATUS.todo } },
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

const USERS = [
  { accountId: 'ana', name: 'Ana Martin' },
  { accountId: 'marko', name: 'Marko Petrović' },
  { accountId: 'lea', name: 'Léa Dubois' },
];

const findIssue = (key: string) => ISSUES.find((i) => i.key === key.trim().toUpperCase());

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
];

const BODIES: Record<string, string> = {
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

/* ── Webhooks ─────────────────────────────────────────────────────────── */

const hooks = new Map<string, WebhookView[]>([
  [
    '/demo/contoso-shop',
    [
      {
        id: 'team',
        name: 'Team channel',
        kind: 'teams',
        events: ['build', 'test'],
        failuresOnly: true,
        enabled: true,
        host: 'contoso.webhook.office.com',
        hasUrl: true,
      },
    ],
  ],
]);

function saveHooks(workspace: string, input: WebhookInput[]): WebhookView[] {
  const previous = hooks.get(workspace) ?? [];
  const next = input.map(({ url, ...hook }) => {
    let host = previous.find((h) => h.id === hook.id)?.host ?? hook.host;
    let hasUrl = previous.some((h) => h.id === hook.id && h.hasUrl);
    if (url.trim()) {
      try {
        const parsed = new URL(url);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error();
        host = parsed.host;
        hasUrl = true;
      } catch {
        throw { code: 'invalidUrl', subject: hook.name };
      }
    }
    return { ...hook, host, hasUrl };
  });
  hooks.set(workspace, next);
  return clone(next);
}

/* ── Engine ───────────────────────────────────────────────────────────── */

const repoOf = (repo: string) => (repo === REPO ? null : fail('notFound', repo));

export const demoConnectors: ConnectorsBackend = {
  state: async () => ({
    connectors: [],
    deviceLogin: true,
    jiraWrites: true,
    confluenceBodies: true,
  }),
  getConfig: async (id) => redact(configs[id]),
  setConfig: async (id, config) => {
    await sleep(120);
    (configs as Record<ConnectorId, unknown>)[id] = clone(config);
    return redact(configs[id]);
  },

  jiraTest: async () => {
    await sleep(500);
    return {
      serverTitle: 'Contoso',
      version: '1001.0.0',
      deploymentType: 'Cloud',
      user: 'Ana Martin',
    };
  },
  jiraMyIssues: async () => {
    await sleep();
    return {
      issues: clone(jql('assignee = currentUser() AND statusCategory != Done')),
      truncated: false,
    };
  },
  jiraQuery: async ({ jql: query }) => {
    await sleep();
    return { issues: clone(jql(query ?? '')), truncated: false };
  },
  jiraSearch: async ({ query }) => {
    await sleep(120);
    const q = query.trim().toLowerCase();
    return clone(
      ISSUES.filter((i) => !q || i.key.toLowerCase() === q || i.summary.toLowerCase().includes(q)),
    );
  },
  jiraIssue: async ({ key }) => {
    await sleep(120);
    const found = findIssue(key);
    return found ? withDescription(clone(found)) : fail('issueNotFound', key);
  },
  jiraIssues: async ({ keys }) => {
    await sleep(150);
    return clone(keys.map(findIssue).filter((i): i is JiraIssue => !!i));
  },
  jiraFilters: async () => [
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
  ],
  jiraDetail: async ({ key }) => {
    await sleep(200);
    const found = findIssue(key);
    if (!found) return fail('issueNotFound', key);
    const detail: JiraIssueDetail = {
      issue: withDescription(found),
      description: DESCRIPTIONS[found.key] ?? null,
      comments: comments[found.key] ?? [],
      transitions: transitionsOf(found),
    };
    return clone(detail);
  },
  jiraTransition: async ({ key, transitionId }) => {
    await sleep(250);
    const found = findIssue(key);
    const to = Object.values(TRANSITIONS).find((t) => t.id === transitionId);
    if (!found || !to) return fail('invalidInput', 'transitionId');
    found.status = { ...to.to };
    found.updated = iso(0);
  },
  jiraComment: async ({ key, body }) => {
    await sleep(250);
    const comment = { id: `c${Date.now()}`, author: 'Ana Martin', body, created: iso(0) };
    (comments[key] ??= []).push(comment);
    return clone(comment);
  },
  jiraAssignable: async ({ query }) =>
    USERS.filter((u) => u.name.toLowerCase().includes(query.trim().toLowerCase())),
  jiraAssign: async ({ key, accountId }) => {
    await sleep(200);
    const found = findIssue(key);
    if (!found) return fail('issueNotFound', key);
    const user = USERS.find((u) => u.accountId === accountId);
    found.assignee = user ? { name: user.name, avatarUrl: null } : null;
  },

  confluenceTest: async () => {
    await sleep(400);
    return {
      serverTitle: 'Contoso wiki',
      version: null,
      deploymentType: 'Cloud',
      user: 'Ana Martin',
    };
  },
  confluenceSearch: async ({ query }) => {
    await sleep();
    const q = query.trim().toLowerCase();
    const pages = PAGES.filter(
      (p) =>
        !q || p.title.toLowerCase().includes(q) || (BODIES[p.id] ?? '').toLowerCase().includes(q),
    );
    return { pages: clone(pages), truncated: false };
  },
  confluenceFavourites: async () => ({ pages: clone(PAGES.slice(0, 3)), truncated: false }),
  confluenceResolve: async ({ reference }) => {
    const found = PAGES.find((p) => reference.includes(p.id));
    return found ? clone(found) : fail('pageNotFound', reference);
  },
  confluenceBody: async ({ id }) => {
    await sleep(220);
    const found = PAGES.find((p) => p.id === id);
    if (!found) return fail('pageNotFound', id);
    return BODIES[id] ?? `# ${found.title}\n\n_This page has no content yet._`;
  },

  githubTest: async () => {
    await sleep(500);
    return {
      login: 'ana-martin',
      name: 'Ana Martin',
      avatarUrl: null,
      email: null,
      tokenKind: 'fineGrained',
      scopes: null,
      missingScopes: [],
      rateLimit: { limit: 5000, remaining: 4987, used: 13, reset: NOW + HOUR, resource: 'core' },
    };
  },
  githubLoginStart: async () => {
    await sleep(300);
    return {
      flowId: 'demo-1',
      userCode: 'BAKU-2026',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      interval: 5,
    };
  },
  githubLoginWait: async () => {
    await sleep(2500);
    return {
      account: clone(redact<'github'>(configs.github).accounts[0]),
      check: await demoConnectors.githubTest({}),
    };
  },
  githubLoginCancel: async () => {},
  githubRepositories: async () => ({
    items: [
      {
        fullName: REPO,
        name: 'shop',
        owner: 'contoso',
        description: 'Contoso.Shop: ASP.NET Core API and Angular front-end',
        httpsUrl: `${GH}.git`,
        sshUrl: 'git@github.com:contoso/shop.git',
        webUrl: GH,
        private: true,
        fork: false,
        archived: false,
        defaultBranch: 'main',
        language: 'C#',
        pushedAt: NOW - HOUR,
      },
    ],
    truncated: false,
  }),
  githubIssues: async ({ repo, state, assignedToMe, search }) => {
    await repoOf(repo);
    await sleep();
    const q = (search ?? '').trim().toLowerCase();
    const items = GH_ISSUES.filter(
      (i) =>
        (state === 'all' || i.state === (state ?? 'open')) &&
        (!assignedToMe || i.assignees.some((a) => a.login === 'ana-martin')) &&
        (!q || i.title.toLowerCase().includes(q) || `#${i.number}` === q),
    );
    return { items: clone(items), total: items.length, viewer: 'ana-martin' };
  },
  githubIssue: async ({ repo, number }) => {
    await repoOf(repo);
    await sleep();
    const found = GH_ISSUES.find((i) => i.number === number);
    if (!found) return fail('issueNotFound', `${repo}#${number}`);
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
  githubCreateIssue: async ({ repo, title }) => {
    await repoOf(repo);
    await sleep(300);
    const created = ghIssue(62, title, [], 'ana-martin', 0);
    GH_ISSUES.unshift(created);
    return clone(created);
  },
  githubCommentIssue: async ({ number, body }) => {
    await sleep(250);
    (ghComments[number] ??= []).push({ author: 'ana-martin', body, hoursAgo: 0 });
    return { id: `IC_${Date.now()}`, author: user('ana-martin'), body, url: '', createdAt: NOW };
  },
  githubPullRequests: async ({ repo }) => {
    await repoOf(repo);
    await sleep();
    return clone(PULLS);
  },
  githubPullRequest: async ({ repo, number }) => {
    await repoOf(repo);
    await sleep(350);
    return prDetail(number) ?? fail('pullRequestNotFound', `${repo}#${number}`);
  },
  githubReplyThread: async ({ threadId, body }) => {
    await sleep(250);
    const comment = {
      id: `C${Date.now()}`,
      author: 'ana-martin',
      authorAvatar: null,
      body,
      createdAt: NOW,
      url: null,
    };
    threads.find((t) => t.id === threadId)?.comments.push(comment);
    return clone(comment);
  },
  githubResolveThread: async ({ threadId, resolved }) => {
    await sleep(200);
    const thread = threads.find((t) => t.id === threadId);
    if (thread) thread.resolved = resolved;
    return { resolved };
  },
  githubWorkflowRuns: async ({ repo }) => {
    await repoOf(repo);
    await sleep();
    return { items: clone(RUNS), total: RUNS.length, truncated: false };
  },
  githubRunJobs: async ({ runId }) => {
    await sleep();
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
  githubJobLog: async ({ jobId }) => {
    await sleep(300);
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

  repoInfo: async (root) => {
    if (root !== '/demo/contoso-shop') return { branch: null, remotes: [], prefix: '' };
    return {
      branch: 'feature/SHOP-142-order-paging',
      remotes: [{ name: 'origin', url: 'git@github.com:contoso/shop.git' }],
      prefix: '',
    };
  },

  webhooks: async (workspace) => clone(hooks.get(workspace) ?? []),
  setWebhooks: async (workspace, input) => {
    await sleep(120);
    return saveHooks(workspace, input);
  },
  sendWebhooks: async (workspace, notification, only) => {
    await sleep(400);
    return (hooks.get(workspace) ?? [])
      .filter((h) =>
        only
          ? h.id === only
          : h.enabled &&
            h.events.includes(notification.event) &&
            (!h.failuresOnly || notification.status === 'failed'),
      )
      .map((h) => ({ hookId: h.id, status: 200, error: null }));
  },
};

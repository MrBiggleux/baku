import { CONNECTOR_ERROR_CODES, type JiraIssue, type PrThread } from '@bestiaire/connectors';
import { describe, expect, it, vi } from 'vitest';
import { describeError, t, translate, type MessageKey } from '../../i18n';
import { demoConnectors } from '../backend/demoConnectors';
import {
  editableWebhooks,
  lenderFor,
  newJiraSite,
  proposedDeployment,
  withAuthKind,
} from './accounts';
import {
  ciPathToWorkspace,
  parseRemote,
  threadsByFile,
  threadSummary,
  workspaceRepo,
} from './github';
import { branchIssueKey, branchName, createIssueLookup, findKeyRanges, issueItem } from './jira';
import { eventOf, justEnded, notificationOf } from './webhookEvents';

const issue = (key: string, summary = 'Paginate the orders API'): JiraIssue => ({
  key,
  siteId: 's',
  siteName: 'S',
  url: `https://x.atlassian.net/browse/${key}`,
  summary,
  status: { name: 'In Progress', category: 'indeterminate' },
  issueType: { name: 'Story', iconUrl: null },
  priority: { name: 'High', iconUrl: null },
  assignee: null,
  reporter: null,
  project: null,
  created: null,
  updated: null,
  dueDate: null,
  resolution: null,
  labels: [],
  description: null,
});

describe('Jira', () => {
  it('reads the issue key of a branch', () => {
    expect(branchIssueKey('feature/SHOP-142-order-paging')).toBe('SHOP-142');
    expect(branchIssueKey('shop-142_paging')).toBe('SHOP-142');
    expect(branchIssueKey('main')).toBeNull();
    expect(branchIssueKey(null)).toBeNull();
  });

  it('finds keys with their columns, not inside words or file names', () => {
    expect(findKeyRanges('// SHOP-142: see also (PAY-7)')).toEqual([
      { key: 'SHOP-142', start: 3, end: 11 },
      { key: 'PAY-7', start: 23, end: 28 },
    ]);
    expect(findKeyRanges('file-1.txt abc-12 X-1 SHOP-1x SHOP-1.cs')).toEqual([]);
  });

  it('batches and caches the lookups, missing issues included', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async (keys: string[]) =>
      keys.filter((k) => k !== 'NOPE-1').map((k) => issue(k)),
    );
    const lookup = createIssueLookup(fetch, { delay: 50 });
    const a = lookup(['SHOP-1', 'NOPE-1']);
    const b = lookup(['SHOP-2']);
    await vi.advanceTimersByTimeAsync(60);
    const [first, second] = await Promise.all([a, b]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0].sort()).toEqual(['NOPE-1', 'SHOP-1', 'SHOP-2']);
    expect(first.get('SHOP-1')?.key).toBe('SHOP-1');
    expect(first.get('NOPE-1')).toBeNull();
    expect(second.get('SHOP-2')?.key).toBe('SHOP-2');
    // Cached: no second request, the missing key neither.
    await lookup(['SHOP-1', 'NOPE-1']);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('builds branch names and list items', () => {
    expect(branchName(issue('SHOP-142', 'Paginate the Orders API (v2)!'))).toBe(
      'feature/SHOP-142-paginate-the-orders-api-v2',
    );
    expect(
      branchName({
        ...issue('SHOP-147', 'Totaux erronés'),
        issueType: { name: 'Bug', iconUrl: null },
      }),
    ).toBe('fix/SHOP-147-totaux-errones');
    const item = issueItem(issue('SHOP-142'), 'en');
    expect(item.ref).toBe('SHOP-142');
    expect(item.badges.map((b) => b.tone)).toEqual(['info', 'warning']);
  });
});

describe('GitHub', () => {
  it('reads the repository of a remote', () => {
    expect(parseRemote('git@github.com:contoso/shop.git')).toEqual({
      host: 'github.com',
      fullName: 'contoso/shop',
    });
    expect(parseRemote('https://github.com/contoso/shop')).toEqual({
      host: 'github.com',
      fullName: 'contoso/shop',
    });
    expect(parseRemote('ssh://git@ghe.contoso.test:2222/team/api.git')).toEqual({
      host: 'ghe.contoso.test',
      fullName: 'team/api',
    });
    expect(parseRemote('/srv/git/shop.git')).toBeNull();
    const info = {
      branch: 'main',
      prefix: '',
      remotes: [
        { name: 'origin', url: 'https://dev.azure.com/c/p/_git/shop' },
        { name: 'github', url: 'git@ghe.contoso.test:team/shop.git' },
      ],
    };
    expect(workspaceRepo(info, [])).toBeNull();
    expect(workspaceRepo(info, [{ host: 'ghe.contoso.test' }])?.fullName).toBe('team/shop');
  });

  it('maps CI locations to the workspace', () => {
    expect(ciPathToWorkspace('/home/runner/work/shop/shop/src/Api/X.cs', '')).toBe('src/Api/X.cs');
    expect(ciPathToWorkspace('D:/a/work/shop/shop/api/X.cs', 'api')).toBe('X.cs');
    expect(ciPathToWorkspace('src/X.cs', '')).toBe('src/X.cs');
    expect(ciPathToWorkspace('/usr/lib/x.h', '')).toBeNull();
    expect(ciPathToWorkspace('web/x.ts', 'api')).toBeNull();
  });

  it('places review threads on the workspace files', () => {
    const thread = (id: string, path: string, line: number | null, outdated = false): PrThread => ({
      id,
      path,
      line,
      startLine: null,
      originalLine: line,
      side: 'right',
      outdated,
      resolved: false,
      canResolve: true,
      canReply: true,
      comments: [
        {
          id: 'c',
          author: 'lea',
          authorAvatar: null,
          body: 'Use   the\noptions.',
          createdAt: 0,
          url: null,
        },
        { id: 'd', author: 'ana', authorAvatar: null, body: 'OK', createdAt: 0, url: null },
      ],
    });
    const threads = [
      thread('a', 'api/Orders.cs', 3),
      thread('b', 'api/Orders.cs', 9),
      thread('c', 'web/x.ts', 1),
      thread('d', 'api/Old.cs', 2, true),
      thread('e', 'api/File.cs', null),
    ];
    const byFile = threadsByFile(threads, 'api');
    expect([...byFile.keys()]).toEqual(['Orders.cs']);
    expect(byFile.get('Orders.cs')!.map((th) => th.id)).toEqual(['a', 'b']);
    expect(threadsByFile(threads, '').size).toBe(2);
    expect(threadSummary(threads[0])).toBe('lea: Use the options. (+1)');
  });
});

describe('webhooks', () => {
  it('notifies the end of builds, tests and debug sessions only', () => {
    expect(eventOf({ key: 'build', kind: 'build' })).toBe('build');
    expect(eventOf({ key: 'test:p', kind: 'task' })).toBe('test');
    expect(eventOf({ key: 'npm:x', kind: 'task' })).toBeNull();
    expect(justEnded('running', 'failed')).toBe(true);
    expect(justEnded(undefined, 'failed')).toBe(false);
    expect(justEnded('failed', 'failed')).toBe(false);
    const n = notificationOf(
      { key: 'build', kind: 'build', label: 'Build Shop.sln', status: 'failed', durationMs: 4200 },
      'Shop',
      t,
    )!;
    expect(n.event).toBe('build');
    expect(n.title).toContain('Build Shop.sln');
    expect(n.text).toContain('4');
  });
});

describe('accounts', () => {
  it('proposes the hosting and keeps the user name', () => {
    expect(proposedDeployment('acme.atlassian.net', 'server')).toBe('cloud');
    expect(proposedDeployment('', 'server')).toBe('server');
    expect(withAuthKind({ type: 'basic', username: 'me', token: 'x' }, 'bearer')).toEqual({
      type: 'bearer',
      token: '',
    });
    const jira = [{ ...newJiraSite(), id: 'j', baseUrl: 'https://acme.atlassian.net' }];
    expect(lenderFor({ baseUrl: 'https://ACME.atlassian.net/wiki' }, jira)?.id).toBe('j');
    expect(lenderFor({ baseUrl: 'https://other.atlassian.net' }, jira)).toBeNull();
    expect(
      editableWebhooks([
        {
          id: 'h',
          name: 'n',
          kind: 'slack',
          events: [],
          failuresOnly: false,
          enabled: true,
          host: 'x',
          hasUrl: true,
        },
      ])[0],
    ).toEqual({
      id: 'h',
      name: 'n',
      kind: 'slack',
      events: [],
      failuresOnly: false,
      enabled: true,
      host: 'x',
      url: '',
    });
  });

  it('translates every error code of the kit', () => {
    for (const language of ['fr', 'en', 'sr'] as const)
      for (const code of CONNECTOR_ERROR_CODES) {
        const key = `errors.${code}` as MessageKey;
        expect(translate(language, key), `${language}: ${code}`).not.toBe(key);
      }
    expect(describeError({ code: 'noSite', subject: 'jira' }, t)).toContain('jira');
  });
});

describe('demo engine', () => {
  it('simulates the integrations without a token', async () => {
    const config = await demoConnectors.getConfig('jira');
    expect(JSON.stringify(config)).not.toMatch(/"token":"[^"]/);
    expect(config.sites[0].auth).toMatchObject({ hasToken: true });
    const mine = await demoConnectors.jiraMyIssues({});
    expect(mine.issues.every((i) => i.assignee?.name === 'Ana Martin')).toBe(true);
    const found = await demoConnectors.jiraIssues({ keys: ['SHOP-142', 'NOPE-1'] });
    expect(found.map((i) => i.key)).toEqual(['SHOP-142']);
    const pr = await demoConnectors.githubPullRequest({ repo: 'contoso/shop', number: 57 });
    expect(pr.threads.length).toBeGreaterThan(0);
    await expect(demoConnectors.githubPullRequests({ repo: 'x/y' })).rejects.toMatchObject({
      code: 'notFound',
    });
    const log = await demoConnectors.githubJobLog({ repo: 'contoso/shop', jobId: 94122 });
    expect(log.entries.some((e) => e.code === 'CS1503')).toBe(true);
    const sent = await demoConnectors.sendWebhooks('/demo/contoso-shop', {
      event: 'build',
      status: 'succeeded',
      title: 'x',
      text: '',
      workspace: 'w',
      durationMs: null,
    });
    // The team webhook only wants failures.
    expect(sent).toEqual([]);
  });
});

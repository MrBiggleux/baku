// The pure parts of the built-in connector plugins (issue #56, from the integrations of #49):
// Jira items, details and branch names, the batched lookup of the editor, the GitHub
// repository of a workspace, review threads and CI locations, the webhooks of an ending; their
// texts in the three languages and the translations of the kit's error codes.
import { CONNECTOR_ERROR_CODES, type JiraIssue, type PrThread } from '@bestiaire/connectors';
import { describe, expect, it, vi } from 'vitest';
import { describeError, t, translate, type MessageKey } from '../../i18n';
import { bodyMarkdown, pageItem } from './confluence/main';
import { ciPathToWorkspace, editorThreads, logLines, workspaceRepo } from './github/main';
import { branchName, detailMarkdown, issueHover, issueItem } from './jira/main';
import { createLookup } from './shared';
import { buildEnding, message, targets, testsEnding, type Hook } from './webhooks/main';

const texts = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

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

describe('Jira plugin', () => {
  it('builds branch names, items, hovers and details', () => {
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
    expect(item).toMatchObject({ id: 'SHOP-142', badge: { tone: 'info' }, detail: true });
    expect(issueHover(issue('SHOP-1', 'A *bold* [link]'), texts)).toContain(
      'A \\*bold\\* \\[link\\]',
    );
    const md = detailMarkdown(
      {
        issue: issue('SHOP-1'),
        description: '## Criteria',
        transitions: [],
        comments: {
          startAt: 0,
          total: 3,
          nextStartAt: 2,
          comments: [
            {
              id: 'c',
              author: { name: 'Léa', avatarUrl: null },
              body: 'OK',
              created: null,
              updated: null,
              url: '',
            },
          ],
        },
      },
      texts,
      'en',
    );
    expect(md).toContain('## Criteria');
    expect(md).toContain('**Léa**');
    expect(md).toContain('moreComments {"count":2}');
  });

  it('batches and caches the lookups, missing issues included', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async (keys: string[]) =>
      keys.filter((k) => k !== 'NOPE-1').map((k) => issue(k)),
    );
    const lookup = createLookup(fetch, (i) => i.key, { delay: 50 });
    const a = lookup(['SHOP-1', 'NOPE-1']);
    const b = lookup(['SHOP-2']);
    await vi.advanceTimersByTimeAsync(60);
    const [first, second] = await Promise.all([a, b]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0].sort()).toEqual(['NOPE-1', 'SHOP-1', 'SHOP-2']);
    expect(first.get('SHOP-1')?.key).toBe('SHOP-1');
    expect(first.get('NOPE-1')).toBeNull();
    expect(second.get('SHOP-2')?.key).toBe('SHOP-2');
    // Cached: no second request, the missing key neither; cleared when the settings change.
    await lookup(['SHOP-1', 'NOPE-1']);
    expect(fetch).toHaveBeenCalledTimes(1);
    lookup.clear();
    const again = lookup(['SHOP-1']);
    await vi.advanceTimersByTimeAsync(60);
    await again;
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('Confluence plugin', () => {
  it('shows the excerpt of a search and the body read-only', () => {
    const item = pageItem(
      {
        id: '1',
        siteId: 's',
        siteName: 'S',
        url: 'https://x/wiki/1',
        title: 'Orders API',
        kind: 'page',
        space: { key: 'ENG', name: 'Engineering' },
        author: 'Ana',
        modified: null,
        version: 1,
        excerpt: 'pageSize   between 1 and 100',
      },
      'en',
    );
    expect(item.description).toBe('Engineering · pageSize between 1 and 100');
    expect(
      bodyMarkdown(
        {
          id: '1',
          siteId: 's',
          title: 'Orders',
          kind: 'page',
          url: 'https://x/wiki/1',
          version: 1,
          spaceKey: 'ENG',
          markdown: '# Body',
        },
        'Read-only',
      ),
    ).toContain('_Read-only_');
  });
});

describe('GitHub plugin', () => {
  it('reads the repository of a workspace', () => {
    const remotes = [
      { name: 'github', url: 'git@ghe.contoso.test:team/shop.git' },
      { name: 'origin', url: 'https://dev.azure.com/c/p/_git/shop' },
    ];
    expect(workspaceRepo(undefined, remotes, [])).toBeNull();
    expect(
      workspaceRepo(undefined, remotes, [{ id: 'a', server: 'https://ghe.contoso.test' }]),
    ).toBe('team/shop');
    expect(
      workspaceRepo(undefined, [{ name: 'origin', url: 'git@github.com:contoso/shop.git' }], []),
    ).toBe('contoso/shop');
    expect(workspaceRepo('acme/api', remotes, [])).toBe('acme/api');
  });

  it('maps CI locations and review threads to the workspace', () => {
    expect(ciPathToWorkspace('/home/runner/work/shop/shop/src/Api/X.cs', '')).toBe('src/Api/X.cs');
    expect(ciPathToWorkspace('D:/a/work/shop/shop/api/X.cs', 'api')).toBe('X.cs');
    expect(ciPathToWorkspace('/usr/lib/x.h', '')).toBeNull();
    expect(
      logLines(
        [
          { text: 'e', file: '/home/runner/work/s/s/api/X.cs', line: 3 },
          { text: 'x', file: '/opt/y' },
        ],
        'api',
      ),
    ).toEqual([{ text: 'e', file: 'X.cs', line: 3 }, { text: 'x' }]);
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
          body: 'Use the options.',
          createdAt: 0,
          url: null,
        },
      ],
    });
    const threads = [
      thread('a', 'api/Orders.cs', 3),
      thread('b', 'web/x.ts', 1),
      thread('c', 'api/Old.cs', 2, true),
      thread('d', 'api/File.cs', null),
    ];
    expect(editorThreads(threads, 'api')).toEqual([
      {
        id: 'a',
        path: 'Orders.cs',
        line: 3,
        endLine: 3,
        resolved: false,
        canReply: true,
        canResolve: true,
        comments: [
          {
            id: 'c',
            author: 'lea',
            bodyMarkdown: 'Use the options.',
            date: '1970-01-01T00:00:00.000Z',
          },
        ],
      },
    ]);
    expect(editorThreads(threads, '')).toHaveLength(2);
  });
});

describe('webhooks plugin', () => {
  const hooks: Hook[] = [
    { id: 'all', build: true, tests: true },
    { id: 'failures', build: true, failuresOnly: true, workspace: 'C:\\Work\\Shop.sln' },
    { id: 'off', build: true, enabled: false },
    { id: 'debug', debug: true },
  ];
  const build = (status: 'succeeded' | 'failed', workspacePath: string | null) =>
    buildEnding(
      {
        workspace: 'Shop',
        workspacePath,
        action: 'build',
        target: 'Shop.sln',
        status,
        errors: 1,
        warnings: 0,
        durationMs: 4200,
      },
      texts,
    );

  it('sends to the webhooks of the event, the workspace and the status', () => {
    expect(targets(hooks, build('succeeded', 'c:/work/shop.sln')).map((h) => h.id)).toEqual([
      'all',
    ]);
    expect(targets(hooks, build('failed', 'c:/work/shop.sln')).map((h) => h.id)).toEqual([
      'all',
      'failures',
    ]);
    expect(targets(hooks, build('failed', '/other.sln')).map((h) => h.id)).toEqual(['all']);
    const tests = testsEnding(
      { workspace: 'Shop', passed: 3, failed: 1, skipped: 0, durationMs: 100, cancelled: false },
      texts,
    );
    expect(tests.status).toBe('failed');
    expect(targets(hooks, tests).map((h) => h.id)).toEqual(['all']);
  });

  it('builds the kit’s message with Baku’s context', () => {
    const sent = message(build('failed', null), texts);
    expect(sent.level).toBe('error');
    expect(sent.source).toBe('Baku');
    expect(sent.context).toEqual({
      event: 'build',
      status: 'failed',
      workspace: 'Shop',
      durationMs: 4200,
    });
    expect(sent.facts.map((f) => f.name)).toContain('fact.duration');
  });
});

describe('texts', () => {
  it('translates every error code of the kit', () => {
    for (const language of ['fr', 'en', 'sr'] as const)
      for (const code of CONNECTOR_ERROR_CODES) {
        const key = `errors.${code}` as MessageKey;
        expect(translate(language, key), `${language}: ${code}`).not.toBe(key);
      }
    expect(describeError({ code: 'noSite', subject: 'jira' }, t)).toContain('jira');
  });

  it('gives every text of the plugins in the three languages', () => {
    const files = import.meta.glob(
      '../../../src-tauri/resources/plugins/{jira,confluence,github,webhooks}/**/*.json',
      {
        eager: true,
        import: 'default',
      },
    ) as Record<string, Record<string, unknown>>;
    const sources = import.meta.glob('./*/main.ts', {
      eager: true,
      query: '?raw',
      import: 'default',
    }) as Record<string, string>;
    for (const name of ['jira', 'confluence', 'github', 'webhooks']) {
      const base = `../../../src-tauri/resources/plugins/${name}`;
      const en = files[`${base}/locales/en.json`] as Record<string, string>;
      for (const language of ['fr', 'sr'])
        expect(
          Object.keys(files[`${base}/locales/${language}.json`]).sort(),
          `${name} ${language}`,
        ).toEqual(Object.keys(en).sort());
      // Every `%key%` of the manifest and every literal `t('key')` of the source exists.
      const manifest = JSON.stringify(files[`${base}/baku-plugin.json`]);
      for (const [, key] of manifest.matchAll(/"%([^%"]+)%"/g))
        expect(en, `${name}: ${key}`).toHaveProperty([key]);
      for (const [, key] of sources[`./${name}/main.ts`].matchAll(/\bt\('([^']+)'/g))
        expect(en, `${name}: ${key}`).toHaveProperty([key]);
    }
  });
});

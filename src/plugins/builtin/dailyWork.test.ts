// The pure parts of the connector plugins in daily work (issue #74): durations, issues from the
// editor, relations and sprints of Jira, the page tree of Confluence, GitHub references, the
// workspace binding, a failed task's webhook and the key of the commit message.
import type { JiraBoard, JiraIssue } from '@bestiaire/connectors';
import { describe, expect, it } from 'vitest';
import { withIssueKey } from '../../lib/ai/commitKey';
import { onSite, spaceOptions, treeItem } from './confluence/main';
import { referenceOf } from './github/main';
import {
  issueFromEditor,
  jiraDuration,
  projectOf,
  relationsMarkdown,
  sprintItems,
} from './jira/main';
import { boundSite, parseBinding, sizeText } from './shared';
import { taskEnding, targets, type Hook } from './webhooks/main';

const texts = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

const issue = (key: string, status = 'To Do'): JiraIssue => ({
  key,
  siteId: 's',
  siteName: 'S',
  url: `https://x.atlassian.net/browse/${key}`,
  summary: `Summary of ${key}`,
  status: { name: status, category: status === 'Done' ? 'done' : 'new' },
  issueType: { name: 'Sub-task', iconUrl: null },
  priority: null,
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

describe('Jira in daily work', () => {
  it('reads durations in Jira’s format', () => {
    expect(jiraDuration('1h 30m')).toBe('1h 30m');
    expect(jiraDuration('1h30m')).toBe('1h 30m');
    expect(jiraDuration(' 1,5h ')).toBe('1.5h');
    expect(jiraDuration('45')).toBe('45m');
    expect(jiraDuration('2d')).toBe('2d');
    for (const bad of ['', 'soon', '0m', '1x', 'h1', '0'])
      expect(jiraDuration(bad), bad).toBeNull();
  });

  it('drafts an issue from a TODO or a selection', () => {
    const at = { path: 'src/Orders.cs', line: 12, selection: '' };
    expect(
      issueFromEditor({ ...at, lineText: '    // TODO(ana): clamp pageSize to 100 */' }, texts),
    ).toEqual({
      summary: 'clamp pageSize to 100',
      description: 'fromTodo {"place":"`src/Orders.cs:12`"}',
    });
    const selected = issueFromEditor(
      { ...at, lineText: 'x', selection: '// Totals ignore discounts\nvar total = 0;' },
      texts,
    );
    expect(selected.summary).toBe('Totals ignore discounts');
    expect(selected.description).toContain('```\n// Totals ignore discounts\nvar total = 0;\n```');
    expect(issueFromEditor(null, texts)).toEqual({ summary: '', description: '' });
    expect(projectOf('SHOP-142')).toBe('SHOP');
  });

  it('shows the parent, sub-tasks, linked issues and attachments', () => {
    const md = relationsMarkdown(
      {
        issue: issue('SHOP-142'),
        description: null,
        comments: { comments: [], startAt: 0, total: 0, nextStartAt: null },
        transitions: [],
        parent: issue('SHOP-100'),
        subtasks: [issue('SHOP-152', 'Done')],
        links: [{ id: '1', relation: 'blocks', issue: issue('SHOP-139') }],
        attachments: [
          {
            id: '1',
            filename: 'trace [1].har',
            size: 48_213,
            mimeType: null,
            created: null,
            author: { name: 'Léa', avatarUrl: null },
            url: 'https://x.atlassian.net/secure/attachment/1/trace.har',
          },
        ],
      },
      texts,
      'en',
    );
    expect(md).toContain('parent [SHOP-100](https://x.atlassian.net/browse/SHOP-100)');
    expect(md).toContain('#### subtasks {"count":1}');
    expect(md).toContain(
      '- [SHOP-152](https://x.atlassian.net/browse/SHOP-152) Summary of SHOP-152 · _Done_',
    );
    expect(md).toContain('- blocks [SHOP-139]');
    expect(md).toContain(
      '[trace \\[1\\].har](https://x.atlassian.net/secure/attachment/1/trace.har) · 47 kB · Léa',
    );
    expect(sizeText(512, 'en')).toBe('512 B');
    expect(sizeText(2.5 * 1024 * 1024, 'fr')).toBe('2,5 MB');
  });

  it('draws the active sprint as its columns and issues', () => {
    const board: JiraBoard = {
      id: 7,
      name: 'SHOP board',
      kind: 'scrum',
      sprint: { id: 31, name: 'Sprint 31', endDate: null },
      columns: [
        { name: 'To Do', issues: [issue('SHOP-1')] },
        { name: 'Done', issues: [] },
      ],
      truncated: false,
    };
    const [sprint] = sprintItems(board, texts, 'en');
    expect(sprint).toMatchObject({ id: 'sprint:31', label: 'Sprint 31', icon: 'clock' });
    const columns = sprint.children as { label: string; children: { id: string }[] }[];
    expect(columns.map((c) => c.label)).toEqual(['To Do', 'Done']);
    expect(columns[0].children[0].id).toBe('SHOP-1');
    expect(sprintItems({ ...board, sprint: null }, texts, 'en')).toEqual([]);
    expect(sprintItems({ ...board, kind: 'kanban', sprint: null }, texts, 'en')).toHaveLength(2);
  });
});

describe('the workspace binding', () => {
  it('reads .baku/integrations.json leniently', () => {
    expect(
      parseBinding(
        '{ "jira": { "site": "Contoso", "projects": ["shop", "PAY", "shop", 3] }, "confluence": { "spaces": ["ENG"] } }',
      ),
    ).toEqual({
      jira: { site: 'Contoso', projects: ['SHOP', 'PAY'] },
      confluence: { site: undefined, spaces: ['ENG'] },
    });
    const empty = {
      jira: { site: undefined, projects: [] },
      confluence: { site: undefined, spaces: [] },
    };
    expect(parseBinding('not json')).toEqual(empty);
    expect(parseBinding(null)).toEqual(empty);
    expect(parseBinding('[1, 2]')).toEqual(empty);
  });

  it('finds the bound site by id, name or address', () => {
    const sites = [
      { id: 'a', name: 'Acme', baseUrl: 'https://acme.atlassian.net' },
      { id: 'b', name: 'Internal', baseUrl: 'https://jira.corp.test/jira' },
    ];
    expect(boundSite(sites, 'b')).toBe('b');
    expect(boundSite(sites, 'acme')).toBe('a');
    expect(boundSite(sites, 'https://jira.corp.test')).toBe('b');
    expect(boundSite(sites, 'jira.corp.test')).toBe('b');
    expect(boundSite(sites, 'other')).toBeUndefined();
    expect(boundSite(sites, undefined)).toBeUndefined();
  });
});

describe('Confluence and GitHub links', () => {
  it('offers the bound spaces first and pages with children to expand', () => {
    const spaces = [
      { key: 'OPS', name: 'Operations', kind: 'global', url: '' },
      { key: 'ENG', name: 'Engineering', kind: 'global', url: '' },
    ];
    expect(spaceOptions(spaces, ['eng', 'GONE']).map((o) => o.value)).toEqual([
      'ENG',
      'GONE',
      'OPS',
    ]);
    const item = treeItem(
      {
        id: '1',
        siteId: 's',
        siteName: 'S',
        url: 'https://x/wiki/spaces/ENG/pages/1',
        title: 'Orders API',
        kind: 'page',
        space: null,
        author: 'Marko',
        modified: null,
        version: 1,
        hasChildren: true,
      },
      'en',
    );
    expect(item).toMatchObject({ id: '1', children: true, description: 'Marko', detail: true });
  });

  it('only resolves the links of the configured sites', () => {
    const sites = [{ id: 'w', baseUrl: 'https://acme.atlassian.net/wiki' }];
    expect(onSite('https://acme.atlassian.net/wiki/spaces/ENG/pages/1', sites)).toBe(true);
    expect(onSite('https://evil.test/wiki/spaces/ENG/pages/1', sites)).toBe(false);
    expect(onSite('not a url', sites)).toBe(false);
  });

  it('reads GitHub references against the workspace’s repository', () => {
    expect(referenceOf('#61', 'contoso/shop')).toEqual({ repo: 'contoso/shop', number: 61 });
    expect(referenceOf('octo/kit#7', 'contoso/shop')).toEqual({ repo: 'octo/kit', number: 7 });
    expect(referenceOf('#61', null)).toBeNull();
    expect(referenceOf('nothing', 'contoso/shop')).toBeNull();
  });
});

describe('a failed task and the commit message', () => {
  it('sends a failed task to the webhooks that follow tasks', () => {
    const failed = taskEnding(
      { workspace: 'Shop', workspacePath: '/w', label: 'npm: test', exitCode: 1 },
      texts,
    );
    expect(failed).toMatchObject({ event: 'task', status: 'failed', what: 'npm: test' });
    expect(failed.facts).toEqual([['fact.exitCode', '1']]);
    expect(taskEnding({ workspace: 'Shop', label: 'x', exitCode: null }, texts).status).toBe(
      'stopped',
    );
    const hooks: Hook[] = [
      { id: 'tasks', tasks: true, failuresOnly: true },
      { id: 'builds', build: true },
    ];
    expect(targets(hooks, failed).map((h) => h.id)).toEqual(['tasks']);
    expect(targets(hooks, { ...failed, status: 'succeeded' })).toEqual([]);
  });

  it('puts the Jira key of the branch in the commit message', () => {
    const branch = 'feature/SHOP-142-order-paging';
    expect(withIssueKey('feat(orders): paginate the API', branch)).toBe(
      'feat(orders): paginate the API\n\nRefs: SHOP-142',
    );
    expect(withIssueKey('feat(orders): paginate\n\nBody.\n\nCloses #61', branch)).toBe(
      'feat(orders): paginate\n\nBody.\n\nCloses #61\nRefs: SHOP-142',
    );
    expect(withIssueKey('SHOP-142 feat: paginate', branch)).toBe('SHOP-142 feat: paginate');
    expect(withIssueKey('fix: x', 'main')).toBe('fix: x');
  });
});

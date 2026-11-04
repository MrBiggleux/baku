// End to end in demo mode (issue #56): the built-in Jira, Confluence, GitHub and webhooks plugins,
// their real bundles (src-tauri/resources/plugins/), through the demo engine (their services
// simulated by demoConnectors.ts), the manager and a worker run in process: views with their
// bar, details with buttons, the Jira writes (status, comment), editor patterns, review
// threads, a decoded Actions log, webhooks on events, and the move of the old integrations.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ItemDetail, ViewData } from '@baku/plugin-api';
import { backend } from '../../lib/backend';
import { useOutput } from '../../store/output';
import { useWorkspace } from '../../store/workspace';
import { commentAiContext, fetchAiContext, searchAiContext } from '../aiContext';
import { inProcessWorker } from '../inProcessWorker';
import {
  dispatchEvent,
  pluginRequest,
  refresh,
  runPluginCommand,
  setWorkerFactory,
  stopPlugin,
} from '../manager';
import { enabledIntegrations } from '../migrate';
import { useEditorContributions, usePluginDialogs, usePlugins } from '../store';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(20);
  expect(check()).toBe(true);
}
const tabId = () => useWorkspace.getState().activeId;
const lines = (key: string) =>
  useOutput.getState().tabs[tabId()]?.channels.find((c) => c.key === key)?.lines ?? [];

const data = (id: string, view: string, query = { choices: {}, search: '' }, parent?: string) =>
  pluginRequest(id, `onView:${view}`, (r) =>
    r.request('view.data', { view, query, ...(parent ? { parent } : {}) }),
  ) as Promise<ViewData>;
const detail = (id: string, view: string, item: string) =>
  pluginRequest(id, `onView:${view}`, (r) => r.request('view.detail', { view, item })) as Promise<
    Exclude<ItemDetail, string>
  >;
const action = (id: string, view: string, item: string, act: string) =>
  pluginRequest(id, `onView:${view}`, (r) =>
    r.request('view.action', { view, item, action: act }, { timeoutMs: 0 }),
  );
const items = (d: ViewData) => (d.kind === 'tree' ? d.items : []);

describe('built-in connector plugins in demo mode', () => {
  beforeAll(async () => {
    setWorkerFactory(inProcessWorker);
    await useWorkspace.getState().open(SHOP);
    for (const id of ['baku.jira', 'baku.confluence', 'baku.github', 'baku.webhooks'])
      await backend.plugins.setEnabled(id, null, true, true);
    await refresh();
  });
  afterAll(async () => {
    for (const id of ['baku.jira', 'baku.confluence', 'baku.github', 'baku.webhooks']) {
      await stopPlugin(id);
      await backend.plugins.setEnabled(id, null, false, false);
    }
  });

  it('Jira: my issues with the branch issue first, a JQL query, the saved filters', async () => {
    const mine = await data('baku.jira', 'issues');
    const list = items(mine);
    expect(list[0]).toMatchObject({ id: 'branch:SHOP-142', icon: 'git-branch' });
    expect(list.slice(1).every((i) => !i.id.startsWith('branch:'))).toBe(true);
    expect(list.find((i) => i.id === 'SHOP-142')?.badge).toEqual({
      text: 'In Progress',
      tone: 'info',
    });
    const toolbar = mine.kind === 'tree' ? mine.toolbar : undefined;
    expect(toolbar?.choices?.[0].options.map((o) => o.value)).toContain('filter:10002');
    const bugs = await data('baku.jira', 'issues', {
      choices: { mode: 'filter:10002' },
      search: '',
    });
    expect(
      items(bugs)
        .filter((i) => !i.id.startsWith('branch:'))
        .every((i) => /Bug/.test(i.description ?? '')),
    ).toBe(true);
    const jql = await data('baku.jira', 'issues', {
      choices: { mode: 'jql' },
      search: 'status = "Done"',
    });
    expect(items(jql).some((i) => i.id === 'SHOP-128')).toBe(true);
  });

  it('Jira: detail with buttons, a transition and a comment', async () => {
    const shown = await detail('baku.jira', 'issues', 'SHOP-142');
    expect(shown.markdown).toContain('Acceptance criteria');
    expect(shown.markdown).toContain('**Léa Dubois**');
    expect(shown.actions?.map((a) => a.id)).toEqual([
      'transition',
      'assign',
      'comment',
      'logWork',
      'subtask',
      'branch',
      'open',
    ]);
    // "Change status…": the plugin's pick, answered here as the user would.
    const answer = usePluginDialogs.subscribe((s) => {
      if (s.pick) s.pick.resolve(s.pick.items.find((i) => i.label === 'Ready for review')!.id);
      if (s.input) s.input.resolve('Ready: `pageSize` up to **100**.');
    });
    await action('baku.jira', 'issues', 'SHOP-142', 'transition');
    await action('baku.jira', 'issues', 'SHOP-142', 'comment');
    answer();
    const after = await detail('baku.jira', 'issues', 'SHOP-142');
    expect(after.markdown).toContain('**In Review**');
    expect(after.markdown).toContain('Ready: `pageSize` up to **100**.');
  });

  it('Jira: a transition with fields Baku does not fill offers to open Jira', async () => {
    const asked: string[] = [];
    const answer = usePluginDialogs.subscribe((s) => {
      if (s.pick) s.pick.resolve(s.pick.items.find((i) => i.label === 'Done')!.id);
    });
    const { answer: reply, useConfirmations } = await import('../../lib/confirm');
    const confirm = useConfirmations.subscribe((s) => {
      if (s.pending) {
        asked.push(s.pending.message ?? '');
        queueMicrotask(() => reply(false));
      }
    });
    await action('baku.jira', 'issues', 'SHOP-147', 'transition');
    answer();
    confirm();
    expect(asked[0]).toContain('Resolution');
  });

  it('Jira: only existing keys are links, with a hover card', async () => {
    const real = await pluginRequest('baku.jira', 'editorPattern', (r) =>
      r.request('editor.verify', { pattern: 'issueKey', matches: ['SHOP-142', 'UTF-8', 'NOPE-1'] }),
    );
    expect(real).toEqual(['SHOP-142']);
    const hover = await pluginRequest('baku.jira', 'editorPattern', (r) =>
      r.request('editor.hover', { pattern: 'issueKey', match: 'SHOP-142', path: 'x.cs', line: 1 }),
    );
    expect(hover).toContain('Paginate the orders API');
    const link = await pluginRequest('baku.jira', 'editorPattern', (r) =>
      r.request('editor.link', { pattern: 'issueKey', match: 'SHOP-142' }),
    );
    expect(link).toEqual({ command: 'openIssue', args: 'SHOP-142' });
    await runPluginCommand('baku.jira', 'openIssue', 'SHOP-142');
    await until(() => usePlugins.getState().reveal?.item === 'SHOP-142');
  });

  it('Jira: issues for the AI panel (API 1.2): the branch first, a key, JQL, a comment', async () => {
    const suggested = await searchAiContext('baku.jira', 'issues', '');
    expect(suggested[0]).toMatchObject({ id: 'SHOP-142', icon: 'issue' });
    expect(new Set(suggested.map((i) => i.id)).size).toBe(suggested.length);
    expect((await searchAiContext('baku.jira', 'issues', 'shop-147')).map((i) => i.id)).toEqual([
      'SHOP-147',
    ]);
    const jql = await searchAiContext('baku.jira', 'issues', 'jql: project = SHOP');
    expect(jql.length).toBeGreaterThan(0);
    const doc = await fetchAiContext('baku.jira', 'issues', 'SHOP-142');
    expect(doc.title).toMatch(/^SHOP-142 /);
    expect(doc.markdown).toContain('SHOP-142');
    const posted = await commentAiContext('baku.jira', 'issues', 'SHOP-142', '**Review**: 3 / 7');
    expect(posted?.url).toMatch(/SHOP-142/);
  });

  it('Confluence: a search with excerpts and a page body', async () => {
    const found = await data('baku.confluence', 'pages', { choices: {}, search: 'pagination' });
    const page = items(found)[0];
    expect(page).toMatchObject({ id: '9001', label: 'Orders API' });
    expect(page.description).toContain('…');
    const body = await detail('baku.confluence', 'pages', '9001');
    expect(body.markdown).toContain('| Method | Path | Description |');
  });

  it('GitHub: pull requests, review threads in the editor, a decoded Actions log', async () => {
    const pulls = await data('baku.github', 'github');
    expect(items(pulls)[0]).toMatchObject({ id: 'pr:57' });
    const pr = await detail('baku.github', 'github', 'pr:57');
    expect(pr.actions?.[0].id).toBe('showThreads');
    await action('baku.github', 'github', 'pr:57', 'showThreads');
    const threads = () => useEditorContributions.getState().threads['baku.github'] ?? [];
    await until(() => threads().length > 0);
    expect(threads()[0]).toMatchObject({
      path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      line: 15,
      canReply: true,
      canResolve: true,
    });
    await pluginRequest('baku.github', 'onCommand:resolve', (r) =>
      r.request('comments.resolve', { thread: 'T1', resolved: true }, { timeoutMs: 0 }),
    );
    await until(() => threads().find((t) => t.id === 'T1')?.resolved === true);

    const runs = await data('baku.github', 'github', { choices: { tab: 'actions' }, search: '' });
    const failed = items(runs).find((r) => r.id === 'run:9412')!;
    expect(failed.badge?.tone).toBe('danger');
    const jobs = await data('baku.github', 'github', { choices: {}, search: '' }, 'run:9412');
    const dotnet = items(jobs).find((j) => j.label.startsWith('dotnet'))!;
    await action('baku.github', 'github', dotnet.id, 'log');
    const log = () => lines('plugin:baku.github:actions');
    await until(() => log().some((l) => l.code === 'CS1503'));
    expect(log().find((l) => l.code === 'CS1503')).toMatchObject({
      level: 'ERROR',
      file: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      line: 27,
    });
  });

  it('webhooks: a failed build of the workspace is sent, a success is not', async () => {
    const sent: string[] = [];
    const original = backend.plugins.serviceCall;
    backend.plugins.serviceCall = async (call, service, method, params, requestId) => {
      if (service === 'webhooks') sent.push(JSON.stringify(params));
      return original(call, service, method, params, requestId);
    };
    try {
      const build = (status: 'succeeded' | 'failed') =>
        dispatchEvent('build.finished', {
          workspace: 'Contoso.Shop',
          workspacePath: ROOT,
          action: 'build',
          target: 'Contoso.Shop.sln',
          status,
          errors: status === 'failed' ? 2 : 0,
          warnings: 0,
          durationMs: 4200,
        });
      build('succeeded');
      build('failed');
      await until(() => sent.length === 1);
      const params = JSON.parse(sent[0]);
      expect(params.hook).toBe('team');
      expect(params.message).toMatchObject({ level: 'error', source: 'Baku' });
      expect(params.message.context).toMatchObject({ event: 'build', status: 'failed' });
    } finally {
      backend.plugins.serviceCall = original;
    }
  });

  it('moves the integrations turned on in #49 to the plugins', () => {
    const stored = JSON.stringify({
      state: { enabled: { jira: true, confluence: false, github: true, webhooks: true } },
      version: 1,
    });
    expect(enabledIntegrations(stored)).toEqual(['baku.jira', 'baku.github', 'baku.webhooks']);
    expect(enabledIntegrations('not json')).toEqual([]);
    expect(enabledIntegrations(null)).toEqual([]);
  });
});

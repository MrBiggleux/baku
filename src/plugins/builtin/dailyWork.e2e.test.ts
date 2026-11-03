// End to end in demo mode (issue #74): the built-in Jira, Confluence, GitHub and webhooks plugins
// in daily work, their real bundles through the demo engine: the workspace bound to SHOP and
// ENG (`.baku/integrations.json`), the active sprint, work logged, a sub-task and an issue from a
// TODO, the branch's issue in the status bar, the page tree and the spec of the branch's issue,
// GitHub references, a failed task's webhook, and plugin links in the Output.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ItemDetail, ViewData, ViewItem } from '@baku/plugin-api';
import { backend } from '../../lib/backend';
import { worklogs } from '../../lib/backend/demoConnectors';
import { useWorkspace } from '../../store/workspace';
import { inProcessWorker } from '../inProcessWorker';
import {
  dispatchEvent,
  pluginRequest,
  refresh,
  runPluginCommand,
  setWorkerFactory,
  stopPlugin,
} from '../manager';
import { usePluginDialogs, usePlugins } from '../store';
import { findTextLinks, resetTextLinks, verifyTexts } from '../textLinks';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const PLUGINS = ['baku.jira', 'baku.confluence', 'baku.github', 'baku.webhooks'];
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(20);
  expect(check()).toBe(true);
}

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

/** Answers the plugin's dialogs as the user would: picks by label, inputs in order. */
function answering(picks: string[], inputs: string[]) {
  return usePluginDialogs.subscribe((s) => {
    if (s.pick) {
      const label = picks.shift();
      const found = s.pick.items.find((i) => i.label === label) ?? s.pick.items[0];
      s.pick.resolve(found.id);
    }
    if (s.input) s.input.resolve(inputs.shift() ?? null);
  });
}

describe('connector plugins in daily work (demo mode)', () => {
  beforeAll(async () => {
    setWorkerFactory(inProcessWorker);
    await useWorkspace.getState().open(SHOP);
    for (const id of PLUGINS) await backend.plugins.setEnabled(id, null, true, true);
    await refresh();
  });
  afterAll(async () => {
    for (const id of PLUGINS) {
      await stopPlugin(id);
      await backend.plugins.setEnabled(id, null, false, false);
    }
  });

  it('Jira: the bound project first, then the active sprint by columns', async () => {
    const bound = await data('baku.jira', 'issues');
    const toolbar = bound.kind === 'tree' ? bound.toolbar : undefined;
    expect(toolbar?.choices?.[0]).toMatchObject({ value: 'project' });
    expect(items(bound)[0].id).toBe('branch:SHOP-142');
    const sprint = await data('baku.jira', 'issues', { choices: { mode: 'sprint' }, search: '' });
    const [current] = items(sprint);
    expect(current).toMatchObject({ id: 'sprint:31', icon: 'clock' });
    const columns = current.children as ViewItem[];
    expect(columns.map((c) => c.label)).toEqual(['To Do', 'In Progress', 'In Review', 'Done']);
    expect((columns[1].children as ViewItem[]).some((i) => i.id === 'SHOP-142')).toBe(true);
  });

  it('Jira: relations in the detail, work logged, a sub-task created', async () => {
    const shown = await detail('baku.jira', 'issues', 'SHOP-142');
    expect(shown.markdown).toContain('Clamp pageSize to 100 in the API');
    expect(shown.markdown).toContain('orders-page2.har');
    expect(shown.markdown).toContain('blocks [SHOP-139]');
    let answer = answering([], ['1h30', '1h 30m', 'Paging tests written.']);
    await action('baku.jira', 'issues', 'SHOP-142', 'logWork');
    answer();
    expect(worklogs['SHOP-142']).toEqual([
      { timeSpent: '1h 30m', comment: 'Paging tests written.' },
    ]);
    answer = answering([], ['Document the paging parameters']);
    await action('baku.jira', 'issues', 'SHOP-142', 'subtask');
    answer();
    const after = await detail('baku.jira', 'issues', 'SHOP-142');
    expect(after.markdown).toContain('Document the paging parameters');
    expect(usePlugins.getState().reveal?.item).toMatch(/^SHOP-\d+$/);
  });

  it('Jira: an issue from the TODO of the editor’s line, and the branch’s issue in the status bar', async () => {
    const answer = answering([], ['Clamp the page size']);
    await runPluginCommand('baku.jira', 'createIssue', {
      editor: {
        path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
        line: 18,
        lineText: '        // TODO: clamp the page size',
        selection: '',
      },
    });
    answer();
    const created = await detail('baku.jira', 'issues', usePlugins.getState().reveal!.item);
    expect(created.markdown).toContain('Clamp the page size');
    expect(created.markdown).toContain('OrdersController.cs:18');
    await until(() => !!usePlugins.getState().status['baku.jira\nissue']);
    expect(usePlugins.getState().status['baku.jira\nissue']).toMatchObject({
      text: 'SHOP-142',
      command: 'branchIssue',
    });
  });

  it('Confluence: the page tree of a bound space, recent pages, the spec of the branch', async () => {
    const tree = await data('baku.confluence', 'pages', { choices: { mode: 'tree' }, search: '' });
    const roots = items(tree);
    const toolbar = tree.kind === 'tree' ? tree.toolbar : undefined;
    expect(toolbar?.choices?.find((c) => c.id === 'space')?.value).toBe('ENG');
    const orders = roots.find((p) => p.label === 'Orders API')!;
    expect(orders.children).toBe(true);
    const children = await data(
      'baku.confluence',
      'pages',
      { choices: { mode: 'tree' }, search: '' },
      orders.id,
    );
    expect(items(children).map((p) => p.label)).toContain('Orders paging (SHOP-142)');
    const recent = await data('baku.confluence', 'pages', {
      choices: { mode: 'recent' },
      search: '',
    });
    expect(items(recent)[0].label).toBe('Orders paging (SHOP-142)');
    // Two pages name the key: the spec itself first, then the page that cites it.
    const answer = answering(['Orders paging (SHOP-142)'], []);
    await runPluginCommand('baku.confluence', 'openSpec');
    answer();
    await until(() => usePlugins.getState().reveal?.item === '9006');
  });

  it('links Jira keys and GitHub references outside the editor, once confirmed', async () => {
    resetTextLinks();
    const text = 'Fixes SHOP-142 and #61, not UTF-8 nor #999';
    await verifyTexts([text]);
    const linked = findTextLinks(text).map((l) => text.slice(l.start, l.end));
    expect(linked).toEqual(['SHOP-142', '#61']);
    const link = await pluginRequest('baku.github', 'editorPattern', (r) =>
      r.request('editor.link', { pattern: 'issueRef', match: '#61' }),
    );
    expect(link).toEqual({ url: 'https://github.com/contoso/shop/issues/61' });
  });

  it('webhooks: a failed task of the workspace is sent', async () => {
    const sent: string[] = [];
    const original = backend.plugins.serviceCall;
    backend.plugins.serviceCall = async (call, service, method, params, requestId) => {
      if (service === 'webhooks') sent.push(JSON.stringify(params));
      return original(call, service, method, params, requestId);
    };
    try {
      dispatchEvent('task.finished', {
        workspace: 'Contoso.Shop',
        workspacePath: ROOT,
        label: 'npm: lint',
        exitCode: 0,
      });
      dispatchEvent('task.finished', {
        workspace: 'Contoso.Shop',
        workspacePath: ROOT,
        label: 'npm: test',
        exitCode: 2,
      });
      await until(() => sent.length === 1);
      expect(JSON.parse(sent[0]).message.context).toMatchObject({
        event: 'task',
        status: 'failed',
      });
    } finally {
      backend.plugins.serviceCall = original;
    }
  });
});

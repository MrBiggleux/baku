// End to end in demo mode (issue #53): the sample "hello" plugin (examples/plugins/hello) and
// the demo analysis plugin, through the demo engine, the manager and a worker run in process.
import { beforeAll, describe, expect, it } from 'vitest';
import { backend } from '../lib/backend';
import { useCommandRegistry } from '../lib/commands';
import { useOutput } from '../store/output';
import { useWorkspace } from '../store/workspace';
import { useFindings } from './findings/store';
import { inProcessWorker } from './inProcessWorker';
import {
  dispatchEvent,
  pluginRequest,
  refresh,
  runPluginCommand,
  setWorkerFactory,
  stopPlugin,
} from './manager';
import { usePlugins } from './store';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const ROOT = '/demo/contoso-shop';
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(20);
  expect(check()).toBe(true);
}
const tabId = () => useWorkspace.getState().activeId;
const lines = (key: string) =>
  useOutput
    .getState()
    .tabs[tabId()]?.channels.find((c) => c.key === key)
    ?.lines.map((l) => l.text) ?? [];

describe('plugins in demo mode', () => {
  beforeAll(async () => {
    setWorkerFactory(inProcessWorker);
    await useWorkspace.getState().open(SHOP);
    await refresh();
  });

  it('lists the plugins disabled, and refuses them until approved', async () => {
    const ids = usePlugins.getState().list.plugins.map((p) => [p.manifest.id, p.active]);
    expect(ids).toEqual([
      ['baku.demo-analysis', false],
      ['example.hello', false],
    ]);
    await expect(
      backend.plugins.setEnabled('baku.demo-analysis', null, true, false),
    ).rejects.toMatchObject({ code: 'plugin-disabled' });
    await expect(
      backend.plugins.entry({ id: 'example.hello', workspace: SHOP, root: ROOT }),
    ).rejects.toMatchObject({ code: 'plugin-disabled' });
  });

  it('runs the sample plugin: command, output, status item, view, event', async () => {
    await backend.plugins.setEnabled('example.hello', null, true, true);
    await refresh();
    // Its command is in the palette, before the plugin is activated.
    const command = useCommandRegistry
      .getState()
      .commands.find((c) => c.id === 'plugin:example.hello:greet');
    expect(command).toBeDefined();
    expect(usePlugins.getState().runtime['example.hello']).toBeUndefined();

    await runPluginCommand('example.hello', 'greet');
    expect(usePlugins.getState().runtime['example.hello']?.state).toBe('active');
    await until(() => lines('plugin:example.hello:main').includes('Hello, Contoso.Shop!'));
    await until(() => usePlugins.getState().status['example.hello\ncount']?.text === 'Hello · 1');

    const view = await pluginRequest('example.hello', 'onView:greetings', (r) =>
      r.request('view.data', { view: 'greetings' }),
    );
    expect(view).toMatchObject({ kind: 'tree', items: [{ label: 'Hello, Contoso.Shop!' }] });

    dispatchEvent('build.finished', {
      workspace: 'Contoso.Shop',
      action: 'build',
      target: 'Contoso.Shop.sln',
      status: 'succeeded',
      errors: 0,
      warnings: 2,
      durationMs: 4000,
    });
    await until(() =>
      lines('plugin:example.hello:main').includes('Build of Contoso.Shop.sln: succeeded.'),
    );

    // Disabled: its worker stops and its status item goes.
    await backend.plugins.setEnabled('example.hello', null, false, false);
    await refresh();
    await until(() => !usePlugins.getState().status['example.hello\ncount']);
    expect(usePlugins.getState().runtime['example.hello']?.state).toBe('inactive');
  });

  it('publishes findings through a process and the sarif service', async () => {
    await backend.plugins.setEnabled('baku.demo-analysis', null, true, true);
    await refresh();
    await runPluginCommand('baku.demo-analysis', 'analyze');
    await until(
      () =>
        (useFindings.getState().roots[ROOT]?.collections['baku.demo-analysis/analysis']?.findings
          .length ?? 0) > 0,
      5000,
    );
    // An undeclared program is refused by the engine.
    await expect(
      backend.plugins.processStart({ id: 'baku.demo-analysis', workspace: SHOP, root: ROOT }, 't', {
        program: 'bash',
        args: [],
        env: {},
        secretEnv: {},
      }),
    ).rejects.toMatchObject({ code: 'plugin-denied', subject: 'bash' });
    await stopPlugin('baku.demo-analysis');
    expect(
      useFindings.getState().roots[ROOT]?.collections['baku.demo-analysis/analysis'],
    ).toBeUndefined();
  });
});

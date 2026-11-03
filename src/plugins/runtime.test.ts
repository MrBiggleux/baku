import { describe, expect, it, vi } from 'vitest';
import type { PluginError } from '@baku/plugin-api';
import { inProcessWorker } from './inProcessWorker';
import { compatibleApi, PluginRuntime, workerCode, type RuntimeOptions } from './runtime';

function runtime(source: string, extra: Partial<RuntimeOptions> = {}) {
  const failures: PluginError[] = [];
  const notes: [string, unknown][] = [];
  const handled: [string, unknown][] = [];
  const r = new PluginRuntime({
    id: 'acme.test',
    version: '1.0.0',
    language: 'en',
    messages: {},
    settings: {},
    source,
    createWorker: inProcessWorker,
    handle: async (method, params) => {
      handled.push([method, params]);
      if (method === 'secrets.has') return true;
      throw { code: 'plugin-denied', subject: method };
    },
    notify: (method, params) => notes.push([method, params]),
    onFailure: (e) => failures.push(e),
    timeouts: { ready: 500, activate: 500, request: 300, ping: 30 },
    ...extra,
  });
  return { r, failures, notes, handled };
}

const HELLO = `definePlugin({
  activate(baku) {
    baku.commands.register('greet', async () => {
      baku.output.append('hi');
      const has = await baku.secrets.has('token');
      try { await baku.network.fetch({ url: 'https://evil.dev' }); } catch (e) { return [has, e.code]; }
    });
    baku.commands.register('never', () => new Promise(() => {}));
  },
});`;

describe('PluginRuntime', () => {
  it('starts the worker, activates the plugin and routes requests both ways', async () => {
    const { r, notes, handled, failures } = runtime(HELLO);
    await r.start();
    expect(r.state).toBe('ready');
    await r.activate('onCommand:greet');
    expect(r.state).toBe('active');
    const result = await r.request('command.run', { command: 'greet' });
    // The host answered `secrets.has`, refused the fetch with a coded error.
    expect(result).toEqual([true, 'plugin-denied']);
    expect(notes).toContainEqual(['output.append', { channel: undefined, lines: ['hi'] }]);
    expect(handled.map(([m]) => m)).toEqual(['secrets.has', 'network.fetch']);
    expect(failures).toEqual([]);
    await r.stop();
    expect(r.state).toBe('stopped');
  });

  it('times out a request without stopping the plugin', async () => {
    const { r, failures } = runtime(HELLO);
    await r.start();
    await r.activate('x');
    await expect(
      r.request('command.run', { command: 'never' }, { timeoutMs: 50 }),
    ).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(r.state).toBe('active');
    expect(failures).toEqual([]);
    await r.stop();
  });

  it('cancels a request with an abort signal', async () => {
    const { r } = runtime(HELLO);
    await r.start();
    await r.activate('x');
    const controller = new AbortController();
    const pending = r.request('command.run', { command: 'never' }, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    await r.stop();
  });

  it('fails a plugin that throws while loading, or never defines itself', async () => {
    const crash = runtime('throw new Error("boom");');
    await expect(crash.r.start()).rejects.toMatchObject({ code: 'plugin-failed' });
    expect(crash.r.state).toBe('failed');
    expect(crash.failures[0].detail).toContain('boom');

    const silent = runtime('// no definePlugin', { timeouts: { ready: 50 } });
    await expect(silent.r.start()).rejects.toMatchObject({ code: 'plugin-failed' });
  });

  it('stops a hung worker (no answer to the pings) and rejects what was pending', async () => {
    // A worker that stops answering (as one stuck in a loop): the pings never reach it.
    const hanging: typeof inProcessWorker = (code, name) => {
      const worker = inProcessWorker(code, name);
      const post = worker.postMessage.bind(worker);
      worker.postMessage = (m) => {
        if ((m as { t: string }).t !== 'ping') post(m);
      };
      return worker;
    };
    const { r, failures } = runtime(HELLO, { createWorker: hanging });
    await r.start();
    await r.activate('x');
    const spinning = r.request('command.run', { command: 'never' }, { timeoutMs: 0 });
    await expect(spinning).rejects.toMatchObject({ code: 'plugin-failed' });
    expect(r.state).toBe('failed');
    expect(failures[0].detail).toContain('hung');
    await expect(r.request('command.run', { command: 'greet' })).rejects.toMatchObject({
      code: 'plugin-disabled',
    });
  });

  it('refuses a plugin built for another major version of the API', async () => {
    const { r } = runtime(`definePlugin({ apiVersion: '2.0.0', activate() {} });`);
    await expect(r.start()).rejects.toMatchObject({ code: 'plugin-incompatible' });
    expect(compatibleApi('1.2.0', '1.1.0')).toBe(true);
    expect(compatibleApi('1.0.0', '1.1.0')).toBe(false);
    expect(compatibleApi('1.0.0', undefined)).toBe(true);
  });

  it('builds the worker code: the boot first, then the plugin', () => {
    const code = workerCode(
      {
        id: 'a.b',
        version: '1.0.0',
        api: '1.0.0',
        protocol: 1,
        language: 'en',
        messages: {},
        settings: {},
        blocked: ['fetch'],
      },
      'definePlugin({ activate() {} });',
    );
    expect(code.startsWith('(function')).toBe(true);
    expect(code).toContain('"blocked":["fetch"]');
    expect(code).toContain('//# sourceURL=baku-plugin://a.b/main.js');
    vi.restoreAllMocks();
  });
});

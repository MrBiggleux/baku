import { describe, expect, it } from 'vitest';
import { BLOCKED_GLOBALS, bootWorker, type BootOptions, type WorkerScope } from './worker';
import { API_VERSION, PROTOCOL, type WorkerMessage } from './protocol';
import { definePlugin } from './index';

const options: BootOptions = {
  id: 'acme.test',
  version: '1.0.0',
  api: API_VERSION,
  protocol: PROTOCOL,
  language: 'en',
  messages: { hi: 'Hi {name}' },
  settings: { greeting: 'Hello' },
  blocked: BLOCKED_GLOBALS,
};

/** A fake worker scope whose network and storage are inherited, as in a real worker. */
function scope() {
  const sent: WorkerMessage[] = [];
  const listeners: ((e: { data: unknown }) => void)[] = [];
  const proto = { fetch: () => 'net', XMLHttpRequest: class {}, indexedDB: {}, caches: {} };
  const self = Object.create(proto) as WorkerScope & Record<string, unknown>;
  Object.assign(self, {
    postMessage: (m: unknown) => sent.push(m as WorkerMessage),
    addEventListener: (type: string, l: (e: { data: unknown }) => void) => {
      if (type === 'message') listeners.push(l);
    },
    setTimeout: (h: () => void, ms: number) => setTimeout(h, ms),
    navigator: { storage: {}, userAgent: 'test' },
  });
  const deliver = (data: unknown) => listeners.forEach((l) => l({ data }));
  return { self, sent, deliver };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('bootWorker', () => {
  it('is self-contained: it runs from its source text alone', () => {
    const fn = new Function(`return (${bootWorker.toString()})`)() as typeof bootWorker;
    const { self } = scope();
    expect(() => fn(self, options)).not.toThrow();
    expect(typeof self.definePlugin).toBe('function');
  });

  it('removes the network, the shared storage and the raw message channel', () => {
    const { self } = scope();
    bootWorker(self, options);
    expect(self.fetch).toBeUndefined();
    expect(self.XMLHttpRequest).toBeUndefined();
    expect(self.indexedDB).toBeUndefined();
    expect(self.caches).toBeUndefined();
    expect(self.postMessage).toBeUndefined();
    expect((self.navigator as Record<string, unknown>).storage).toBeUndefined();
    expect((self.navigator as Record<string, unknown>).userAgent).toBe('test');
    // Not writable back.
    expect(() => {
      'use strict';
      (self as Record<string, unknown>).fetch = () => 'again';
    }).toThrow();
  });

  it('answers the handshake, activates and serves requests both ways', async () => {
    const { self, sent, deliver } = scope();
    bootWorker(self, options);
    const define = self.definePlugin as (d: unknown) => void;
    let api: import('./api').Baku | undefined;
    define({
      activate(baku: import('./api').Baku) {
        api = baku;
        baku.commands.register('greet', (args) => `${baku.l10n.t('hi', { name: String(args) })}`);
      },
    });
    await tick();
    expect(sent[0]).toMatchObject({ t: 'ready', protocol: PROTOCOL, defined: true });
    deliver({ t: 'req', id: 1, method: 'activate', params: { reason: 'onCommand:greet' } });
    await tick();
    expect(sent).toContainEqual({ t: 'res', id: 1, ok: true, result: null });
    deliver({ t: 'req', id: 2, method: 'command.run', params: { command: 'greet', args: 'Ana' } });
    await tick();
    expect(sent).toContainEqual({ t: 'res', id: 2, ok: true, result: 'Hi Ana' });
    // Unknown command: a coded error.
    deliver({ t: 'req', id: 3, method: 'command.run', params: { command: 'nope' } });
    await tick();
    expect(sent).toContainEqual({
      t: 'res',
      id: 3,
      ok: false,
      error: { code: 'not-found', subject: 'nope', detail: undefined },
    });
    // The plugin asks the host; the host answers.
    const answer = api!.secrets.has('token');
    const request = sent.at(-1) as Extract<WorkerMessage, { t: 'req' }>;
    expect(request).toMatchObject({ t: 'req', method: 'secrets.has', params: { name: 'token' } });
    deliver({ t: 'res', id: request.id, ok: true, result: true });
    await expect(answer).resolves.toBe(true);
    // Settings follow the host.
    expect(api!.settings.get('greeting')).toBe('Hello');
    deliver({ t: 'note', method: 'settings.changed', params: { values: { greeting: 'Hey' } } });
    expect(api!.settings.get('greeting')).toBe('Hey');
    // Pings are answered.
    deliver({ t: 'ping', n: 4 });
    expect(sent.at(-1)).toEqual({ t: 'pong', n: 4 });
  });

  it('cancels requests in both directions', async () => {
    const { self, sent, deliver } = scope();
    bootWorker(self, options);
    let api: import('./api').Baku | undefined;
    let seen: import('./api').CancellationToken | undefined;
    (self.definePlugin as (d: unknown) => void)({
      activate(baku: import('./api').Baku) {
        api = baku;
        baku.views.register('slow', {
          data: (_parent, token) => {
            seen = token;
            return new Promise(() => {});
          },
        });
      },
    });
    deliver({ t: 'req', id: 1, method: 'activate', params: { reason: 'x' } });
    await tick();
    // The plugin cancels its own fetch: a `cancel` goes to the host, the promise rejects.
    const source = api!.cancellation.source();
    const fetching = api!.network.fetch({ url: 'https://api.github.com/' }, source.token);
    const request = sent.at(-1) as Extract<WorkerMessage, { t: 'req' }>;
    source.cancel();
    await expect(fetching).rejects.toMatchObject({ code: 'cancelled' });
    expect(sent.at(-1)).toEqual({ t: 'cancel', id: request.id });
    // The host cancels a request it made: the plugin's token says so.
    deliver({ t: 'req', id: 2, method: 'view.data', params: { view: 'slow' } });
    await tick();
    expect(seen?.cancelled).toBe(false);
    deliver({ t: 'cancel', id: 2 });
    expect(seen?.cancelled).toBe(true);
  });

  it('definePlugin of the package hands the plugin to the worker global', () => {
    const calls: unknown[] = [];
    const g = globalThis as { definePlugin?: (d: unknown) => unknown };
    g.definePlugin = (d) => calls.push(d);
    try {
      const declared = definePlugin({ activate() {} });
      expect(declared.apiVersion).toBe(API_VERSION);
      expect(calls).toHaveLength(1);
    } finally {
      delete g.definePlugin;
    }
  });
});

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

  it('serves the additions of API 1.1: bar of a view, threads resolved, matches verified', async () => {
    const { self, sent, deliver } = scope();
    bootWorker(self, options);
    let api: import('./api').Baku | undefined;
    (self.definePlugin as (d: unknown) => void)({
      activate(baku: import('./api').Baku) {
        api = baku;
        baku.views.register('issues', {
          data: (_parent, _token, query) => ({
            kind: 'tree',
            items: [{ id: query.choices.mode ?? 'none', label: query.search }],
          }),
          detail: () => ({ markdown: 'x', actions: [{ id: 'comment', title: 'Comment' }] }),
        });
        baku.editor.onVerify('key', (matches) => matches.filter((m) => m !== 'UTF-8'));
        baku.editor.onResolve((thread, resolved) => {
          resolved_.push(`${thread}:${resolved}`);
        });
      },
    });
    const resolved_: string[] = [];
    await tick();
    deliver({ t: 'req', id: 1, method: 'activate', params: { reason: 'x' } });
    const query = { choices: { mode: 'jql' }, search: 'project = X' };
    deliver({ t: 'req', id: 2, method: 'view.data', params: { view: 'issues', query } });
    deliver({ t: 'req', id: 3, method: 'view.data', params: { view: 'issues' } });
    deliver({ t: 'req', id: 4, method: 'view.detail', params: { view: 'issues', item: 'a' } });
    deliver({
      t: 'req',
      id: 5,
      method: 'editor.verify',
      params: { pattern: 'key', matches: ['A-1', 'UTF-8'] },
    });
    deliver({
      t: 'req',
      id: 6,
      method: 'editor.verify',
      params: { pattern: 'other', matches: ['B-2'] },
    });
    deliver({
      t: 'req',
      id: 7,
      method: 'comments.resolve',
      params: { thread: 'T1', resolved: true },
    });
    await tick();
    const result = (id: number) =>
      (sent.find((m) => m.t === 'res' && m.id === id) as { result?: unknown } | undefined)?.result;
    expect(result(2)).toEqual({ kind: 'tree', items: [{ id: 'jql', label: 'project = X' }] });
    // Without a bar: an empty query.
    expect(result(3)).toEqual({ kind: 'tree', items: [{ id: 'none', label: '' }] });
    expect(result(4)).toEqual({ markdown: 'x', actions: [{ id: 'comment', title: 'Comment' }] });
    expect(result(5)).toEqual(['A-1']);
    // A pattern without a verifier keeps its matches.
    expect(result(6)).toEqual(['B-2']);
    expect(resolved_).toEqual(['T1:true']);
    // Requests and notifications of the plugin.
    void api!.window.pick([{ id: 'a', label: 'A' }], { title: 'Pick' });
    void api!.window.input({ title: 'Comment', multiline: true });
    void api!.window.copyText('feature/SHOP-1');
    api!.views.reveal('issues', 'SHOP-1');
    api!.output.append({ text: 'error CS1002', level: 'ERROR', file: 'a.cs', line: 3 });
    const methods = sent
      .filter((m) => m.t === 'req' || m.t === 'note')
      .map((m) => ('method' in m ? m.method : ''));
    expect(methods).toEqual([
      'window.pick',
      'window.input',
      'window.copyText',
      'views.reveal',
      'output.append',
    ]);
    expect(sent.at(-1)).toMatchObject({
      params: { lines: [{ text: 'error CS1002', level: 'ERROR', file: 'a.cs', line: 3 }] },
    });
  });

  it('serves the aiContext providers of API 1.2: search, fetch, comment', async () => {
    const { self, sent, deliver } = scope();
    bootWorker(self, options);
    const comments: string[] = [];
    (self.definePlugin as (d: unknown) => void)({
      activate(baku: import('./api').Baku) {
        baku.aiContext.register('pages', {
          search: (query) => [{ id: 's/1', title: `Spec ${query}` }],
          fetch: (item) => ({ title: 'Spec', markdown: `# ${item}` }),
          comment: (item, markdown) => {
            comments.push(`${item}: ${markdown}`);
            return { url: 'https://wiki.example/c/1' };
          },
        });
        baku.aiContext.register('readonly', {
          search: () => [],
          fetch: () => ({ title: 'R', markdown: '' }),
        });
      },
    });
    await tick();
    deliver({ t: 'req', id: 1, method: 'activate', params: { reason: 'aiContext:pages' } });
    deliver({
      t: 'req',
      id: 2,
      method: 'aiContext.search',
      params: { provider: 'pages', query: 'A' },
    });
    deliver({
      t: 'req',
      id: 3,
      method: 'aiContext.fetch',
      params: { provider: 'pages', item: 's/1' },
    });
    deliver({
      t: 'req',
      id: 4,
      method: 'aiContext.comment',
      params: { provider: 'pages', item: 's/1', markdown: 'ok' },
    });
    deliver({
      t: 'req',
      id: 5,
      method: 'aiContext.comment',
      params: { provider: 'readonly', item: 'x', markdown: 'no' },
    });
    deliver({
      t: 'req',
      id: 6,
      method: 'aiContext.search',
      params: { provider: 'nope', query: '' },
    });
    await tick();
    expect(sent).toContainEqual({
      t: 'res',
      id: 2,
      ok: true,
      result: [{ id: 's/1', title: 'Spec A' }],
    });
    expect(sent).toContainEqual({
      t: 'res',
      id: 3,
      ok: true,
      result: { title: 'Spec', markdown: '# s/1' },
    });
    expect(sent).toContainEqual({
      t: 'res',
      id: 4,
      ok: true,
      result: { url: 'https://wiki.example/c/1' },
    });
    expect(comments).toEqual(['s/1: ok']);
    // A provider without `comment`, an unknown provider: coded refusals.
    expect(sent).toContainEqual(
      expect.objectContaining({
        id: 5,
        ok: false,
        error: expect.objectContaining({ code: 'not-found' }),
      }),
    );
    expect(sent).toContainEqual(
      expect.objectContaining({
        id: 6,
        ok: false,
        error: expect.objectContaining({ code: 'not-found', subject: 'nope' }),
      }),
    );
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

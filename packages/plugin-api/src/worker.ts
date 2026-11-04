// Worker side of the plugin API: `bootWorker` runs first in a plugin's Web Worker, locks the
// global scope down, installs `definePlugin`, then speaks the protocol (protocol.ts) with Baku.
//
// The host builds the worker's code as `(${bootWorker})(self, options)` followed by the plugin's
// module, so this function must be **self-contained**: it may not use anything of the module
// around it (imports, constants), only its parameters and the worker's globals. Types are fine
// (erased). `worker.test.ts` runs it from its source text to check this.
//
// The lock-down removes the network (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`…),
// nested workers, shared storage of the origin (`indexedDB`, `caches`, `navigator.storage`),
// `BroadcastChannel` (talking to the window or other plugins), `importScripts`, and the raw
// message channel (`postMessage`, `onmessage`). A Web Worker has no DOM and no Tauri globals in
// the first place. This is **not a security boundary** on its own (docs/plugins.md, "Limits"):
// a plugin still runs JavaScript in Baku's origin; the real checks are in the core, which only
// does what the user approved for that plugin.
import type {
  Baku,
  CancellationSource,
  CancellationToken,
  Disposable,
  PluginDefinition,
} from './api';
import type { HostMessage, PluginError } from './protocol';

/** What the host passes to the worker (embedded as JSON in its code). */
export interface BootOptions {
  id: string;
  version: string;
  /** `API_VERSION` and `PROTOCOL` of the host. */
  api: string;
  protocol: number;
  language: string;
  /** The plugin's texts: English, overridden by those of the UI language. */
  messages: Record<string, string>;
  settings: Record<string, unknown>;
  /** Globals removed before the plugin runs (`BLOCKED_GLOBALS`); `a.b` for a property of `a`. */
  blocked: string[];
}

/** The part of a worker's global scope the boot uses. */
export interface WorkerScope {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  setTimeout(handler: () => void, ms: number): unknown;
}

/** Globals removed from a plugin's worker. */
export const BLOCKED_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'WebSocketStream',
  'WebTransport',
  'EventSource',
  'importScripts',
  'indexedDB',
  'caches',
  'BroadcastChannel',
  'Worker',
  'SharedWorker',
  'RTCPeerConnection',
  'navigator.storage',
  'navigator.locks',
  'navigator.serviceWorker',
  'postMessage',
  'onmessage',
  'onmessageerror',
];

type Handler = (...args: never[]) => unknown;

export function bootWorker(scope: WorkerScope, options: BootOptions): void {
  const post = scope.postMessage.bind(scope);
  const listen = scope.addEventListener.bind(scope);
  const later = scope.setTimeout.bind(scope);
  const root = scope as unknown as Record<string, unknown>;

  // --- Lock-down ---------------------------------------------------------------------------
  const remove = (owner: object, name: string) => {
    // Own property or inherited one (WorkerGlobalScope.prototype…): deleted where it is defined,
    // then shadowed by a frozen `undefined` on the object itself.
    for (let target: object | null = owner; target; target = Object.getPrototypeOf(target))
      if (Object.prototype.hasOwnProperty.call(target, name))
        try {
          Reflect.deleteProperty(target, name);
        } catch {
          // Not configurable: shadowed below.
        }
    try {
      Object.defineProperty(owner, name, {
        value: undefined,
        writable: false,
        configurable: false,
        enumerable: false,
      });
    } catch {
      // Already frozen by the platform: nothing more can be done.
    }
  };
  for (const path of options.blocked) {
    const dot = path.indexOf('.');
    if (dot < 0) remove(scope, path);
    else {
      const owner = root[path.slice(0, dot)];
      if (owner && typeof owner === 'object') remove(owner, path.slice(dot + 1));
    }
  }
  // Raw messages are the host's channel: `addEventListener('message')` is ignored.
  const add = (root.addEventListener as Handler | undefined) ?? undefined;
  if (add)
    try {
      Object.defineProperty(scope, 'addEventListener', {
        value: function (this: unknown, type: string, ...rest: unknown[]) {
          if (type === 'message' || type === 'messageerror') return;
          return (add as (...args: unknown[]) => unknown).call(this, type, ...rest);
        },
        writable: false,
        configurable: false,
      });
    } catch {
      // Kept as it is.
    }

  // --- Helpers -----------------------------------------------------------------------------
  const send = (message: unknown) => {
    try {
      post(message);
    } catch (error) {
      // A result that cannot be cloned (a function…): answered as an error instead.
      const m = message as { t?: string; id?: number };
      if (m.t === 'res' && typeof m.id === 'number')
        post({
          t: 'res',
          id: m.id,
          ok: false,
          error: { code: 'invalid-data', detail: String(error) },
        });
    }
  };
  const toError = (e: PluginError) =>
    Object.assign(new Error(e.detail ? `${e.code}: ${e.detail}` : e.code), e);
  const fromError = (e: unknown): PluginError => {
    if (e && typeof e === 'object' && typeof (e as PluginError).code === 'string') {
      const { code, subject, detail } = e as PluginError;
      return { code, subject, detail };
    }
    return { code: 'plugin-error', detail: e instanceof Error ? e.message : String(e) };
  };
  const disposable = (dispose: () => void): Disposable => ({ dispose });
  const source = (): CancellationSource => {
    let cancelled = false;
    const listeners = new Set<() => void>();
    const token: CancellationToken = {
      get cancelled() {
        return cancelled;
      },
      onCancelled(listener) {
        if (cancelled) {
          listener();
          return disposable(() => {});
        }
        listeners.add(listener);
        return disposable(() => listeners.delete(listener));
      },
    };
    return {
      token,
      cancel() {
        if (cancelled) return;
        cancelled = true;
        for (const listener of listeners)
          try {
            listener();
          } catch {
            // A listener's failure does not stop the others.
          }
        listeners.clear();
      },
    };
  };

  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();
  const request = <T>(method: string, params: unknown, token?: CancellationToken): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (token?.cancelled) return reject(toError({ code: 'cancelled', subject: method }));
      const id = nextId++;
      const sub = token?.onCancelled(() => {
        if (!pending.delete(id)) return;
        send({ t: 'cancel', id });
        reject(toError({ code: 'cancelled', subject: method }));
      });
      pending.set(id, {
        resolve: (v) => {
          sub?.dispose();
          resolve(v as T);
        },
        reject: (e) => {
          sub?.dispose();
          reject(e);
        },
      });
      send({ t: 'req', id, method, params });
    });
  const note = (method: string, params: unknown) => send({ t: 'note', method, params });

  // --- Registrations of the plugin ---------------------------------------------------------
  const commands = new Map<string, (args: unknown) => unknown>();
  const views = new Map<string, Parameters<Baku['views']['register']>[1]>();
  const hovers = new Map<string, Parameters<Baku['editor']['onHover']>[1]>();
  const links = new Map<string, Parameters<Baku['editor']['onLink']>[1]>();
  const actions = new Map<string, Parameters<Baku['findings']['onAction']>[1]>();
  const replies = new Set<Parameters<Baku['editor']['onReply']>[0]>();
  const resolves = new Set<Parameters<Baku['editor']['onResolve']>[0]>();
  const verifiers = new Map<string, Parameters<Baku['editor']['onVerify']>[1]>();
  const contexts = new Map<string, Parameters<Baku['aiContext']['register']>[1]>();
  const events = new Map<string, Set<(data: never) => void>>();
  const natives = new Map<string, Set<(params: unknown) => void>>();
  const settingsListeners = new Set<(values: Record<string, unknown>) => void>();
  let settings = options.settings;
  const register = <K, V>(map: Map<K, V>, key: K, value: V) => {
    map.set(key, value);
    return disposable(() => {
      if (map.get(key) === value) map.delete(key);
    });
  };
  const addTo = <K, V>(map: Map<K, Set<V>>, key: K, value: V) => {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    set.add(value);
    return disposable(() => set.delete(value));
  };

  const t = (key: string, params?: Record<string, string | number>) => {
    const text = options.messages[key] ?? key;
    return params ? text.replace(/\{(\w+)\}/g, (all, name) => String(params[name] ?? all)) : text;
  };

  const baku: Baku = {
    apiVersion: options.api,
    plugin: { id: options.id, version: options.version },
    l10n: { language: options.language, t },
    cancellation: { source },
    commands: { register: (id, handler) => register(commands, id, handler) },
    window: {
      showMessage: (level, text, detail) => request('window.showMessage', { level, text, detail }),
      openUrl: (url) => request('window.openUrl', { url }),
      confirm: (title, message, confirmLabel) =>
        request('window.confirm', { title, message, confirmLabel }),
      pick: (items, opts) => request('window.pick', { ...opts, items }),
      input: (opts) => request('window.input', opts),
      copyText: (text) => request('window.copyText', { text }),
    },
    output: {
      append: (lines, channel) =>
        note('output.append', {
          channel,
          lines:
            typeof lines === 'string'
              ? lines.split(/\r?\n/)
              : Array.isArray(lines)
                ? lines
                : [lines],
        }),
      clear: (channel) => note('output.clear', { channel }),
      show: (channel) => note('output.show', { channel }),
    },
    status: { set: (id, item) => note('status.set', { id, item }) },
    settings: {
      get: <T>(key: string) => settings[key] as T | undefined,
      all: () => ({ ...settings }),
      onChange: (listener) => {
        settingsListeners.add(listener);
        return disposable(() => settingsListeners.delete(listener));
      },
    },
    secrets: {
      has: (name) => request('secrets.has', { name }),
      set: (name, value) => request('secrets.set', { name, value }),
      delete: (name) => request('secrets.delete', { name }),
    },
    network: { fetch: (req, token) => request('network.fetch', req, token) },
    auth: { deviceFlow: (req, token) => request('auth.deviceFlow', req, token) },
    processes: { run: (req, token) => request('processes.run', req, token) },
    native: {
      request: (method, params, token) => request('native.request', { method, params }, token),
      notify: (method, params) => note('native.notify', { method, params }),
      onNotification: (method, listener) => addTo(natives, method, listener),
    },
    services: {
      call: (service, method, params, token) =>
        request('services.call', { service, method, params }, token),
    },
    git: {
      gitsune: () => request('git.gitsune', null),
      createBranch: (name) => request('git.createBranch', { name }),
    },
    workspace: {
      current: () => request('workspace.current', null),
      readFile: (path, area) => request('workspace.readFile', { path, area }),
      writeFile: (path, text, area) => request('workspace.writeFile', { path, text, area }),
      listFiles: (dir) => request('workspace.listFiles', { dir }),
    },
    findings: {
      set: (collection, batch) =>
        request('findings.set', { collection, rules: batch.rules, findings: batch.findings }),
      clear: (collection) => request('findings.clear', { collection }),
      onAction: (action, handler) => register(actions, action, handler),
    },
    views: {
      register: (view, provider) => register(views, view, provider),
      refresh: (view) => note('views.refresh', { view }),
      reveal: (view, item) => note('views.reveal', { view, item }),
    },
    editor: {
      onHover: (pattern, handler) => register(hovers, pattern, handler),
      onLink: (pattern, handler) => register(links, pattern, handler),
      setDecorations: (key, decorations) => note('editor.decorations', { key, decorations }),
      setCommentThreads: (threads) => note('editor.commentThreads', { threads }),
      onReply: (handler) => {
        replies.add(handler);
        return disposable(() => replies.delete(handler));
      },
      onResolve: (handler) => {
        resolves.add(handler);
        return disposable(() => resolves.delete(handler));
      },
      onVerify: (pattern, handler) => register(verifiers, pattern, handler),
    },
    aiContext: {
      register: (provider, implementation) => register(contexts, provider, implementation),
    },
    events: {
      on: (name, listener) => {
        const sub = addTo(events, name as string, listener as (data: never) => void);
        note('events.subscribe', { names: [...events.keys()] });
        return sub;
      },
    },
  };
  Object.freeze(baku);

  // --- Definition and handshake ------------------------------------------------------------
  let definition: PluginDefinition | null = null;
  let readySent = false;
  const ready = () =>
    send({
      t: 'ready',
      protocol: options.protocol,
      api: options.api,
      defined: !!definition,
      pluginApi: definition?.apiVersion,
    });
  Object.defineProperty(scope, 'definePlugin', {
    value: (def: PluginDefinition) => {
      if (!def || typeof def.activate !== 'function')
        throw new TypeError('definePlugin expects { activate(baku) { … } }');
      if (definition) throw new Error('definePlugin was already called');
      definition = def;
      if (readySent) ready();
      return def;
    },
    writable: false,
    configurable: false,
  });
  // After the plugin's module has run (its synchronous part).
  later(() => {
    readySent = true;
    ready();
  }, 0);

  const need = <V>(value: V | undefined, subject: string): V => {
    if (value === undefined) throw { code: 'not-found', subject };
    return value;
  };
  const handle = async (method: string, p: Record<string, unknown>, token: CancellationToken) => {
    switch (method) {
      case 'activate':
        if (!definition) throw { code: 'plugin-invalid', subject: 'definePlugin' };
        return definition.activate(baku);
      case 'deactivate':
        return definition?.deactivate?.();
      case 'command.run':
        return need(commands.get(p.command as string), p.command as string)(p.args);
      case 'view.data':
        return need(views.get(p.view as string), p.view as string).data(
          p.parent as string | undefined,
          token,
          (p.query as { choices: Record<string, string>; search: string } | undefined) ?? {
            choices: {},
            search: '',
          },
        );
      case 'view.detail':
        return (await views.get(p.view as string)?.detail?.(p.item as string, token)) ?? null;
      case 'view.action':
        return views.get(p.view as string)?.action?.(p.item as string, p.action as string);
      case 'editor.hover':
        return (
          (await hovers.get(p.pattern as string)?.(
            p.match as string,
            { path: p.path as string, line: p.line as number },
            token,
          )) ?? null
        );
      case 'editor.link':
        return (await links.get(p.pattern as string)?.(p.match as string)) ?? null;
      case 'comments.reply':
        for (const reply of replies) await reply(p.thread as string, p.text as string);
        return null;
      case 'comments.resolve':
        for (const resolve of resolves) await resolve(p.thread as string, !!p.resolved);
        return null;
      case 'editor.verify': {
        const verify = verifiers.get(p.pattern as string);
        // Without a verifier, every match is kept.
        return verify ? await verify(p.matches as string[], token) : p.matches;
      }
      case 'aiContext.search':
        return (
          (await need(contexts.get(p.provider as string), p.provider as string).search(
            typeof p.query === 'string' ? p.query : '',
            token,
          )) ?? []
        );
      case 'aiContext.fetch':
        return need(contexts.get(p.provider as string), p.provider as string).fetch(
          p.item as string,
          token,
        );
      case 'aiContext.comment': {
        const provider = need(contexts.get(p.provider as string), p.provider as string);
        if (!provider.comment) throw { code: 'not-found', subject: `${p.provider}.comment` };
        return (await provider.comment(p.item as string, p.markdown as string, token)) ?? null;
      }
      case 'findings.action':
        return need(actions.get(p.action as string), p.action as string)(
          p.finding as never,
          p.collection as string,
        );
      default:
        throw { code: 'not-found', subject: method };
    }
  };
  const incoming = new Map<number, CancellationSource>();
  const answer = async (id: number, method: string, params: unknown) => {
    const cancel = source();
    incoming.set(id, cancel);
    try {
      const result = await handle(method, (params ?? {}) as Record<string, unknown>, cancel.token);
      send({ t: 'res', id, ok: true, result: result === undefined ? null : result });
    } catch (error) {
      send({ t: 'res', id, ok: false, error: fromError(error) });
    } finally {
      incoming.delete(id);
    }
  };
  const notified = (method: string, params: Record<string, unknown>) => {
    const call = <A>(listeners: Iterable<(a: A) => void> | undefined, arg: A) => {
      for (const listener of listeners ?? [])
        try {
          listener(arg);
        } catch (error) {
          note('output.append', { lines: [`${method}: ${fromError(error).detail ?? ''}`] });
        }
    };
    if (method === 'event') call(events.get(params.name as string), params.data as never);
    else if (method === 'settings.changed') {
      settings = (params.values ?? {}) as Record<string, unknown>;
      call(settingsListeners, { ...settings });
    } else if (method === 'native.notification')
      call(natives.get(params.method as string), params.params);
  };

  listen('message', (event) => {
    const m = event.data as HostMessage;
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'ping':
        send({ t: 'pong', n: m.n });
        break;
      case 'res': {
        const waiting = pending.get(m.id);
        if (!waiting) break;
        pending.delete(m.id);
        if (m.ok) waiting.resolve(m.result);
        else waiting.reject(toError(m.error));
        break;
      }
      case 'cancel':
        incoming.get(m.id)?.cancel();
        break;
      case 'note':
        notified(m.method, (m.params ?? {}) as Record<string, unknown>);
        break;
      case 'req':
        void answer(m.id, m.method, m.params);
        break;
    }
  });
}

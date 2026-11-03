// One plugin's Web Worker (ADR 0010): its code built from the boot of `@baku/plugin-api` and
// the plugin's module, the version handshake, requests both ways with ids, timeouts and
// cancellation, and the heartbeat that stops a hung worker. No store, no UI: the manager
// (manager.ts) gives it the handlers of the API; tested with an in-process worker
// (runtime.test.ts).
import {
  API_VERSION,
  BLOCKED_GLOBALS,
  PROTOCOL,
  bootWorker,
  type BootOptions,
  type HostMessage,
  type PluginError,
  type PluginMethods,
  type WorkerMessage,
} from '@baku/plugin-api';

/** What the runtime needs of a worker (a real `Worker`, or a fake one in the tests). */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export type WorkerFactory = (code: string, name: string) => WorkerLike;

export interface Timeouts {
  /** From the worker's creation to its `ready`. */
  ready: number;
  activate: number;
  /** Default of the other requests. */
  request: number;
  /** Between two pings; two pings without an answer: hung. */
  ping: number;
}

export const DEFAULT_TIMEOUTS: Timeouts = {
  ready: 10_000,
  activate: 10_000,
  request: 30_000,
  ping: 5_000,
};

export interface RuntimeOptions {
  id: string;
  version: string;
  language: string;
  messages: Record<string, string>;
  settings: Record<string, unknown>;
  /** The plugin's entry module. */
  source: string;
  createWorker: WorkerFactory;
  /** Requests of the worker (the API). Rejections are coded errors. */
  handle(method: string, params: unknown, signal: AbortSignal): Promise<unknown>;
  /** Notifications of the worker (output lines, status items…). */
  notify(method: string, params: unknown): void;
  /** The worker crashed or hung: it was stopped. */
  onFailure(error: PluginError): void;
  /** An uncaught error of the worker that did not stop it. */
  onError?(message: string): void;
  timeouts?: Partial<Timeouts>;
}

export type RuntimeState = 'starting' | 'ready' | 'active' | 'stopped' | 'failed';

const pluginError = (code: string, subject?: string, detail?: string): PluginError => ({
  code,
  ...(subject ? { subject } : {}),
  ...(detail ? { detail } : {}),
});

/** Code of a plugin's worker: the boot (self-contained), then the plugin's module. */
export function workerCode(options: BootOptions, source: string): string {
  return `(${bootWorker.toString()})(self, ${JSON.stringify(options)});\n${source}\n//# sourceURL=baku-plugin://${encodeURIComponent(options.id)}/main.js\n`;
}

/**
 * A module worker from a blob URL (the CSP allows `worker-src blob:`): the worker gets no DOM,
 * no Tauri globals, and the boot removes the network and the shared storage before the
 * plugin's code runs.
 */
export const browserWorker: WorkerFactory = (code, name) => {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const worker = new Worker(url, { type: 'module', name });
  // The worker has fetched its code once it speaks.
  const revoke = () => URL.revokeObjectURL(url);
  setTimeout(revoke, 30_000);
  worker.addEventListener('message', revoke, { once: true });
  return worker as unknown as WorkerLike;
};

/** Major versions equal, and the plugin's minor not newer than the host's. */
export function compatibleApi(host: string, plugin: string | undefined): boolean {
  if (!plugin) return true;
  const [hm, hn] = host.split('.').map(Number);
  const [pm, pn] = plugin.split('.').map(Number);
  return hm === pm && (pn ?? 0) <= (hn ?? 0);
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: PluginError): void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class PluginRuntime {
  state: RuntimeState = 'starting';
  private worker: WorkerLike | null = null;
  private readonly timeouts: Timeouts;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  /** Requests of the worker being handled, cancelled by its `cancel`. */
  private readonly incoming = new Map<number, AbortController>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private pings = 0;
  private pongs = 0;
  private readyWaiter: { resolve(): void; reject(e: PluginError): void } | null = null;
  private readonly options: RuntimeOptions;

  constructor(options: RuntimeOptions) {
    this.options = options;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...options.timeouts };
  }

  /** Creates the worker and waits for its `ready` with a definition. */
  start(): Promise<void> {
    const o = this.options;
    const code = workerCode(
      {
        id: o.id,
        version: o.version,
        api: API_VERSION,
        protocol: PROTOCOL,
        language: o.language,
        messages: o.messages,
        settings: o.settings,
        blocked: BLOCKED_GLOBALS,
      },
      o.source,
    );
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => this.fail(pluginError('plugin-failed', o.id, 'no definePlugin in time')),
        this.timeouts.ready,
      );
      this.readyWaiter = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      try {
        const worker = o.createWorker(code, `plugin:${o.id}`);
        this.worker = worker;
        worker.onmessage = (event) => this.receive(event.data as WorkerMessage);
        worker.onerror = (event) => {
          const message = event.message ?? 'error';
          if (this.state === 'starting') this.fail(pluginError('plugin-failed', o.id, message));
          else o.onError?.(message);
        };
      } catch (error) {
        this.fail(pluginError('plugin-failed', o.id, String(error)));
      }
    });
  }

  /** `activate` of the plugin; the heartbeat starts. */
  async activate(reason: string): Promise<void> {
    await this.request('activate', { reason }, { timeoutMs: this.timeouts.activate });
    if (this.state !== 'ready') return;
    this.state = 'active';
    this.heartbeat = setInterval(() => this.ping(), this.timeouts.ping);
  }

  /** A request to the plugin; rejected with a coded error (timeout, cancelled, its own). */
  request<M extends keyof PluginMethods>(
    method: M,
    params: PluginMethods[M]['params'],
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<PluginMethods[M]['result']> {
    return new Promise((resolve, reject) => {
      if (!this.worker || this.state === 'stopped' || this.state === 'failed')
        return reject(pluginError('plugin-disabled', this.options.id));
      if (options.signal?.aborted) return reject(pluginError('cancelled', method));
      const id = this.nextId++;
      const timeout = options.timeoutMs ?? this.timeouts.request;
      const entry: Pending = {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer: timeout
          ? setTimeout(() => {
              if (!this.pending.delete(id)) return;
              this.post({ t: 'cancel', id });
              reject(pluginError('timeout', this.options.id, method));
            }, timeout)
          : null,
      };
      options.signal?.addEventListener(
        'abort',
        () => {
          if (!this.pending.delete(id)) return;
          if (entry.timer) clearTimeout(entry.timer);
          this.post({ t: 'cancel', id });
          reject(pluginError('cancelled', method));
        },
        { once: true },
      );
      this.pending.set(id, entry);
      this.post({ t: 'req', id, method, params });
    });
  }

  notify(method: string, params: unknown) {
    this.post({ t: 'note', method, params });
  }

  /** Lets the plugin deactivate (at most 2 s), then stops its worker. */
  async stop(): Promise<void> {
    if (this.state === 'stopped' || this.state === 'failed') return;
    if (this.state === 'active')
      await this.request('deactivate', undefined, { timeoutMs: 2_000 }).catch(() => {});
    this.end('stopped');
  }

  /** Stops the worker at once and reports why. */
  fail(error: PluginError) {
    if (this.state === 'stopped' || this.state === 'failed') return;
    this.readyWaiter?.reject(error);
    this.readyWaiter = null;
    this.end('failed', error);
    this.options.onFailure(error);
  }

  private end(state: 'stopped' | 'failed', error?: PluginError) {
    this.state = state;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.worker?.terminate();
    this.worker = null;
    for (const [, waiting] of this.pending) {
      if (waiting.timer) clearTimeout(waiting.timer);
      waiting.reject(error ?? pluginError('plugin-disabled', this.options.id));
    }
    this.pending.clear();
    for (const [, controller] of this.incoming) controller.abort();
    this.incoming.clear();
  }

  private ping() {
    if (this.pings - this.pongs >= 2) {
      this.fail(pluginError('plugin-failed', this.options.id, 'hung (no answer to the pings)'));
      return;
    }
    this.post({ t: 'ping', n: ++this.pings });
  }

  private post(message: HostMessage) {
    try {
      this.worker?.postMessage(message);
    } catch (error) {
      this.options.onError?.(String(error));
    }
  }

  private receive(m: WorkerMessage) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'ready': {
        if (m.protocol !== PROTOCOL || !compatibleApi(API_VERSION, m.pluginApi)) {
          this.fail(
            pluginError('plugin-incompatible', this.options.id, `API ${m.pluginApi ?? m.api}`),
          );
          return;
        }
        if (m.defined && this.state === 'starting') {
          this.state = 'ready';
          this.readyWaiter?.resolve();
          this.readyWaiter = null;
        }
        break;
      }
      case 'pong':
        this.pongs = Math.max(this.pongs, m.n);
        break;
      case 'res': {
        const waiting = this.pending.get(m.id);
        if (!waiting) break;
        this.pending.delete(m.id);
        if (waiting.timer) clearTimeout(waiting.timer);
        if (m.ok) waiting.resolve(m.result);
        else waiting.reject(m.error);
        break;
      }
      case 'cancel':
        this.incoming.get(m.id)?.abort();
        break;
      case 'note':
        try {
          this.options.notify(m.method, m.params);
        } catch (error) {
          this.options.onError?.(String(error));
        }
        break;
      case 'req': {
        const controller = new AbortController();
        this.incoming.set(m.id, controller);
        this.options
          .handle(m.method, m.params, controller.signal)
          .then(
            (result) => this.post({ t: 'res', id: m.id, ok: true, result: result ?? null }),
            (error: unknown) =>
              this.post({ t: 'res', id: m.id, ok: false, error: asPluginError(error) }),
          )
          .finally(() => this.incoming.delete(m.id));
        break;
      }
    }
  }
}

/** Any rejection as a coded error. */
export function asPluginError(error: unknown): PluginError {
  if (error && typeof error === 'object' && typeof (error as PluginError).code === 'string') {
    const { code, subject, detail } = error as PluginError;
    return pluginError(code, subject, detail);
  }
  return pluginError('internal', undefined, error instanceof Error ? error.message : String(error));
}

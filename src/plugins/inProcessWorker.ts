// A plugin's "worker" run in the same thread, for the tests (Vitest has no Web Worker): the code
// built by `workerCode` runs against a fake global scope, and the messages are cloned and
// delivered asynchronously, as `postMessage` does. Never used by the app.
import type { WorkerFactory, WorkerLike } from './runtime';

export interface FakeScope {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  setTimeout(handler: () => void, ms: number): unknown;
  [name: string]: unknown;
}

/** Globals of a worker's scope that the boot must remove (inherited, as in a real worker). */
export function fakeGlobals(): object {
  return {
    fetch: () => 'network!',
    XMLHttpRequest: class {},
    WebSocket: class {},
    indexedDB: {},
    BroadcastChannel: class {},
    importScripts: () => {},
  };
}

export const inProcessWorker: WorkerFactory = (code) => {
  let terminated = false;
  const listeners: ((event: { data: unknown }) => void)[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      const data = structuredClone(message);
      setTimeout(() => {
        if (!terminated) for (const listener of listeners) listener({ data });
      }, 0);
    },
    terminate() {
      terminated = true;
    },
  };
  const scope = Object.create(fakeGlobals()) as FakeScope;
  Object.assign(scope, {
    postMessage(message: unknown) {
      const data = structuredClone(message);
      setTimeout(() => {
        if (!terminated) worker.onmessage?.({ data });
      }, 0);
    },
    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      if (type === 'message') listeners.push(listener);
    },
    setTimeout: (handler: () => void, ms: number) => setTimeout(handler, ms),
  });
  try {
    // Sloppy-mode `with`: the plugin's bare globals (`definePlugin`) resolve on the fake scope,
    // `globalThis` too. A bundled plugin (an ES module) ends with its `export { … }`: not
    // needed here, and not allowed in a function body.
    const body = code.replace(/^export \{[^}]*\};?\s*$/gm, '');
    new Function('self', 'globalThis', `with (self) {\n${body}\n}`)(scope, scope);
  } catch (error) {
    setTimeout(() => worker.onerror?.({ message: String(error) }), 0);
  }
  return worker;
};

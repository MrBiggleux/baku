// Client of the layout worker (issue #54): one worker for the diagram window, started on the
// first layout. A layout asked while another one runs stops it with its worker (dagre cannot be
// interrupted, and its answer would be thrown away anyway); a signal that aborts drops the
// answer.
import type { LayoutInput, LayoutResult } from './layout';
import LayoutWorker from './layout.worker.ts?worker';

type Answer = { id: number; result?: LayoutResult; error?: string };

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (answer: Answer) => void>();

function start() {
  const created = new LayoutWorker();
  created.onmessage = (event: MessageEvent<Answer>) => {
    const done = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    done?.(event.data);
  };
  worker = created;
  return created;
}

/** Lays a graph out in the worker; rejects with `aborted` when the signal aborts first. */
export function layoutInWorker(input: LayoutInput, signal?: AbortSignal): Promise<LayoutResult> {
  const id = nextId++;
  if (worker && waiting.size) {
    worker.terminate();
    worker = null;
    for (const [key, done] of waiting) done({ id: key, error: 'aborted' });
    waiting.clear();
  }
  const target = worker ?? start();
  return new Promise((resolve, reject) => {
    const abort = () => {
      if (waiting.delete(id)) reject(new Error('aborted'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    waiting.set(id, ({ result, error }) => {
      signal?.removeEventListener('abort', abort);
      if (result) resolve(result);
      else reject(new Error(error ?? 'layout failed'));
    });
    target.postMessage({ id, input });
  });
}

/** Stops the worker (the diagram window closed). */
export function stopLayoutWorker() {
  worker?.terminate();
  worker = null;
  for (const [key, done] of waiting) done({ id: key, error: 'aborted' });
  waiting.clear();
}

// Client of the regular expression worker: one run at a time (a new one stops the previous
// with its worker), stopped after `REGEX_TIMEOUT_MS` (`{ code: 'regex-timeout' }`).
import type { RegexRun } from './regex';
import RegexWorker from './regex.worker.ts?worker';

export const REGEX_TIMEOUT_MS = 1500;

type Answer = { id: number; result?: RegexRun; error?: unknown };

let worker: Worker | null = null;
let nextId = 1;
let pending: { id: number; done: (answer: Answer) => void; timer: number } | null = null;

function stop() {
  worker?.terminate();
  worker = null;
}

function start(): Worker {
  const created = new RegexWorker();
  created.onmessage = (event: MessageEvent<Answer>) => {
    if (pending?.id !== event.data.id) return;
    const { done, timer } = pending;
    pending = null;
    window.clearTimeout(timer);
    done(event.data);
  };
  worker = created;
  return created;
}

export function runRegexInWorker(
  pattern: string,
  flags: string,
  text: string,
  replacement?: string,
): Promise<RegexRun> {
  if (pending) {
    // Still busy with the previous pattern: it is dropped, with the worker running it.
    window.clearTimeout(pending.timer);
    pending.done({ id: pending.id, error: { code: 'aborted' } });
    pending = null;
    stop();
  }
  const id = nextId++;
  const target = worker ?? start();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (pending?.id !== id) return;
      pending = null;
      stop();
      reject({ code: 'regex-timeout' });
    }, REGEX_TIMEOUT_MS);
    pending = {
      id,
      timer,
      done: ({ result, error }) => (result ? resolve(result) : reject(error)),
    };
    target.postMessage({ id, pattern, flags, text, replacement });
  });
}

/** Stops the worker (the toolbox closed). */
export function stopRegexWorker() {
  if (pending) window.clearTimeout(pending.timer);
  pending = null;
  stop();
}

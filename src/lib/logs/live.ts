// Live refresh of the log views (issue #60): the lines of an Output channel go to the engine in
// batches (at most one request in flight; the lines that arrive meanwhile wait for its answer
// and leave together), and the updates of a view merge until the next render (the first changed
// position, the latest counts). However fast a task writes, the engine gets one call per answer
// and the table one render per frame.
import type { LogRow, LogUpdate } from '../types';

/** Key of an event in a view: its source and its index there (stable while the view grows). */
export const rowKey = (row: Pick<LogRow, 'source' | 'index'>) => `${row.source ?? 0}:${row.index}`;

/** Two updates of the same view as one: rows from the first changed position are read again. */
export function mergeUpdates(a: LogUpdate | null, b: LogUpdate): LogUpdate {
  if (!a || a.id !== b.id) return b;
  return { ...b, from: Math.min(a.from, b.from), reset: a.reset || b.reset };
}

/**
 * Sends lines in batches: `push` queues them; one `send` at a time, with every line queued
 * since the previous one started. `onUpdate` gets each answer; `idle` resolves once everything
 * queued is sent (tests, closing).
 */
export class LineBatcher {
  private queued: string[] = [];
  private running: Promise<void> | null = null;
  /** Requests sent (load tests). */
  sent = 0;

  constructor(
    private readonly send: (lines: string[]) => Promise<LogUpdate>,
    private readonly onUpdate: (update: LogUpdate) => void,
    /** Lines of one request at most (a huge backlog goes in several). */
    private readonly max = 20_000,
  ) {}

  push(lines: readonly string[]) {
    if (!lines.length) return;
    for (const line of lines) this.queued.push(line);
    this.running ??= this.drain();
  }

  get pending() {
    return this.queued.length;
  }

  async idle() {
    while (this.running) await this.running;
  }

  private async drain() {
    try {
      while (this.queued.length) {
        const batch = this.queued.splice(0, this.max);
        this.sent++;
        try {
          this.onUpdate(await this.send(batch));
        } catch {
          // A closed view: the next lines go nowhere either.
        }
      }
    } finally {
      this.running = null;
    }
  }
}

/**
 * Updates of a view gathered until the next animation frame (one render however many arrive),
 * then given to `apply`.
 */
export function frameBatcher(
  apply: (update: LogUpdate) => void,
  schedule: (run: () => void) => unknown = (run) => requestAnimationFrame(run),
) {
  let pending: LogUpdate | null = null;
  let scheduled = false;
  return (update: LogUpdate) => {
    pending = mergeUpdates(pending, update);
    if (scheduled) return;
    scheduled = true;
    schedule(() => {
      scheduled = false;
      const next = pending;
      pending = null;
      if (next) apply(next);
    });
  };
}

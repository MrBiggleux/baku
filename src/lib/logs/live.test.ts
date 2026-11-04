// Load test of the live refresh (issue #60): an Output channel writing 10 000 lines per second
// for 10 s (fake timers), sent through `LineBatcher` to an engine that answers in 5 ms per
// request plus 1 µs per line; the updates go through `frameBatcher` at 60 frames per second.
// Timings of docs/performance.md.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LogUpdate } from '../types';
import { LineBatcher, frameBatcher, mergeUpdates } from './live';

const update = (from: number, total: number, reset = false): LogUpdate => ({
  id: 'l1',
  total,
  matched: total,
  from,
  reset,
  profile: 'json',
  sources: 1,
});

afterEach(() => vi.useRealTimers());

describe('live refresh', () => {
  it('merges updates from their first changed position', () => {
    expect(mergeUpdates(null, update(5, 10))).toEqual(update(5, 10));
    expect(mergeUpdates(update(5, 10), update(9, 12))).toEqual(update(5, 12));
    expect(mergeUpdates(update(5, 10, true), update(9, 12)).reset).toBe(true);
    expect(mergeUpdates(update(5, 10), { ...update(1, 2), id: 'l2' }).id).toBe('l2');
  });

  it.each([
    ['a fast engine (5 ms per request)', 5, 200],
    ['a slow engine (120 ms per request)', 120, 100],
  ])('keeps 10 000 lines per second for 10 s with %s', async (_, latency, maxRequests) => {
    // Only the timers are simulated: the real time of the test is measured.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let received = 0;
    const engine = async (lines: string[]) => {
      await new Promise((resolve) => setTimeout(resolve, latency + lines.length / 1_000));
      received += lines.length;
      return update(received - lines.length, received);
    };
    const renders: LogUpdate[] = [];
    const apply = frameBatcher(
      (u) => renders.push(u),
      (run) => setTimeout(run, 16),
    );
    const batcher = new LineBatcher(engine, apply);
    // The engine's process events: a batch every 50 ms (500 lines).
    const started = process.hrtime.bigint();
    for (let tick = 0; tick < 200; tick++) {
      batcher.push(Array.from({ length: 500 }, (_, i) => `line ${tick * 500 + i}`));
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(1_000);
    await batcher.idle();
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    expect(received).toBe(100_000);
    expect(renders.at(-1)?.total).toBe(100_000);
    // One request per answer, never one per line: what arrives meanwhile waits for it.
    expect(batcher.sent).toBeLessThanOrEqual(maxRequests);
    // At most one render per frame of 16 ms over the 11 s.
    expect(renders.length).toBeLessThanOrEqual(Math.ceil(11_000 / 16));
    // Positions only move forward while the lines are appended.
    expect(renders.every((r, i) => i === 0 || r.from >= renders[i - 1].from)).toBe(true);
    console.info(
      `10 000 lines/s for 10 s, ${latency} ms engine: ${batcher.sent} requests, ${renders.length} renders, ${elapsed.toFixed(0)} ms of real time`,
    );
  });

  it('sends what arrives during a request in the next one', async () => {
    const calls: number[] = [];
    let release: () => void = () => {};
    const batcher = new LineBatcher(
      (lines) =>
        new Promise((resolve) => {
          calls.push(lines.length);
          release = () => resolve(update(0, lines.length));
        }),
      () => {},
    );
    batcher.push(['a']);
    batcher.push(['b', 'c']);
    batcher.push(['d']);
    expect(calls).toEqual([1]);
    expect(batcher.pending).toBe(3);
    release();
    await vi.waitFor(() => expect(calls).toEqual([1, 3]));
    release();
    await batcher.idle();
    expect(batcher.pending).toBe(0);
  });
});

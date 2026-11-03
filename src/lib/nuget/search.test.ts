import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debouncedSearch } from './search';

describe('debounced NuGet search', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends one request once the typing stops, then answers from the cache', async () => {
    const cancelled: number[] = [];
    const search = debouncedSearch<string>({
      delay: 300,
      cancelRequest: (id) => cancelled.push(id),
    });
    const run = vi.fn(async (id: number) => `result ${id}`);
    const results: string[] = [];
    for (const query of ['s', 'se', 'ser'])
      search.search(
        query,
        run,
        (r) => results.push(r),
        () => {},
      );
    await vi.advanceTimersByTimeAsync(299);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(cancelled).toEqual([]);

    // Same query again: at once, without a request.
    search.search(
      'ser',
      run,
      (r) => results.push(r),
      () => {},
    );
    expect(results).toHaveLength(2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cancels a request that a newer search replaces, and ignores its answer', async () => {
    const cancelled: number[] = [];
    const search = debouncedSearch<string>({
      delay: 100,
      cancelRequest: (id) => cancelled.push(id),
    });
    let release: (value: string) => void = () => {};
    const slow = vi.fn((_id: number) => new Promise<string>((resolve) => (release = resolve)));
    const results: string[] = [];
    search.search(
      'a',
      slow,
      (r) => results.push(r),
      () => {},
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(slow).toHaveBeenCalledTimes(1);
    const first = slow.mock.calls[0][0];

    search.search(
      'b',
      async () => 'b',
      (r) => results.push(r),
      () => {},
    );
    expect(cancelled).toEqual([first]);
    release('a');
    await vi.advanceTimersByTimeAsync(100);
    expect(results).toEqual(['b']);

    // Errors of the current search are reported; `clear` forgets the answers.
    const errors: unknown[] = [];
    search.clear();
    search.search(
      'b',
      () => Promise.reject(new Error('offline')),
      () => {},
      (e) => errors.push(e),
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(errors).toHaveLength(1);
  });
});

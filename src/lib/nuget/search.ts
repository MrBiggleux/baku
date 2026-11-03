// NuGet package manager (issue #35): searches debounced (one request once the user stops
// typing), cancelled when a newer one replaces them, and cached (the same query answers at once,
// on top of the host's own cache). Tested in search.test.ts.

/** Ids of the requests, unique across the app (what `Backend.nugetCancel` takes). */
let nextRequest = 1;
export const newRequestId = () => nextRequest++;

export interface DebouncedSearch<T> {
  /**
   * Asks for `key`: a cached answer is given at once; otherwise `run` starts after the delay,
   * unless another `search` comes first. A newer search cancels an older one in flight.
   */
  search(
    key: string,
    run: (requestId: number) => Promise<T>,
    onResult: (result: T) => void,
    onError: (error: unknown) => void,
  ): void;
  /** Stops the pending and running searches (window closed). */
  cancel(): void;
  /** Forgets the cached answers (refresh). */
  clear(): void;
}

export function debouncedSearch<T>(options: {
  delay: number;
  cancelRequest: (requestId: number) => void;
  /** Answers kept (the oldest dropped). */
  max?: number;
}): DebouncedSearch<T> {
  const cache = new Map<string, T>();
  const max = options.max ?? 50;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: number | null = null;
  let generation = 0;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (running !== null) options.cancelRequest(running);
    running = null;
    generation++;
  };

  return {
    search(key, run, onResult, onError) {
      stop();
      const known = cache.get(key);
      if (known !== undefined) {
        onResult(known);
        return;
      }
      const mine = generation;
      timer = setTimeout(() => {
        timer = null;
        const id = newRequestId();
        running = id;
        run(id).then(
          (result) => {
            cache.delete(key);
            cache.set(key, result);
            if (cache.size > max) cache.delete(cache.keys().next().value!);
            if (mine !== generation) return;
            running = null;
            onResult(result);
          },
          (error: unknown) => {
            if (mine !== generation) return;
            running = null;
            onError(error);
          },
        );
      }, options.delay);
    },
    cancel: stop,
    clear: () => cache.clear(),
  };
}

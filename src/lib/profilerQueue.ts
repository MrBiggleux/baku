// "Run and profile" asked from the palette (ADR 0012): the profiler's panel and store are lazy,
// so the shell hands the request over through this queue instead of importing them (they would
// join the start-up chunk otherwise). The panel takes it when it mounts or while shown.
let pending: string | null = null;
const listeners = new Set<() => void>();

/** Asks the profiler to run the startup project of a tab and follow it (the caller shows the panel). */
export function requestProfiledRun(tabId: string) {
  pending = tabId;
  for (const listener of listeners) listener();
}

/** The tab whose run was asked, emptied. */
export function takeProfiledRun(): string | null {
  const taken = pending;
  pending = null;
  return taken;
}

export function onProfiledRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

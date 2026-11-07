// Errors of the last transformation of each T4 template (store/t4.ts writes, editor/t4.ts shows
// them as markers): a small registry, so that the store never imports the editor's chunk.
import type { T4Error } from './t4';

type Listener = (tabId: string, path: string, errors: readonly T4Error[]) => void;
const listeners = new Set<Listener>();
const last = new Map<string, { tabId: string; path: string; errors: readonly T4Error[] }>();

export function reportT4Errors(tabId: string, path: string, errors: readonly T4Error[]) {
  last.set(`${tabId}\n${path}`, { tabId, path, errors });
  listeners.forEach((listener) => listener(tabId, path, errors));
}

/** Calls `listener` with the errors known so far, then with each new report. */
export function onT4Errors(listener: Listener): () => void {
  for (const { tabId, path, errors } of last.values()) listener(tabId, path, errors);
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The errors last reported for a template. */
export const t4ErrorsOf = (tabId: string, path: string) =>
  last.get(`${tabId}\n${path}`)?.errors ?? [];

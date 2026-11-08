/*
 * File watcher of the demo engine. Nothing changes on a simulated disk by itself: a file saved
 * by the editor is reported as the real watcher would (one batch, 300 ms later), and a test or
 * a screenshot script can simulate other programs with `window.bakuDemo` (`emitFsEvent`,
 * `writeFile`, see demo.ts).
 */
import type { FsEvent } from '../types';

const listeners = new Set<(event: FsEvent) => void>();
/** Watched workspaces: root by main tab. */
const watched = new Map<string, string>();

/** Batching delay of the real watcher (`baku_core::watch::QUIET`). */
const QUIET_MS = 300;

/** Sends a change event to the listeners (asynchronously, as the real engine does). */
export function emitDemoFsEvent(event: FsEvent) {
  setTimeout(() => {
    for (const listener of listeners) listener(structuredClone(event));
  });
}

/** Files of `root` changed on the simulated disk: the tabs watching it get one batch. */
/** Changes written to the simulated disk, by root: the demo's stamp of a build's inputs. */
const changes = new Map<string, number>();
export const demoChangesOf = (root: string) => changes.get(root) ?? 0;

export function demoFilesChanged(root: string, files: string[], dirs: string[] = []) {
  changes.set(root, demoChangesOf(root) + 1);
  setTimeout(() => {
    for (const [tabId, watchedRoot] of watched)
      if (watchedRoot === root) emitDemoFsEvent({ tabId, dirs, files });
  }, QUIET_MS);
}

export const demoWatch = {
  watch: async (tabId: string, root: string) => {
    watched.set(tabId, root);
  },
  unwatch: async (tabId: string) => {
    watched.delete(tabId);
  },
  listen(listener: (event: FsEvent) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Tabs watching a root (tests). */
  watchers: (root: string) => [...watched].filter(([, r]) => r === root).map(([tabId]) => tabId),
};

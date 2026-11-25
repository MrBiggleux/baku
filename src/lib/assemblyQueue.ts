// Assemblies to open in the assembly explorer (ADR 0015), asked from outside its panel: the
// palette, the explorer's menu of a `.dll`. The panel and its store are lazy; this queue lets the
// shell hand them paths without importing them (they would join the start-up chunk otherwise).
let pending: string[] = [];
const listeners = new Set<() => void>();

/** Queues assemblies for the explorer (the caller shows its panel). */
export function queueAssemblies(paths: string[]) {
  pending = [...pending, ...paths];
  for (const listener of listeners) listener();
}

/** The queued assemblies, emptied. */
export function takeAssemblies(): string[] {
  const taken = pending;
  pending = [];
  return taken;
}

/** Called when assemblies are queued; returns the unsubscription. */
export function onAssembliesQueued(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A file the assembly explorer opens. */
export const isAssemblyFile = (path: string) => /\.(dll|exe|winmd)$/i.test(path);

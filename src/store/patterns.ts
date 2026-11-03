// "New from pattern" (issue #55): the folder the dialog creates into. Only this store is on the
// start-up path (explorer menu, palette); the dialog, the engine and the built-in templates load
// on the first opening (components/templates/PatternHost.tsx, `React.lazy`).
import { create } from 'zustand';

export interface PatternTarget {
  tabId: string;
  /** Folder, a location relative to the workspace root ('' = root, `@<id>/…` attached). */
  dir: string;
}

export const usePatterns = create<{
  target: PatternTarget | null;
  /** Opened once: the dialog's chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  /** Changes with every opening: a fresh form each time. */
  serial: number;
  open(target: PatternTarget): void;
  close(): void;
}>()((set) => ({
  target: null,
  loaded: false,
  serial: 0,
  open: (target) => set((s) => ({ target, loaded: true, serial: s.serial + 1 })),
  close: () => set({ target: null }),
}));
